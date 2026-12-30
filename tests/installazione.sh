#!/usr/bin/env bash
# Prova vera di installazione, aggiornamento e ritorno indietro, con Docker e un registro locale.
# Costruisce tre versioni finte dal codice di questa cartella e le installa in una cartella temporanea.
#
#   tests/installazione.sh                       tutto
#   tests/installazione.sh <pacchetto> <versione>  solo l'installazione di una versione già nel registro
#
# Usa le porte 5055 (registro), 80 e 8448: ferma prima la bacheca che c'è su questo computer. Il progetto Docker
# è `bacheca-prova`, e alla fine si cancella.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."

export COMPOSE_PROJECT_NAME=bacheca-prova PORTA_HTTP=80 PORTA_HTTPS=8448
CASA=$(mktemp -d)
DOVE="$CASA/bacheca"
passo() { printf '\n── %s\n' "$*"; }
fallito() { printf '✗ PROVA FALLITA: %s\n' "$*" >&2; exit 1; }
pulisci() {
  docker compose -p "$COMPOSE_PROJECT_NAME" down --volumes --remove-orphans >/dev/null 2>&1 || true
  docker rm -f bacheca-prova-registro >/dev/null 2>&1 || true
  rm -rf "$CASA"
}
trap pulisci EXIT
contiene() { grep -qF "$1" "$CASA/uscita" || { cat "$CASA/uscita"; fallito "manca \"$1\""; }; }
esegui() { "$@" >"$CASA/uscita" 2>&1 || { cat "$CASA/uscita"; fallito "$*"; }; }
fallisce() { if "$@" >"$CASA/uscita" 2>&1; then cat "$CASA/uscita"; fallito "doveva fallire: $*"; fi; }

installa() { # installa <pacchetto:versione>
  mkdir -p "$DOVE"
  esegui docker run --rm --user "$(id -u):$(id -g)" -v "$DOVE:/bacheca" "$1"
  [[ ! -e "$DOVE/.git" && ! -e "$DOVE/src" ]] || fallito "il pacchetto contiene il codice"
  # Nome, indirizzo, primo Referente, cartella dei backup.
  esegui "$DOVE/bacheca" installa < <(printf '%s\n' "Liceo di Prova" "http://localhost" "preside@prova.invalid" "")
  contiene "Tutto a posto."
  contiene "Account creato"
  local chiave; chiave=$(sed -n 's/^VITE_SUPABASE_ANON_KEY=//p' "$DOVE/.env")
  curl -fsS http://localhost/configurazione.js | grep -qF "\"$chiave\"" || fallito "la chiave non arriva al browser"
}

if [[ $# -eq 2 ]]; then
  passo "Installo $1:$2"
  installa "$1:$2"
  echo "Riuscita."
  exit
fi

REGISTRO=localhost:5055/bacheca
docker run -d --name bacheca-prova-registro -p 127.0.0.1:5055:5000 registry:2 >/dev/null

pubblica() { # pubblica <versione> <cartella del codice>
  local t
  for t in web server pacchetto; do
    docker build -q -f "$2/docker/Dockerfile" --target "$t" --build-arg "VERSIONE=$1" --build-arg "PACCHETTO=$REGISTRO" \
      -t "$REGISTRO:$1$([[ $t == pacchetto ]] || echo "-$t")" "$2" >/dev/null
    docker push -q "$REGISTRO:$1$([[ $t == pacchetto ]] || echo "-$t")" >/dev/null
  done
  docker tag "$REGISTRO:$1" "$REGISTRO:latest"
  docker push -q "$REGISTRO:latest" >/dev/null
}
copia_con() { # copia_con <nome> <sql>: il codice di adesso con una migration in più
  mkdir -p "$CASA/$1"
  git ls-files -co --exclude-standard -z | xargs -0 tar -cf - | tar -xf - -C "$CASA/$1"
  echo "$2" > "$CASA/$1/supabase/migrations/20990101000000_prova.sql"
}
versione_ora() { sed -n 's/^VERSIONE=//p' "$DOVE/.versione"; }
conta() { "$DOVE/bacheca" sql <<<"$1" | grep -oE '[0-9]+' | head -n1; }

passo "Pubblico e installo la 1.0.0"
pubblica 1.0.0 .
installa "$REGISTRO:1.0.0"
cp "$DOVE/.env" "$CASA/env-prima"

passo "Il backup fatto installando contiene già la nomina del Referente"
primo=$(find "$DOVE/backup" -name 'bacheca-*.tar.gpg' | sort | tail -n1)
BACKUP_PASSPHRASE=$(sed -n 's/^BACKUP_PASSPHRASE=//p' "$DOVE/.env") esegui "$DOVE/bacheca" ripristina "$primo" <<<RIPRISTINA
esegui "$DOVE/bacheca" controlla
contiene "Il primo Referente è nominato"
echo "create table public.della_scuola (n int); insert into public.della_scuola values (42);" | "$DOVE/bacheca" sql >/dev/null

passo "Senza versioni nuove non cambia niente"
esegui "$DOVE/bacheca" aggiorna
contiene "Hai già questa versione: 1.0.0"

passo "Aggiorno alla 1.1.0, che ha una migration in più"
copia_con nuova "create table public.nuova_tabella (n int);"
pubblica 1.1.0 "$CASA/nuova"
esegui "$DOVE/bacheca" aggiorna
contiene "Backup pronto"
contiene "Versione: 1.1.0"
contiene "Tutto a posto."
[[ "$(versione_ora)" == 1.1.0 ]] || fallito "versione $(versione_ora)"
cmp -s "$DOVE/.env" "$CASA/env-prima" || fallito ".env è cambiato"
[[ "$(conta "select n from public.della_scuola")" == 42 ]] || fallito "dati persi"
[[ "$(conta "select count(*) from public.nuova_tabella")" == 0 ]] || fallito "migration non applicata"

passo "Torno alla 1.0.0: il database è più recente e lo dice"
fallisce "$DOVE/bacheca" torna
contiene "Versione: 1.0.0"
contiene "Il database è di una versione più recente"
[[ ! -e "$DOVE/supabase/migrations/20990101000000_prova.sql" ]] || fallito "è rimasta la migration nuova"
passo "Con il backup fatto prima dell'aggiornamento è di nuovo tutto a posto"
backup=$(find "$DOVE/backup" -name 'bacheca-*.tar.gpg' | sort | tail -n1)
export BACKUP_PASSPHRASE; BACKUP_PASSPHRASE=$(sed -n 's/^BACKUP_PASSPHRASE=//p' "$DOVE/.env")
esegui "$DOVE/bacheca" ripristina "$backup" <<<RIPRISTINA
esegui "$DOVE/bacheca" controlla
contiene "Tutto a posto."

passo "Una versione che non parte: si torna indietro senza perdere dati"
copia_con rotta "create table public.nuova_tabella (n int); select 1/0;"
pubblica 1.2.0 "$CASA/rotta"
fallisce "$DOVE/bacheca" aggiorna
contiene "./bacheca torna rimette la versione 1.0.0"
esegui "$DOVE/bacheca" torna
contiene "Tutto a posto."
[[ "$(versione_ora)" == 1.0.0 ]] || fallito "versione $(versione_ora)"
[[ "$(conta "select n from public.della_scuola")" == 42 ]] || fallito "dati persi"

passo "Se il registro non risponde resta tutto com'era"
docker stop bacheca-prova-registro >/dev/null
fallisce "$DOVE/bacheca" aggiorna
contiene "La bacheca è rimasta com'era"
esegui "$DOVE/bacheca" controlla

echo
echo "Tutte le prove sono riuscite."
