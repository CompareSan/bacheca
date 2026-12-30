-- Solo alla prima preparazione del database: la password dei ruoli con cui si collegano i servizi.
\set password `echo "$POSTGRES_PASSWORD"`
alter user authenticator with password :'password';
alter user supabase_auth_admin with password :'password';
alter user supabase_storage_admin with password :'password';
