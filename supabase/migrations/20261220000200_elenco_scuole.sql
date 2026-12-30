-- L'elenco delle Scuole della Federazione, firmato dall'associazione (ADR 0004).
-- La firma e il contenuto li controlla il server (supabase/functions/_shared/elenco.ts) prima di
-- salvare; qui si decide solo se l'elenco è abbastanza recente.

-- ─────────────────────────────────────────── Tabelle

-- L'ultimo elenco valido. Nessuna riga = questa Scuola non ne ha mai letto uno.
create table public.elenco_federazione (
  unica boolean primary key default true check (unica),
  numero bigint not null check (numero > 0),
  -- Il testo firmato, così com'è: un altro con lo stesso numero si riconosce da qui.
  contenuto text not null,
  -- L'ultima volta che è stato scaricato e trovato valido, anche se era lo stesso.
  letto_il timestamptz not null
);

-- Le Scuole dell'ultimo elenco, compresa questa.
create table public.scuole_federazione (
  id uuid primary key,
  nome text not null,
  indirizzo text not null,
  chiave text not null,
  stato text not null check (stato in ('ammessa', 'sospesa')),
  -- È questa Scuola? Lo dice la configurazione del server a ogni lettura dell'elenco.
  questa boolean not null default false,
  -- Quante volte l'associazione l'ha sospesa in tutto: un numero più alto di quello salvato dice che c'è
  -- stata una sospensione, anche se tra due letture è già stata riammessa.
  sospensioni bigint not null,
  -- Quando è stato chiesto l'ultimo elenco dei suoi Condivisi andato a buon fine (sostituisci_copie).
  copie_chieste_il timestamptz
);

alter table public.elenco_federazione enable row level security;
alter table public.scuole_federazione enable row level security;

create policy elenco_federazione_select on public.elenco_federazione for select to authenticated
  using ((select public.e_referente()));
-- I nomi delle altre Scuole servono a tutti i Membri; quelle Sospese le vedono solo i Referenti.
create policy scuole_federazione_select on public.scuole_federazione for select to authenticated
  using ((select public.e_referente()) or (stato = 'ammessa' and (select public.e_membro())));

grant select on public.elenco_federazione to authenticated;
grant select (id, nome, stato, questa) on public.scuole_federazione to authenticated;

-- ─────────────────────────────────────────── Questa Scuola

-- Questa Scuola fa parte della Federazione e non è Sospesa?
create function public.nella_federazione() returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.scuole_federazione where questa and stato = 'ammessa');
$$;

-- Questa Scuola può scambiare qualcosa con le altre? Non se da 24 ore non riesce a leggere un elenco
-- valido: potrebbe non sapere di una sospensione. Riprende da sola alla prima lettura riuscita.
create function public.scambi_attivi(p_adesso timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select public.nella_federazione()
    and exists (select 1 from public.elenco_federazione where letto_il > p_adesso - interval '24 hours');
$$;

-- Lo stesso per l'app, con il motivo: 'fuori' dalla Federazione, 'attivi', 'sospesa', 'elenco_vecchio'.
-- Il motivo lo sanno solo i Referenti: agli altri Membri risponde 'fermi'. Qui l'orologio è quello del
-- database, perché la pausa comincia anche se nessun server chiama.
create function public.stato_scambi() returns text
language sql stable security definer set search_path = '' as $$
  select case
    when not public.e_membro() or not exists (select 1 from public.scuole_federazione where questa) then 'fuori'
    when public.scambi_attivi(now()) then 'attivi'
    when not public.e_referente() then 'fermi'
    when public.nella_federazione() then 'elenco_vecchio'
    else 'sospesa'
  end;
$$;

-- ─────────────────────────────────────────── Sospensione

-- Ciò che una sospensione chiude per sempre: non torna con la riammissione, al massimo si riceve da capo.
-- p_scuola è la Scuola sospesa; null = è questa, quindi vale per gli scambi con tutte.
create function public.chiudi_scambi(p_scuola uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.copie where p_scuola is null or scuola_id = p_scuola;
  -- Le Adesioni, in entrambe le direzioni (20261220000500_adesioni_altrove.sql).
  perform public.chiudi_adesioni_da_fuori(p_scuola);
  perform public.chiudi_adesioni_altrove(p_scuola);
  -- Le Segnalazioni non ancora arrivate (20261220000700_segnalazioni.sql).
  perform public.annulla_segnalazioni(p_scuola);
end $$;

-- Una volta per ogni sospensione, vista mentre dura o scoperta dopo. Le pause dell'elenco non passano di qui.
create function public.tg_sospensione() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.chiudi_scambi(case when not new.questa then new.id end);
  return null;
end $$;
create trigger sospensione after update of sospensioni on public.scuole_federazione
  for each row when (new.sospensioni > old.sospensioni)
  execute function public.tg_sospensione();

-- ─────────────────────────────────────────── RPC per il server

-- Salva un elenco già verificato. false = rifiutato, perché è più vecchio di quello che c'è o perché
-- ha lo stesso numero ma un contenuto diverso. p_questa è l'identificativo di questa Scuola, se ne ha uno.
create function public.salva_elenco(p_contenuto text, p_questa uuid, p_adesso timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
declare c jsonb := p_contenuto::jsonb;
begin
  -- Un'unica istruzione: due letture insieme si mettono in fila sulla riga.
  insert into public.elenco_federazione as e (numero, contenuto, letto_il)
  values ((c ->> 'numero')::bigint, p_contenuto, p_adesso)
  on conflict (unica) do update
    set numero = excluded.numero, contenuto = excluded.contenuto, letto_il = excluded.letto_il
    where e.numero < excluded.numero or e.contenuto = excluded.contenuto;
  if not found then return false; end if;

  insert into public.scuole_federazione (id, nome, indirizzo, chiave, stato, sospensioni, questa)
  select s.id, s.nome, s.indirizzo, s.chiave, s.stato, s.sospensioni, s.id is not distinct from p_questa
  from jsonb_to_recordset(c -> 'scuole') as s (id uuid, nome text, indirizzo text, chiave text, stato text, sospensioni bigint)
  on conflict (id) do update
    set nome = excluded.nome, indirizzo = excluded.indirizzo, chiave = excluded.chiave, stato = excluded.stato,
        sospensioni = excluded.sospensioni, questa = excluded.questa;
  delete from public.scuole_federazione f
  where not exists (select 1 from jsonb_array_elements(c -> 'scuole') s where (s ->> 'id')::uuid = f.id);
  return true;
end $$;

-- ─────────────────────────────────────────── Lavori pianificati

-- Chiede all'Edge Function `lavori` di eseguire un lavoro che ha bisogno della rete. Indirizzo e
-- segreto stanno in Vault: finché mancano, la Scuola non usa la Federazione e non succede niente.
-- Il segreto passa dalla coda di pg_net, leggibile nel database: per questo non è la chiave del
-- server, e chi lo scopre può solo far ripetere un lavoro.
create function public.chiama_lavoro(p_lavoro text) returns void
language plpgsql set search_path = '' as $$
declare
  url text := (select decrypted_secret from vault.decrypted_secrets where name = 'lavori_url');
  segreto text := (select decrypted_secret from vault.decrypted_secrets where name = 'lavori_segreto');
begin
  if url is null or segreto is null then return; end if;
  perform net.http_post(
    url => url,
    headers => jsonb_build_object('Content-Type', 'application/json', 'x-segreto-lavori', segreto),
    body => jsonb_build_object('lavoro', p_lavoro),
    timeout_milliseconds => 60000
  );
end $$;

-- Come chiama_lavoro, ma senza poter far fallire la transazione che la esegue, nemmeno se mancano
-- pg_net o Vault: per i lavori che partono dall'azione di un Utente o dalla richiesta di un'altra Scuola.
create function public.prova_lavoro(p_lavoro text) returns void
language plpgsql set search_path = '' as $$
begin
  perform public.chiama_lavoro(p_lavoro);
exception when others then
  raise warning 'Lavoro % non avviato: %', p_lavoro, sqlstate;
end $$;

-- Tutti i lavori pianificati della Scuola. Ripeterla non li raddoppia: serve dopo un ripristino,
-- perché i lavori non sono nel backup.
create function public.pianifica_lavori() returns void
language plpgsql set search_path = '' as $$
begin
  perform cron.schedule('federazione-elenco', '*/10 * * * *', $c$select public.chiama_lavoro('elenco')$c$);
  perform cron.schedule('federazione-copie', '5 * * * *', $c$select public.chiama_lavoro('copie')$c$);
  perform cron.schedule('federazione-copie-scadute', '35 * * * *', $c$select public.cancella_copie_scadute(now())$c$);
  perform cron.schedule('federazione-segnali', '* * * * *', $c$select public.riprendi_segnali()$c$);
  -- Senza niente in sospeso non chiama il server.
  perform cron.schedule('federazione-adesioni', '*/10 * * * *',
    $c$select public.chiama_lavoro('adesioni')
       where exists (select 1 from public.adesioni_altrove where stato = 'incerta')
         or exists (select 1 from public.rimozioni_altrove)$c$);
  perform cron.schedule('federazione-stato-adesioni', '25 * * * *',
    $c$select public.chiama_lavoro('stato-adesioni')
       where exists (select 1 from public.adesioni_altrove where stato in ('confermata', 'chiusa'))$c$);
  perform cron.schedule('federazione-scadenze-adesioni', '45 3 * * *', $c$select public.scadenze_adesioni(now())$c$);
  perform cron.schedule('federazione-segnalazioni', '*/10 * * * *',
    $c$select public.chiama_lavoro('segnalazioni')
       where exists (select 1 from public.segnalazioni where invio_stato = 'da_mandare')$c$);
  perform cron.schedule('federazione-segnalazioni-vecchie', '50 3 * * *',
    $c$select public.cancella_segnalazioni_vecchie(now())$c$);
  perform cron.schedule('federazione-richieste-scadute', '15 * * * *',
    $c$select public.cancella_richieste_scadute(now())$c$);
  perform cron.schedule('account-inutilizzati', '40 3 * * *', $c$select public.elimina_account_inutilizzati(now())$c$);
  -- pg_cron non cancella mai da solo il registro delle esecuzioni.
  perform cron.schedule('pulizia-registro-lavori', '30 3 * * *',
    $c$delete from cron.job_run_details where end_time < now() - interval '7 days'$c$);
end $$;

-- ─────────────────────────────────────────── Privilegi sulle funzioni

revoke execute on function
  public.salva_elenco(text, uuid, timestamptz), public.chiama_lavoro(text), public.prova_lavoro(text),
  public.pianifica_lavori(),
  public.nella_federazione(), public.scambi_attivi(timestamptz), public.stato_scambi(),
  public.chiudi_scambi(uuid), public.tg_sospensione()
from public, anon, authenticated;
grant execute on function public.stato_scambi() to authenticated;
grant execute on function public.salva_elenco(text, uuid, timestamptz) to service_role;

-- ─────────────────────────────────────────── Avvio

-- Nei test (PGlite) le due estensioni non esistono e al loro posto c'è uno stub.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    grant usage on schema cron to postgres;
    grant all privileges on all tables in schema cron to postgres;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
  end if;
end $$;

select public.pianifica_lavori();
