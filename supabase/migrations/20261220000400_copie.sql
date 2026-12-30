-- Gli Annunci Condivisi delle altre Scuole (ADR 0004): cosa di un Annuncio esce da questa Scuola e le
-- Copie che questa Scuola conserva, con i segnali che le tengono aggiornate. Le scarica il server
-- (supabase/functions/_shared/copie.ts).

-- ─────────────────────────────────────────── Tabelle

-- L'identificativo lo sceglie la Scuola di origine, quindi è unico solo insieme a lei: una Scuola non
-- può toccare le Copie di un'altra. I limiti sono gli stessi di annunci.
create table public.copie (
  scuola_id uuid not null references public.scuole_federazione (id) on delete cascade,
  -- L'identificativo dell'originale: serve per aderire.
  id uuid not null,
  tipo public.tipo_annuncio not null,
  titolo text not null check (length(trim(titolo)) between 1 and 80),
  testo text not null check (length(testo) <= 600),
  luogo text check (length(luogo) <= 80),
  quando text check (length(quando) <= 80),
  -- Già abbreviato dalla Scuola di origine: nome e iniziale del cognome.
  autore text not null check (length(autore) between 1 and 70),
  personale boolean not null,
  adesioni int not null check (adesioni >= 0),
  -- La Proposta a cui è collegata una Richiesta: un'altra Copia della stessa Scuola.
  proposta_id uuid,
  -- Quando è arrivata qui la prima volta: gli aggiornamenti non la cambiano.
  arrivata_il timestamptz not null,
  -- Un Referente di questa Scuola l'ha tolta dalla vista dei Membri.
  nascosta boolean not null default false,
  primary key (scuola_id, id)
);

-- Le Copie Nascoste qui, anche quando la Copia non c'è: se sparisce e poi torna (condivisione interrotta,
-- scadenza, sospensione, Scuola uscita dall'elenco) è ancora Nascosta. Per questo non ha chiavi esterne;
-- del contenuto non conserva niente.
create table public.copie_nascoste (
  scuola_id uuid not null,
  id uuid not null,
  primary key (scuola_id, id)
);
alter table public.copie_nascoste enable row level security;
-- Nessun client la legge: ai Referenti basta copie.nascosta.

alter table public.copie enable row level security;

-- Le vedono i Membri, finché questa Scuola e quella di origine possono scambiarsi qualcosa. Quando questa
-- Scuola non riesce a leggere l'elenco le Copie restano, ma non si vedono: ricompaiono appena ci riesce.
create policy copie_select on public.copie for select to authenticated
  using (
    (select public.stato_scambi()) = 'attivi'
    and exists (select 1 from public.scuole_federazione s where s.id = scuola_id and s.stato = 'ammessa')
    and (not nascosta or (select public.e_referente()))
  );
grant select on public.copie to authenticated;
-- Le scrivono solo sostituisci_copie e nascondi_copia.

-- ─────────────────────────────────────────── RPC: moderazione

-- p_nascosta = true nasconde, false mostra di nuovo. Vale solo in questa Scuola. Le Adesioni già date
-- dai Membri restano, a meno che chi Nasconde scelga di toglierle (p_togli_adesioni, in ...0500).
create function public.nascondi_copia(
  p_scuola uuid, p_copia uuid, p_nascosta boolean, p_togli_adesioni boolean default false
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.e_referente() then raise exception 'Solo un Referente può nascondere una Copia'; end if;
  update public.copie set nascosta = p_nascosta where scuola_id = p_scuola and id = p_copia;
  if not found then raise exception 'Questa Copia non c''è più'; end if;
  if p_nascosta then
    insert into public.copie_nascoste (scuola_id, id) values (p_scuola, p_copia) on conflict do nothing;
    if p_togli_adesioni then perform public.togli_adesioni_alla_copia(p_scuola, p_copia); end if;
  else
    delete from public.copie_nascoste where scuola_id = p_scuola and id = p_copia;
  end if;
end $$;

-- ─────────────────────────────────────────── RPC per il server

-- Tutto ciò che questa Scuola offre alle altre: niente finché non ha un Referente che lo moderi. I campi sono elencati uno per uno: una colonna nuova
-- non esce finché non si aggiunge qui. chiudi_condivisione garantisce che un Annuncio Condiviso è
-- Aperto e non Nascosto.
create function public.annunci_condivisi() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id,
    'tipo', a.tipo,
    'titolo', a.titolo,
    'testo', a.testo,
    'luogo', a.luogo,
    'quando', a.quando,
    'autore', public.nome_abbreviato(p.nome, p.cognome),
    'personale', p.personale,
    'adesioni', (select count(*) from public.adesioni ad where ad.annuncio_id = a.id),
    'proposta', a.proposta_id
  )), '[]')
  from public.condivisioni c
    join public.annunci a on a.id = c.annuncio_id
    join public.profili p on p.id = a.autore_id
  where c.stato = 'approvata' and public.ha_referenti();
$$;

-- Le Copie di una Scuola diventano esattamente quelle dell'elenco, già controllato dal server: le nuove
-- si aggiungono, quelle che restano si aggiornano sul posto, le altre spariscono.
-- p_chiesto_il è quando l'elenco è stato chiesto: se due scaricamenti si accavallano, quello partito
-- prima non riporta indietro l'altro. Non fa niente anche se intanto la Scuola non è più collegata.
create function public.sostituisci_copie(p_scuola uuid, p_annunci jsonb, p_chiesto_il timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- Aspetta un elenco che si sta salvando: se dentro c'è una sospensione, qui si deve già vedere.
  perform 1 from public.elenco_federazione for share;
  update public.scuole_federazione set copie_chieste_il = p_chiesto_il
  where id = p_scuola and public.scuola_collegata(id, p_chiesto_il) is not null
    and (copie_chieste_il is null or copie_chieste_il <= p_chiesto_il);
  if not found then return; end if;

  delete from public.copie c
  where c.scuola_id = p_scuola
    and not exists (select 1 from jsonb_array_elements(p_annunci) a where (a ->> 'id')::uuid = c.id);

  insert into public.copie as c
    (scuola_id, id, tipo, titolo, testo, luogo, quando, autore, personale, adesioni, proposta_id, arrivata_il, nascosta)
  select p_scuola, a.id, a.tipo, a.titolo, a.testo, a.luogo, a.quando, a.autore, a.personale, a.adesioni, a.proposta, p_chiesto_il,
    exists (select 1 from public.copie_nascoste n where n.scuola_id = p_scuola and n.id = a.id)
  from jsonb_to_recordset(p_annunci) as a (
    id uuid, tipo public.tipo_annuncio, titolo text, testo text, luogo text, quando text,
    autore text, personale boolean, adesioni int, proposta uuid
  )
  -- nascosta non si aggiorna: la decide solo nascondi_copia.
  on conflict (scuola_id, id) do update
    set tipo = excluded.tipo, titolo = excluded.titolo, testo = excluded.testo, luogo = excluded.luogo,
        quando = excluded.quando, autore = excluded.autore, personale = excluded.personale,
        adesioni = excluded.adesioni, proposta_id = excluded.proposta_id
    -- Una Copia uguale non si riscrive: ogni scrittura fa ricaricare la bacheca a chi la tiene aperta.
    where (c.tipo, c.titolo, c.testo, c.luogo, c.quando, c.autore, c.personale, c.adesioni, c.proposta_id)
      is distinct from (excluded.tipo, excluded.titolo, excluded.testo, excluded.luogo, excluded.quando,
        excluded.autore, excluded.personale, excluded.adesioni, excluded.proposta_id);
end $$;

-- Le Copie di una Scuola che nessun elenco conferma da 7 giorni spariscono. Le conferma tutte insieme
-- sostituisci_copie.
create function public.cancella_copie_scadute(p_adesso timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- Aspetta un elenco che si sta salvando proprio ora: la cancellazione qui sotto vede la conferma.
  perform 1 from public.scuole_federazione where copie_chieste_il < p_adesso - interval '7 days' for update;
  delete from public.copie c using public.scuole_federazione s
  where s.id = c.scuola_id and s.copie_chieste_il < p_adesso - interval '7 days';
end $$;

-- ─────────────────────────────────────────── Segnali
--
-- Quando cambia qualcosa che le altre Scuole vedono, questa manda a tutte un segnale vuoto, e loro
-- scaricano di nuovo l'elenco. Chi manda e chi riceve fanno allo stesso modo: una riga dice che c'è
-- qualcosa da fare, un lavoro parte subito, toglie la riga e poi agisce. Un cambiamento arrivato nel
-- frattempo lascia un'altra riga, quindi l'ultimo non si perde.
-- Tra un segnale e l'altro, e tra due scaricamenti dalla stessa Scuola, passano almeno 30 secondi: ciò
-- che arriva prima aspetta riprendi_segnali, ogni minuto. Così né molti cambiamenti insieme né una
-- Scuola che manda segnali senza fine costano più di qualche richiesta al minuto.

-- Le transazioni che hanno cambiato un Condiviso dopo l'ultimo segnale. Una riga per transazione, e non
-- una sola per tutte: due Utenti che agiscono insieme non si aspettano.
create table public.cambiamenti_condivisi (transazione xid8 primary key);

-- Quando questa Scuola ha mandato l'ultimo segnale.
create table public.ultimo_segnale (
  unica boolean primary key default true check (unica),
  mandato_il timestamptz not null
);

-- I segnali delle altre Scuole: una riga per Scuola, quanti che siano.
create table public.segnali_ricevuti (
  scuola_id uuid primary key references public.scuole_federazione (id) on delete cascade,
  in_attesa boolean not null default true,
  -- Quando è partito l'ultimo scaricamento dovuto a un segnale, riuscito o no.
  scaricato_il timestamptz
);

-- Nessuna policy e nessun privilegio: le usano solo le funzioni qui sotto.
alter table public.cambiamenti_condivisi enable row level security;
alter table public.ultimo_segnale enable row level security;
alter table public.segnali_ricevuti enable row level security;

-- Da chiamare in ogni transazione che cambia ciò che annunci_condivisi restituisce. pg_net parte solo
-- dopo il commit. Se un'altra riga aspetta già, se ne occupa il lavoro che sta per prenderla o riprendi_segnali.
create function public.segnala_cambiamento() returns void
language plpgsql security definer set search_path = '' as $$
declare gia_in_attesa boolean := exists (select 1 from public.cambiamenti_condivisi);
begin
  if not public.nella_federazione() then return; end if;
  insert into public.cambiamenti_condivisi values (pg_current_xact_id()) on conflict do nothing;
  if not gia_in_attesa then perform public.prova_lavoro('segnale'); end if;
end $$;

-- true = c'è un segnale da mandare adesso, e da qui in poi si considera mandato.
create function public.prendi_cambiamenti(p_adesso timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.cambiamenti_condivisi) then return false; end if;
  insert into public.ultimo_segnale as u (mandato_il) values (p_adesso)
  on conflict (unica) do update set mandato_il = excluded.mandato_il
    where u.mandato_il <= p_adesso - interval '30 seconds';
  if not found then return false; end if;
  -- Il where serve: alle RPC Supabase vieta i delete che non ce l'hanno.
  delete from public.cambiamenti_condivisi where transazione is not null;
  return true;
end $$;

-- È arrivato un segnale. Risponde subito: a scaricare è un lavoro a parte.
create function public.ricevi_segnale(p_scuola uuid, p_adesso timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare subito boolean;
begin
  insert into public.segnali_ricevuti as s (scuola_id) values (p_scuola)
  on conflict (scuola_id) do update set in_attesa = true where not s.in_attesa
  returning s.scaricato_il is null or s.scaricato_il <= p_adesso - interval '30 seconds' into subito;
  if subito then perform public.prova_lavoro('copie-segnalate'); end if;
end $$;

-- Le Scuole collegate da cui scaricare adesso perché hanno mandato un segnale. Da qui in poi si
-- considerano scaricate: se non riesce, rimedia l'aggiornamento di ogni ora.
create function public.prendi_segnali_ricevuti(p_adesso timestamptz) returns jsonb
language sql security definer set search_path = '' as $$
  with presi as (
    update public.segnali_ricevuti set in_attesa = false, scaricato_il = p_adesso
    where in_attesa and (scaricato_il is null or scaricato_il <= p_adesso - interval '30 seconds')
    returning scuola_id
  )
  select coalesce(jsonb_agg(scuola_id), '[]') from presi where public.scuola_collegata(scuola_id, p_adesso) is not null;
$$;

-- Ogni minuto: fa ripartire ciò che ha dovuto aspettare, o il cui lavoro non è partito.
create function public.riprendi_segnali() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.cambiamenti_condivisi) then perform public.chiama_lavoro('segnale'); end if;
  if exists (select 1 from public.segnali_ricevuti where in_attesa) then
    perform public.chiama_lavoro('copie-segnalate');
  end if;
end $$;

-- ─────────────────────────────────────────── Trigger: cosa fa partire un segnale
-- Coprono i campi di annunci_condivisi. Chi ne aggiunge uno controlla anche qui.

create function public.e_condiviso(p_annuncio uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.condivisioni where annuncio_id = p_annuncio and stato = 'approvata');
$$;

-- Nascondere e chiudere un Annuncio passano da qui, perché ne interrompono la condivisione.
create function public.tg_segnala_condivisione() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.segnala_cambiamento();
  return null;
end $$;
create trigger segnala_condivisione after update of stato on public.condivisioni
  for each row when ((old.stato = 'approvata') <> (new.stato = 'approvata'))
  execute function public.tg_segnala_condivisione();

create function public.tg_segnala_annuncio() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.e_condiviso(new.id) then perform public.segnala_cambiamento(); end if;
  return null;
end $$;
create trigger segnala_annuncio after update on public.annunci
  for each row when (
    (old.tipo, old.titolo, old.testo, old.luogo, old.quando, old.autore_id, old.proposta_id)
    is distinct from (new.tipo, new.titolo, new.testo, new.luogo, new.quando, new.autore_id, new.proposta_id)
  )
  execute function public.tg_segnala_annuncio();

create function public.tg_segnala_adesione() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.e_condiviso(coalesce(new.annuncio_id, old.annuncio_id)) then perform public.segnala_cambiamento(); end if;
  return null;
end $$;
create trigger segnala_adesione after insert or delete on public.adesioni
  for each row execute function public.tg_segnala_adesione();

create function public.tg_segnala_autore() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Il confronto sta qui e non nel when, che userebbe i privilegi di chi cambia il proprio nome.
  if (public.nome_abbreviato(old.nome, old.cognome), old.personale)
      is distinct from (public.nome_abbreviato(new.nome, new.cognome), new.personale)
    and exists (select 1 from public.annunci a where a.autore_id = new.id and public.e_condiviso(a.id))
  then perform public.segnala_cambiamento(); end if;
  return null;
end $$;
create trigger segnala_autore after update of nome, cognome, personale on public.profili
  for each row execute function public.tg_segnala_autore();

-- Senza Referenti l'elenco è vuoto: cambia quando se ne va l'ultimo e quando arriva il primo.
create function public.tg_segnala_referente() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.referente <> coalesce(new.referente, false)
    and not exists (select 1 from public.profili where referente and id <> old.id)
    and exists (select 1 from public.condivisioni where stato = 'approvata')
  then perform public.segnala_cambiamento(); end if;
  return null;
end $$;
create trigger segnala_referente after update of referente or delete on public.profili
  for each row execute function public.tg_segnala_referente();

-- ─────────────────────────────────────────── Privilegi sulle funzioni

revoke execute on function
  public.annunci_condivisi(), public.sostituisci_copie(uuid, jsonb, timestamptz),
  public.nascondi_copia(uuid, uuid, boolean, boolean),
  public.cancella_copie_scadute(timestamptz), public.segnala_cambiamento(),
  public.prendi_cambiamenti(timestamptz), public.ricevi_segnale(uuid, timestamptz),
  public.prendi_segnali_ricevuti(timestamptz), public.riprendi_segnali(), public.e_condiviso(uuid),
  public.tg_segnala_condivisione(), public.tg_segnala_annuncio(), public.tg_segnala_adesione(),
  public.tg_segnala_autore(), public.tg_segnala_referente()
from public, anon, authenticated;
grant execute on function public.nascondi_copia(uuid, uuid, boolean, boolean) to authenticated;
grant execute on function
  public.annunci_condivisi(), public.sostituisci_copie(uuid, jsonb, timestamptz),
  public.prendi_cambiamenti(timestamptz), public.ricevi_segnale(uuid, timestamptz),
  public.prendi_segnali_ricevuti(timestamptz)
to service_role;

-- ─────────────────────────────────────────── Realtime

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.copie;
  end if;
end $$;
