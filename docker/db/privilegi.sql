-- L'immagine concede ai client ogni tabella e funzione nuova di public. Le migration contano invece di
-- partire da zero e concedere solo ciò che serve: senza queste righe i GRANT per colonna non limitano niente.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated, service_role;
