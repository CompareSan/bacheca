#!/usr/bin/env bash
# Backup cifrato di tutta la bacheca, e il suo ripristino. Gira nei servizi `backup` e `ripristino`.
#
# Ogni file contiene tutto: il database (copia fisica, con account, lavori pianificati e permessi), le foto,
# la chiave di Vault e il file .env. Con il file e la passphrase si ricrea la bacheca su un altro server.
set -euo pipefail

errore() { echo "Errore: $*" >&2; exit 1; }
cifrario() { gpg --batch --yes --quiet --homedir "$CASA" --pinentry-mode loopback --passphrase-fd 3 "$@" 3< <(printf '%s' "$BACKUP_PASSPHRASE"); }
CASA=$(mktemp -d)
LAVORO=""
PARZIALE=""
trap 'rm -rf "$CASA" ${LAVORO:+"$LAVORO"} ${PARZIALE:+"$PARZIALE"}' EXIT
# I backup li legge solo chi possiede la cartella.
umask 077

# Le foto portano il loro tipo negli attributi estesi del file: senza, lo Storage non le serve più bene.
archivia() { tar --numeric-owner --xattrs --xattrs-include='user.*' "$@"; }

adesso() {
  local nome
  nome="bacheca-$(date -u +%Y-%m-%d-%H%M%S).tar.gpg"
  PARZIALE="/backup/.in-corso-$nome"
  LAVORO=$(mktemp -d)
  # Prima il database, poi le foto: una foto non cambia mai, quindi ogni foto che il database conosce c'è.
  pg_basebackup -D "$LAVORO/db" -Ft -X stream --checkpoint=fast
  cp /configurazione/.env "$LAVORO/configurazione.env"
  archivia -C / -cf - foto db-chiavi -C "$LAVORO" db configurazione.env \
    | cifrario --symmetric --cipher-algo AES256 --s2k-digest-algo SHA512 --s2k-count 65011712 --output "$PARZIALE"
  rm -rf "$LAVORO"; LAVORO=""
  # Vale come backup solo se si riapre.
  controlla "$PARZIALE"
  mv "$PARZIALE" "/backup/$nome"; PARZIALE=""
  chown "$(stat -c %u:%g /backup)" "/backup/$nome"
  find /backup -maxdepth 1 -name 'bacheca-*.tar.gpg' -mtime "+$GIORNI_BACKUP" -delete
  echo "Backup pronto: $nome ($(du -h "/backup/$nome" | cut -f1))"
}

controlla() { # legge tutto l'archivio, senza scrivere niente
  local contenuto
  contenuto=$(cifrario --decrypt "$1" | tar -tf -) || errore "il file non si apre: passphrase sbagliata o file rovinato"
  for f in db/base.tar db/pg_wal.tar configurazione.env foto/ db-chiavi/pgsodium_root.key; do
    grep -qx "$f" <<<"$contenuto" || errore "nel backup manca $f"
  done
}

ultimo() { find /backup -maxdepth 1 -name 'bacheca-*.tar.gpg' "$@" -print -quit; }

case "${1:-}" in
  adesso) adesso ;;
  ogni-giorno)
    # Resti di un backup interrotto da uno spegnimento.
    rm -f /backup/.in-corso-*
    # Si guarda l'età dell'ultimo backup e non l'ora: così un server spento di notte recupera all'accensione.
    while true; do
      if [[ -z "$(ultimo -mmin -1430)" ]]; then
        bash "$0" adesso || echo "Backup non riuscito: riprovo tra 30 minuti" >&2
      fi
      sleep 1800 & wait $!
    done ;;
  recente) [[ -n "$(ultimo -mtime -2)" ]] ;;
  configurazione) cifrario --decrypt /da-ripristinare | tar -xOf - configurazione.env ;;
  controlla) controlla /da-ripristinare ;;
  ripristina)
    controlla /da-ripristinare
    find /db /foto /db-chiavi -mindepth 1 -delete
    cifrario --decrypt /da-ripristinare | archivia -C / -xpf - foto db-chiavi
    cifrario --decrypt /da-ripristinare | tar -xOf - db/base.tar | tar --numeric-owner -C /db -xpf -
    cifrario --decrypt /da-ripristinare | tar -xOf - db/pg_wal.tar | tar --numeric-owner -C /db/pg_wal -xpf -
    chown -R --reference=/db/PG_VERSION /db/pg_wal
    echo "Database e foto ripristinati." ;;
  *) errore "uso: adesso | ogni-giorno | recente | controlla | configurazione | ripristina" ;;
esac
