#!/usr/bin/env bash
# Porta il database alla versione del codice e ci scrive la configurazione. Ripeterlo non fa danni.
set -euo pipefail

sql() { psql -X -q -v ON_ERROR_STOP=1 "$@"; }

# ── Migration. La tabella è la stessa della Supabase CLI.
sql <<'SQL'
set client_min_messages = warning;
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, name text);
SQL
for file in /migrations/*.sql; do
  nome=$(basename "$file" .sql)
  versione=${nome%%_*}
  [[ -z "$(sql -At -c "select 1 from supabase_migrations.schema_migrations where version = '$versione'")" ]] || continue
  echo "Migration $nome"
  # Tutta o niente: se fallisce il database resta alla versione precedente.
  sql --single-transaction -f "$file" \
    -c "insert into supabase_migrations.schema_migrations (version, name) values ('$versione', '${nome#*_}')"
done

# ── Lavori pianificati. Senza l'indirizzo dell'elenco la Scuola non è nella Federazione: niente segreti, niente chiamate.
sql -v segreto="$LAVORI_SEGRETO" -v elenco="$FEDERAZIONE_ELENCO_URL" >/dev/null <<'SQL'
begin;
delete from vault.secrets where name in ('lavori_url', 'lavori_segreto');
select vault.create_secret('http://server:3000/functions/v1/lavori', 'lavori_url') where :'elenco' <> '';
select vault.create_secret(:'segreto', 'lavori_segreto') where :'elenco' <> '';
select public.pianifica_lavori();
commit;
SQL

# ── Nome della Scuola.
if [[ -n "$SCUOLA_NOME" ]]; then
  sql -v nome="$SCUOLA_NOME" >/dev/null <<'SQL'
select public.configura_scuola(:'nome');
SQL
else
  echo "Scuola non configurata: finché manca SCUOLA_NOME non entra nessuno."
fi
echo "Database pronto."
