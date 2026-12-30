-- Si entra con email e password, conservate sul server della Scuola (ADR 0006). Google non serve più.
-- Nessuno si iscrive da solo: l'account lo crea un Referente (aggiungi_persone), o l'amministrazione per il
-- primo (nomina_referente_da_email), con una password provvisoria da cambiare al primo accesso.
-- Le password le controlla Supabase Auth, che legge auth.users; a scriverle è solo questo file, sempre come
-- hash bcrypt. Auth non deve offrire altri modi di cambiare account, email o password (docker/web/comune.caddy).

-- ─────────────────────────────────────────── Tabelle

-- Un account creato dalla Scuola. Senza questa riga non si completa il profilo. Nessun client la legge.
create table public.accessi (
  utente_id uuid primary key references auth.users (id) on delete cascade,
  -- L'ha scelta il server e la conosce anche chi l'ha consegnata: va cambiata prima di usare la bacheca.
  provvisoria boolean not null default true,
  password_il timestamptz not null default now(),
  -- Password sbagliate nell'ultima ora: tentativo_password.
  errori int not null default 0,
  errori_dal timestamptz
);
alter table public.accessi enable row level security;

-- Chi era entrato con Google resta Membro, ma gli serve una password provvisoria. Chi non aveva completato
-- il profilo non era stato riconosciuto da nessuno: se è della Scuola, lo aggiunge un Referente.
delete from auth.users where id not in (select id from public.profili);
insert into public.accessi (utente_id, provvisoria) select id, false from public.profili;
delete from auth.identities where provider = 'google';

-- ─────────────────────────────────────────── Via Google

drop function public.motivo_account_rifiutato();
drop function public.riammetti_membro(bigint);
drop function public.domini_google(uuid);
drop function public.email_google(uuid);
drop function public.account_google(uuid);
-- Chi è rimosso non può più tornare da solo: non serve ricordarsi di lui.
drop table public.esclusioni;

drop function public.configura_scuola(text, text[]);
alter table public.scuola drop column domini;
create function public.configura_scuola(p_nome text) returns void
language sql security definer set search_path = public as $$
  insert into scuola (nome) values (trim(p_nome)) on conflict (unica) do update set nome = excluded.nome;
$$;

-- ─────────────────────────────────────────── Password

-- Tre gruppi di quattro caratteri che non si confondono tra loro: circa 59 bit, da leggere o copiare a mano.
create function public.password_casuale() returns text
language sql volatile set search_path = '' as $$
  select string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', get_byte(b, i) % 31 + 1, 1)
    || case when i in (3, 7) then '-' else '' end, '' order by i)
  from (select extensions.gen_random_bytes(12) as b) r, generate_series(0, 11) i;
$$;

-- Dà all'account una password provvisoria nuova e chiude le sessioni aperte. Costo basso: è casuale, non si indovina.
create function public.assegna_password_provvisoria(p_utente uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_password text := password_casuale();
begin
  update auth.users set encrypted_password = extensions.crypt(v_password, extensions.gen_salt('bf', 6)), updated_at = now()
  where id = p_utente;
  insert into accessi (utente_id) values (p_utente)
  on conflict (utente_id) do update set provvisoria = true, password_il = now(), errori = 0, errori_dal = null;
  delete from auth.sessions where user_id = p_utente;
  return v_password;
end $$;

-- Crea l'account come farebbe Supabase Auth, con l'email già confermata: non mandiamo email. I campi vuoti
-- non possono essere null, o Auth non riesce a leggere l'account. Restituisce la password provvisoria.
create function public.crea_account(p_email text, p_nome text, p_cognome text) returns text
language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid(); v_email text := lower(trim(p_email));
begin
  if v_email is null or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' or length(v_email) > 254 then
    raise exception 'Non è un''email: "%"', left(p_email, 80);
  end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'C''è già un account con l''email %', v_email;
  end if;
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email, now(),
    '{"provider": "email", "providers": ["email"]}', jsonb_build_object('nome', p_nome, 'cognome', p_cognome),
    now(), now(), '', '', '', '');
  insert into auth.identities (provider_id, user_id, provider, identity_data, created_at, updated_at)
  values (v_id::text, v_id, 'email', jsonb_build_object('sub', v_id, 'email', v_email, 'email_verified', true), now(), now());
  return assegna_password_provvisoria(v_id);
end $$;

-- Registra un tentativo e dice se si può entrare. Dopo 30 password sbagliate in un'ora l'account aspetta la fine
-- dell'ora, anche con quella giusta; una password provvisoria nuova lo sblocca. Il limite è per account e non per
-- indirizzo: a scuola escono tutti dallo stesso. Chi è già entrato resta dentro.
create function public.tentativo_password(p_utente uuid, p_giusta boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare a accessi;
begin
  select * into a from accessi where utente_id = p_utente for update;
  if not found then return false; end if;
  if a.errori_dal is null or a.errori_dal < now() - interval '1 hour' then a.errori := 0; end if;
  if a.errori >= 30 then return false; end if;
  if not p_giusta then
    update accessi set errori = a.errori + 1, errori_dal = case when a.errori = 0 then now() else a.errori_dal end
    where utente_id = p_utente;
  elsif a.errori > 0 then
    update accessi set errori = 0, errori_dal = null where utente_id = p_utente;
  end if;
  return p_giusta;
end $$;

-- La chiama Supabase Auth a ogni accesso, dopo aver confrontato la password (GOTRUE_HOOK_PASSWORD_…).
create function public.verifica_password(evento jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_giusta boolean := (evento ->> 'valid')::boolean;
begin
  if tentativo_password((evento ->> 'user_id')::uuid, v_giusta) or not v_giusta then
    return '{"decision": "continue"}'; -- se è sbagliata risponde Auth
  end if;
  return '{"decision": "reject", "message": "Troppi tentativi"}';
end $$;

-- true = la password è provvisoria: va cambiata prima di tutto. null = l'account non c'è più, anche se la
-- sessione è ancora aperta.
create function public.password_da_cambiare() returns boolean
language sql stable security definer set search_path = public as $$
  select provvisoria from accessi where utente_id = auth.uid();
$$;

-- Serve sempre quella attuale: una sessione lasciata aperta non basta a prendersi l'account. false = quella
-- attuale è sbagliata (è un risultato e non un errore, o il tentativo non resterebbe contato).
create function public.cambia_password(p_attuale text, p_nuova text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_hash text; v_email text;
begin
  select encrypted_password, email into v_hash, v_email from auth.users where id = auth.uid();
  if not found then raise exception 'Questo account è stato eliminato: esci e accedi di nuovo'; end if;
  if coalesce(length(p_nuova), 0) < 10 then raise exception 'La password nuova deve avere almeno 10 caratteri'; end if;
  -- bcrypt ignora ciò che viene dopo.
  if octet_length(p_nuova) > 72 then raise exception 'La password nuova è troppo lunga'; end if;
  if p_nuova = p_attuale then raise exception 'La password nuova deve essere diversa da quella di adesso'; end if;
  if (select count(distinct c) from regexp_split_to_table(p_nuova, '') c) < 5
    or position(split_part(lower(v_email), '@', 1) in lower(p_nuova)) > 0 then
    raise exception 'Questa password si indovina facilmente: scegline una senza il tuo indirizzo email e con caratteri diversi';
  end if;
  if not tentativo_password(auth.uid(), coalesce(extensions.crypt(p_attuale, v_hash) = v_hash, false)) then return false; end if;

  update auth.users set encrypted_password = extensions.crypt(p_nuova, extensions.gen_salt('bf', 10)), updated_at = now()
  where id = auth.uid();
  update accessi set provvisoria = false, password_il = now() where utente_id = auth.uid();
  -- Chi era entrato altrove deve rientrare; qui si resta dentro.
  delete from auth.sessions where user_id = auth.uid()
    and id::text is distinct from nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id';
  return true;
end $$;

-- ─────────────────────────────────────────── Ingresso e uscita

create or replace function public.completa_profilo(p_nome text, p_cognome text, p_data_nascita date) returns void
language plpgsql security definer set search_path = public as $$
declare v_provvisoria boolean;
begin
  if auth.uid() is null then raise exception 'Serve l''accesso'; end if;
  -- Una sessione può restare aperta dopo che l'account è stato rimosso.
  v_provvisoria := password_da_cambiare();
  if v_provvisoria is null then raise exception 'Questo account è stato eliminato: esci e accedi di nuovo'; end if;
  if v_provvisoria then raise exception 'Prima scegli una password tua'; end if;
  if not exists (select 1 from scuola) then
    raise exception 'La Scuola non è ancora configurata: avvisa chi gestisce la bacheca.';
  end if;
  -- Con una data null il confronto qui sotto non scatterebbe.
  if p_data_nascita is null then raise exception 'Indica la data di nascita'; end if;
  if p_data_nascita > (current_date - interval '14 years')::date then
    raise exception 'Per usare la bacheca servono almeno 14 anni: potrai entrare quando li avrai compiuti';
  end if;
  if coalesce(trim(p_nome), '') = '' or coalesce(trim(p_cognome), '') = '' then
    raise exception 'Indica nome e cognome';
  end if;
  if p_nome ~ '[()（）]' or p_cognome ~ '[()（）]' then
    raise exception 'Nome e cognome non possono contenere parentesi tonde';
  end if;
  insert into profili (id, nome, cognome) values (auth.uid(), trim(p_nome), trim(p_cognome))
  on conflict (id) do update set nome = excluded.nome, cognome = excluded.cognome;
  -- Da qui il nome sta nel profilo, dove la persona può correggerlo.
  update auth.users set raw_user_meta_data = '{}' where id = auth.uid();

  -- Se era già stato nominato Referente dall'amministrazione, lo diventa adesso. Con un update, non
  -- nell'insert: i trigger che seguono i Referenti guardano gli update.
  delete from nomine_in_attesa where email = (select lower(email) from auth.users where id = auth.uid());
  if found then update profili set personale = true, referente = true where id = auth.uid(); end if;
end $$;

-- Rimuovere un Membro, o chi è stato aggiunto e non è ancora entrato, elimina il suo account con le stesse regole
-- dell'eliminazione volontaria. Per tornare va aggiunto di nuovo, ed entra come studente.
create or replace function public.rimuovi_membro(p_utente uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not e_referente() then raise exception 'Solo un Referente può rimuovere un Membro'; end if;
  if ultimo_referente(p_utente) then
    raise exception 'È l''unico Referente: prima di rimuoverlo nominane un altro';
  end if;
  delete from auth.users where id = p_utente;
  if not found then raise exception 'Non è un Membro della Scuola'; end if;
end $$;

-- Ogni giorno (pianifica_lavori): elimina gli account non usati da oltre 12 mesi, Referenti compresi, con le
-- stesse regole dell'eliminazione volontaria, e quelli rimasti senza profilo per 30 giorni dall'ultima password.
-- Le password provvisorie dei Membri dopo 30 giorni non valgono più. Per tornare serve un Referente.
create or replace function public.elimina_account_inutilizzati(p_adesso timestamptz) returns void
language sql security definer set search_path = public as $$
  delete from auth.users a
  where exists (
    select 1 from profili p left join utilizzi u on u.utente_id = p.id
    where p.id = a.id and coalesce(u.il, p.created_at::date) < (p_adesso - interval '12 months')::date
  ) or (
    not exists (select 1 from profili where id = a.id)
    and not exists (select 1 from accessi where utente_id = a.id and password_il >= p_adesso - interval '30 days')
  );
  update auth.users set encrypted_password = null
  where id in (select utente_id from accessi where provvisoria and password_il < p_adesso - interval '30 days');
$$;

-- ─────────────────────────────────────────── Per i Referenti

-- p_persone: [{"nome", "cognome", "email"}]. O si aggiungono tutte o nessuna, e l'errore dice quale riga
-- correggere. Le password provvisorie si vedono solo qui: dopo ne resta l'hash.
create function public.aggiungi_persone(p_persone jsonb)
returns table (nome text, cognome text, email text, password text)
language plpgsql security definer set search_path = public as $$
declare p record;
begin
  if not e_referente() then raise exception 'Solo un Referente può aggiungere persone'; end if;
  if jsonb_typeof(p_persone) is distinct from 'array' or jsonb_array_length(p_persone) = 0 then
    raise exception 'Scrivi almeno una persona';
  end if;
  if jsonb_array_length(p_persone) > 200 then raise exception 'Aggiungi al massimo 200 persone alla volta'; end if;
  for p in
    select n, trim(x ->> 'nome') as nome, trim(x ->> 'cognome') as cognome, lower(trim(x ->> 'email')) as email
    from jsonb_array_elements(p_persone) with ordinality t (x, n) order by n
  loop
    if coalesce(length(p.nome), 0) not between 1 and 60 or coalesce(length(p.cognome), 0) not between 1 and 60
      or p.nome || p.cognome ~ '[()（）]' then
      raise exception 'Riga %: servono nome, cognome ed email, senza parentesi', p.n;
    end if;
    begin
      password := crea_account(p.email, p.nome, p.cognome);
    exception when raise_exception then raise exception 'Riga %: %', p.n, sqlerrm;
    end;
    nome := p.nome; cognome := p.cognome; email := p.email;
    return next;
  end loop;
end $$;

-- Per chi l'ha dimenticata, o ha lasciato scadere la prima. Quella di un Referente la rifà solo l'amministrazione:
-- chi la rifà può entrare al posto suo finché non viene cambiata.
create function public.nuova_password(p_utente uuid) returns table (email text, password text)
language plpgsql security definer set search_path = public as $$
begin
  if not e_referente() then raise exception 'Solo un Referente può dare una password nuova'; end if;
  if exists (select 1 from profili where id = p_utente and referente) then
    raise exception 'È un Referente: la password nuova gliela dà chi gestisce il server';
  end if;
  select u.email into email from auth.users u where u.id = p_utente;
  if not found then raise exception 'Non è più tra le persone della Scuola'; end if;
  password := assegna_password_provvisoria(p_utente);
  return next;
end $$;

-- Gli account della Scuola con la loro email. entrato = ha completato il profilo. Per chi non è Referente è vuota.
create function public.account_della_scuola() returns table (id uuid, email text, nome text, cognome text, entrato boolean)
language sql stable security definer set search_path = public as $$
  select u.id, u.email, coalesce(p.nome, u.raw_user_meta_data ->> 'nome', ''), coalesce(p.cognome, u.raw_user_meta_data ->> 'cognome', ''),
    p.id is not null
  from accessi a join auth.users u on u.id = a.utente_id left join profili p on p.id = u.id
  where e_referente() order by u.email;
$$;

-- ─────────────────────────────────────────── Amministrazione, dal server (./bacheca)

-- Rende Personale e Referente chi ha quell'email (maiuscole e spazi ai lati non contano). Se non ha ancora un
-- profilo la nomina resta in attesa, e vale appena lo completa; se non ha un account lo crea. Ripeterla non dà errore.
create or replace function public.nomina_referente_da_email(p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare v_email text := lower(trim(p_email)); v_utente uuid; v_password text;
begin
  if v_email is null or v_email not like '%_@_%' then raise exception 'Non è un''email: "%"', p_email; end if;
  select id into v_utente from auth.users where lower(email) = v_email;
  if not found then v_password := crea_account(v_email, '', ''); end if;
  update profili set personale = true, referente = true where id = v_utente;
  if found then return 'Fatto: ora è Referente.'; end if;
  insert into nomine_in_attesa (email) values (v_email) on conflict do nothing;
  if v_password is null then
    return format('In attesa: %s sarà Referente appena entra e completa il profilo.', v_email);
  end if;
  return format(E'Account creato: %s sarà Referente appena entra e completa il profilo.\nPassword provvisoria, da cambiare al primo accesso: %s', v_email, v_password);
end $$;

-- Una password provvisoria nuova per chiunque, Referenti compresi.
create function public.nuova_password_da_email(p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare v_utente uuid;
begin
  select id into v_utente from auth.users where lower(email) = lower(trim(p_email));
  if not found then raise exception 'Nessun account con l''email "%"', trim(p_email); end if;
  return assegna_password_provvisoria(v_utente);
end $$;

-- ─────────────────────────────────────────── Privilegi

revoke execute on function
  public.configura_scuola(text), public.password_casuale(), public.assegna_password_provvisoria(uuid),
  public.crea_account(text, text, text), public.tentativo_password(uuid, boolean), public.verifica_password(jsonb),
  public.password_da_cambiare(), public.cambia_password(text, text),
  public.aggiungi_persone(jsonb), public.nuova_password(uuid), public.account_della_scuola(),
  public.nuova_password_da_email(text)
from public, anon, authenticated;
grant execute on function
  public.password_da_cambiare(), public.cambia_password(text, text),
  public.aggiungi_persone(jsonb), public.nuova_password(uuid), public.account_della_scuola()
to authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.verifica_password(jsonb) to supabase_auth_admin;
