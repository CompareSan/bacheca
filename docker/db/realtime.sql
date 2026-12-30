\set utente `echo "$POSTGRES_USER"`
create schema if not exists _realtime;
alter schema _realtime owner to :utente;
