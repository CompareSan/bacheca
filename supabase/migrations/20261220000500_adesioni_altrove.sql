-- Aderire a un Annuncio Condiviso di un'altra Scuola (ADR 0004). Questa Scuola ha due parti: ospita chi
-- aderisce da fuori ai propri Annunci, e ricorda a cosa hanno aderito altrove i propri Membri.
-- Le richieste tra le due Scuole stanno in supabase/functions/_shared/adesioni.ts.

-- ─────────────────────────────────────────── Tabelle: la Scuola che ospita

-- Chi ha aderito da un'altra Scuola. Non è un Utente di questa: non ha un profilo, quindi non è Membro e
-- nessuna policy gli dà accesso. Agisce per lui solo la sua Scuola.
create table public.persone_altre_scuole (
  id bigint generated always as identity primary key,
  -- Senza riferimento a scuole_federazione: se la Scuola esce dall'elenco, la storia degli Annunci chiusi
  -- resta, come "Utente di" seguito dal nome che aveva (scuola_nome).
  scuola_id uuid not null,
  scuola_nome text,
  -- Casuale, scelto dalla sua Scuola: vale solo insieme a lei. È diverso per ogni Proposta (comprese le
  -- sue Richieste) o Richiesta non collegata, così non dice cos'altro ha fatto la stessa persona.
  identificativo uuid,
  -- Le stesse regole di profili. Interi li vedono solo i Referenti (aderenti_da_fuori).
  nome text check (length(trim(nome)) between 1 and 60 and nome !~ '[()（）]'),
  cognome text check (length(trim(cognome)) between 1 and 60 and cognome !~ '[()（）]'),
  personale boolean not null,
  unique (scuola_id, identificativo),
  -- Senza nome, cognome e identificativo è "Utente di" seguito dalla Scuola (anonimizza_persone).
  constraint anonima_del_tutto check (num_nulls(identificativo, nome, cognome) in (0, 3))
);
-- Nessuna policy e nessun privilegio: la usano solo le funzioni qui sotto.
alter table public.persone_altre_scuole enable row level security;

-- Un'Adesione è di un Utente di questa Scuola o di una persona di un'altra. Di nessuno dei due = "Utente
-- rimosso". adesioni_insert chiede utente_id, quindi un client non può crearne una da fuori.
alter table public.adesioni
  add column persona_id bigint references public.persone_altre_scuole (id) on delete cascade,
  add constraint adesione_di_uno_solo check (num_nonnulls(utente_id, persona_id) <= 1),
  add unique (annuncio_id, persona_id);
create index adesioni_persona_idx on public.adesioni (persona_id);

-- Un Messaggio è di un Utente di questa Scuola o di una persona di un'altra. Di nessuno dei due = "Utente
-- rimosso". messaggi_insert chiede autore_id, quindi un client non può scriverne uno da fuori.
-- Finché ha Messaggi la persona resta (dimentica_persona): il nome sparisce solo con lei.
alter table public.messaggi
  add column persona_id bigint references public.persone_altre_scuole (id) on delete set null,
  -- Scelto dall'app di chi scrive da fuori: se la risposta si perde e si riprova, il Messaggio non si raddoppia.
  add column invio uuid,
  add constraint messaggio_di_uno_solo check (num_nonnulls(autore_id, persona_id) <= 1),
  add unique (persona_id, invio);

-- ─────────────────────────────────────────── Tabelle: la Scuola di chi aderisce

-- 'incerta': chiesta, ma l'altra Scuola non ha (ancora) confermato. Può essere arrivata lo stesso.
-- 'chiusa': c'è ancora, ma l'Annuncio non è più Aperto o Condiviso.
-- 'tolta': nell'altra Scuola non vale più. Resta solo perché chi aveva aderito lo sappia.
create type public.stato_adesione_altrove as enum ('incerta', 'confermata', 'chiusa', 'tolta');

create table public.adesioni_altrove (
  id bigint generated always as identity primary key,
  utente_id uuid not null references public.profili (id) on delete cascade,
  -- Senza riferimento a scuole_federazione: se una Scuola esce dall'elenco, chi ha aderito deve saperlo.
  scuola_id uuid not null,
  annuncio_id uuid not null,
  -- Dalla Copia: dice se la Conversazione dell'Adesione è privata (Richiesta) o di gruppo (Proposta).
  tipo public.tipo_annuncio not null,
  -- La Proposta a cui è collegato l'Annuncio, se è una Richiesta.
  proposta_id uuid,
  -- L'identificativo con cui l'altra Scuola conosce questo Utente. Una volta tolta non serve più.
  persona uuid,
  stato public.stato_adesione_altrove not null default 'incerta',
  aderito_il timestamptz not null,
  ultimo_tentativo_il timestamptz not null,
  tentativi int not null default 1,
  tolta_il timestamptz,
  -- Tolta da un Referente di questa Scuola, e non dall'altra: chi aveva aderito deve sapere chi è stato.
  tolta_da_referente boolean not null default false,
  -- Un Referente l'ha vista in "Da vedere". Il segno è uno per tutti i Referenti.
  vista boolean not null default false,
  -- L'ultima volta che l'altra Scuola ne ha detto qualcosa. Dopo 30 giorni senza notizie si dimentica.
  sentita_il timestamptz not null,
  unique (utente_id, scuola_id, annuncio_id),
  constraint tolta_senza_persona check ((stato = 'tolta') = (persona is null) and (stato = 'tolta') = (tolta_il is not null)),
  constraint tolta_da_referente_e_tolta check (not tolta_da_referente or stato = 'tolta')
);
create index adesioni_altrove_scuola_idx on public.adesioni_altrove (scuola_id);

-- Ciò che un'altra Scuola deve ancora togliere. Si ripete finché non conferma, e non dipende né da chi
-- aveva aderito né dall'elenco: vale anche se l'account non c'è più e se la Scuola manca per mesi. Per
-- questo non dice di chi era: ci sono solo gli identificativi che servono all'altra Scuola.
create table public.rimozioni_altrove (
  id bigint generated always as identity primary key,
  scuola_id uuid not null,
  -- null = tutto ciò che quella persona ha lì, perché non è più un Membro.
  annuncio_id uuid,
  persona uuid not null,
  -- Una richiesta di aderire può ancora arrivare fino a questo momento: dopo, la rimozione va ripetuta.
  ripeti_dopo timestamptz,
  -- Non l'ha tolta chi aveva aderito: questa Scuola non ne aveva notizie da 30 giorni e l'ha dimenticata.
  senza_notizie boolean not null default false,
  -- null = subito.
  prossimo_tentativo_il timestamptz
);
create index rimozioni_altrove_scuola_idx on public.rimozioni_altrove (scuola_id);
-- Nessuna policy e nessun privilegio: la usano solo le funzioni qui sotto.
alter table public.rimozioni_altrove enable row level security;

alter table public.adesioni_altrove enable row level security;

-- Ognuno le proprie; i Referenti anche quelle dei Membri, per vederle e poterle togliere.
create policy adesioni_altrove_select on public.adesioni_altrove for select to authenticated
  using (utente_id = auth.uid() or public.e_referente());
grant select (id, utente_id, scuola_id, annuncio_id, tipo, proposta_id, stato, aderito_il, tolta_da_referente, vista)
  on public.adesioni_altrove to authenticated;
-- Si scrive solo con le funzioni qui sotto.

-- ─────────────────────────────────────────── Chi ospita: RPC per il server
-- p_scuola è sempre la Scuola che ha firmato la richiesta.

-- Registra l'Adesione di una persona di un'altra Scuola. Ripeterla non cambia niente.
create function public.registra_adesione_da_fuori(
  p_scuola uuid, p_annuncio uuid, p_persona uuid, p_nome text, p_cognome text, p_personale boolean,
  p_adesso timestamptz
) returns text
language plpgsql security definer set search_path = '' as $$
declare v_persona bigint;
begin
  -- Aspetta un elenco che si sta salvando: se dentro c'è una sospensione, qui si deve già vedere.
  perform 1 from public.elenco_federazione for share;
  if public.scuola_collegata(p_scuola, p_adesso) is null then return 'chiuso'; end if;
  -- Un Annuncio Condiviso è Aperto e non Nascosto. Comunque smetta di esserlo, cambia questa riga:
  -- bloccata, non può succedere prima che l'Adesione sia registrata.
  perform 1 from public.condivisioni where annuncio_id = p_annuncio and stato = 'approvata' for share;
  if not found then return 'chiuso'; end if;
  if not public.ha_referenti() then return 'senza_referenti'; end if;

  insert into public.persone_altre_scuole as p (scuola_id, identificativo, nome, cognome, personale)
  values (p_scuola, p_persona, trim(p_nome), trim(p_cognome), p_personale)
  on conflict (scuola_id, identificativo) do update
    set nome = excluded.nome, cognome = excluded.cognome, personale = excluded.personale
  returning p.id into v_persona;
  insert into public.adesioni (annuncio_id, persona_id) values (p_annuncio, v_persona)
  on conflict (annuncio_id, persona_id) do nothing;
  return 'ok';
end $$;

-- Toglie una persona di un'altra Scuola da un Annuncio, o da tutti (p_annuncio null: non è più un
-- Membro di quella). Va bene anche se non c'è. Su un Annuncio chiuso la storia resta, con "Utente
-- rimosso" al posto del nome: come per un Membro che esce. Senza più Adesioni, il nome sparisce anche dai
-- Messaggi. p_senza_notizie: la sua Scuola l'ha solo dimenticata, e sugli Annunci chiusi il nome diventa
-- "Utente di" come sempre, 30 giorni dopo la chiusura (scadenze_adesioni).
create function public.togli_adesione_altrui(p_scuola uuid, p_annuncio uuid, p_persona uuid, p_senza_notizie boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_persona bigint := (
  select id from public.persone_altre_scuole where scuola_id = p_scuola and identificativo = p_persona
);
begin
  if v_persona is null then return; end if;
  delete from public.adesioni ad using public.annunci a
  where ad.persona_id = v_persona and (p_annuncio is null or ad.annuncio_id = p_annuncio)
    and a.id = ad.annuncio_id and a.stato = 'aperto';
  if p_senza_notizie then return; end if;
  -- La Conversazione privata dell'Adesione è solo sua: lì il nome se ne va anche se la persona resta.
  update public.messaggi m set persona_id = null
  from public.conversazioni k join public.adesioni ad on ad.id = k.adesione_id
  where k.id = m.conversazione_id and m.persona_id = v_persona
    and ad.persona_id = v_persona and (p_annuncio is null or ad.annuncio_id = p_annuncio);
  update public.adesioni set persona_id = null
  where persona_id = v_persona and (p_annuncio is null or annuncio_id = p_annuncio);
  delete from public.persone_altre_scuole p
  where p.id = v_persona and not exists (select 1 from public.adesioni where persona_id = p.id);
end $$;

-- Come stanno le Adesioni dei Membri di un'altra Scuola, nell'ordine in cui le chiede. Serve a lei per
-- avvisarli. Il titolo c'è solo se possono ancora vederlo.
create function public.stato_adesioni_altrui(p_scuola uuid, p_adesioni jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'stato', case when ad.id is null then 'tolta' when c.id is null then 'chiusa' else 'attiva' end,
    'titolo', case when not a.nascosto and (a.stato <> 'aperto' or c.id is not null) then a.titolo end
  ) order by r.n), '[]')
  from jsonb_array_elements(p_adesioni) with ordinality as r (x, n)
    left join public.persone_altre_scuole p
      on p.scuola_id = p_scuola and p.identificativo = (r.x ->> 'persona')::uuid
    left join public.adesioni ad on ad.persona_id = p.id and ad.annuncio_id = (r.x ->> 'annuncio')::uuid
    left join public.annunci a on a.id = ad.annuncio_id
    left join public.condivisioni c on c.annuncio_id = a.id and c.stato = 'approvata';
$$;

-- Chi ha aderito, per una persona di un'altra Scuola che ha aderito anche lei; null se non è così o se
-- l'Annuncio non è più Condiviso. I nomi escono già abbreviati: quelli interi non lasciano la Scuola.
create function public.aderenti_per(p_scuola uuid, p_annuncio uuid, p_persona uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_agg(jsonb_build_object(
    'nome', public.nome_abbreviato(coalesce(u.nome, p.nome), coalesce(u.cognome, p.cognome)),
    -- Senza nome: con la Scuola è "Utente di" seguito dalla Scuola, senza nemmeno quella "Utente rimosso".
    'scuola', case when u.id is not null then (select id from public.scuole_federazione where questa) else p.scuola_id end,
    'personale', coalesce(u.personale, p.personale, false),
    'tu', coalesce(p.scuola_id = p_scuola and p.identificativo = p_persona, false)
  ) order by ad.id)
  from public.adesioni ad
    left join public.profili u on u.id = ad.utente_id
    left join public.persone_altre_scuole p on p.id = ad.persona_id
  where ad.annuncio_id = p_annuncio
    and exists (
      select 1 from public.adesioni sua join public.persone_altre_scuole q on q.id = sua.persona_id
      where sua.annuncio_id = p_annuncio and q.scuola_id = p_scuola and q.identificativo = p_persona
    )
    and exists (
      select 1 from public.annunci a where a.id = p_annuncio and not a.nascosto and (
        a.stato <> 'aperto'
        or exists (select 1 from public.condivisioni c where c.annuncio_id = a.id and c.stato = 'approvata')
      )
    );
$$;

-- ─────────────────────────────────────────── Chi ospita: Membri e Referenti

-- Chi ha aderito da fuori agli Annunci che l'utente corrente vede, o ha scritto nelle Conversazioni che legge.
-- Il nome è intero solo per i Referenti.
create function public.aderenti_da_fuori()
returns table (id bigint, nome text, scuola text, personale boolean)
language sql stable security definer set search_path = '' as $$
  -- Il nome è null per chi è diventato "Utente di" seguito dalla Scuola.
  select p.id,
    case when public.e_referente() then p.nome || ' ' || p.cognome else public.nome_abbreviato(p.nome, p.cognome) end,
    coalesce(s.nome, p.scuola_nome), p.personale
  from public.persone_altre_scuole p left join public.scuole_federazione s on s.id = p.scuola_id
  where exists (
    select 1 from public.adesioni ad where ad.persona_id = p.id and public.puo_vedere_annuncio(ad.annuncio_id)
  ) or exists (
    select 1 from public.messaggi m
    where m.persona_id = p.id and (not m.nascosto or public.e_referente())
      and public.puo_leggere_conversazione(m.conversazione_id)
  );
$$;

-- Come per un Membro, un'Adesione si toglie finché l'Annuncio è Aperto.
create function public.togli_adesione_da_fuori(p_adesione bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.e_referente() then
    raise exception 'Solo un Referente può togliere chi ha aderito da un''altra Scuola';
  end if;
  delete from public.adesioni ad using public.annunci a
  where ad.id = p_adesione and ad.persona_id is not null and a.id = ad.annuncio_id and a.stato = 'aperto';
  if not found then raise exception 'Questa Adesione non c''è più, o l''Annuncio non è più Aperto'; end if;
end $$;

-- ─────────────────────────────────────────── Chi ospita: chiusure

-- Le Adesioni da fuori che si chiudono quando finisce la condivisione di un Annuncio ancora Aperto:
-- chi le aveva perde subito anche la Conversazione. Se è l'Annuncio a chiudersi restano, per i 30
-- giorni in cui la si può rileggere. Una Richiesta la cui Proposta si sta chiudendo sarà Ritirata
-- nella stessa istruzione: conta come chiusa.
create function public.adesioni_che_si_chiudono(p_annunci uuid[]) returns setof bigint
language sql stable security definer set search_path = '' as $$
  select ad.id from public.adesioni ad join public.annunci a on a.id = ad.annuncio_id
  where ad.annuncio_id = any (p_annunci) and ad.persona_id is not null and a.stato = 'aperto'
    and not exists (select 1 from public.annunci p where p.id = a.proposta_id and p.stato <> 'aperto');
$$;

create function public.tg_chiudi_adesioni_da_fuori() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.adesioni where id in (select public.adesioni_che_si_chiudono(array[new.annuncio_id]));
  return null;
end $$;
create trigger chiudi_adesioni_da_fuori after update of stato on public.condivisioni
  for each row when (old.stato = 'approvata' and new.stato = 'interrotta')
  execute function public.tg_chiudi_adesioni_da_fuori();

-- Ciò che resta di chi viene da fuori è "Utente di" seguito dalla sua Scuola: senza nome, cognome e
-- identificativo, la sua Scuola non può più trovarlo né chiedere di lui.
create function public.anonimizza_persone(p_persone bigint[]) returns void
language sql security definer set search_path = '' as $$
  update public.persone_altre_scuole set nome = null, cognome = null, identificativo = null
  where id = any (p_persone) and identificativo is not null;
$$;

-- Una sospensione chiude le Adesioni di chi viene da una Scuola (null = da tutte): via dagli Annunci
-- Aperti, e sugli altri subito "Utente di". I 30 giorni servono a rileggere la Conversazione, cosa che
-- dopo una sospensione la sua Scuola non può più chiedere.
create function public.chiudi_adesioni_da_fuori(p_scuola uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.adesioni ad using public.persone_altre_scuole p, public.annunci a
  where p.id = ad.persona_id and (p_scuola is null or p.scuola_id = p_scuola)
    and a.id = ad.annuncio_id and a.stato = 'aperto';
  perform public.anonimizza_persone(array(
    select id from public.persone_altre_scuole where p_scuola is null or scuola_id = p_scuola
  ));
end $$;

-- L'avviso prima di interrompere: quante se ne chiuderanno, con quelle delle Richieste collegate.
create function public.adesioni_da_chiudere(p_annuncio uuid) returns int
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.annunci
    where id = p_annuncio and public.e_membro() and (autore_id = auth.uid() or public.e_referente())
  ) then
    raise exception 'Solo l''Autore o un Referente può interrompere la condivisione';
  end if;
  return (select count(*) from public.adesioni_che_si_chiudono(array(
    select id from public.annunci where id = p_annuncio or proposta_id = p_annuncio
  )));
end $$;

-- Senza più Adesioni, di chi viene da fuori non resta niente. Se ha scritto Messaggi lì resta "Utente di"
-- seguito dalla Scuola: ha perso l'Adesione senza toglierla lui (togli_adesione_altrui).
create function public.tg_dimentica_persona() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Prima il blocco e poi il controllo: così si vede anche un'Adesione che sta arrivando insieme.
  perform 1 from public.persone_altre_scuole where id = old.persona_id for update;
  if exists (select 1 from public.adesioni where persona_id = old.persona_id) then return null; end if;
  delete from public.persone_altre_scuole p
  where p.id = old.persona_id and not exists (select 1 from public.messaggi where persona_id = p.id);
  perform public.anonimizza_persone(array[old.persona_id]);
  return null;
end $$;
create trigger dimentica_persona after delete on public.adesioni
  for each row when (old.persona_id is not null)
  execute function public.tg_dimentica_persona();
create trigger dimentica_persona_rimossa after update of persona_id on public.adesioni
  for each row when (old.persona_id is not null and new.persona_id is null)
  execute function public.tg_dimentica_persona();

-- ─────────────────────────────────────────── Chi aderisce: RPC per il server
--
-- Prima si scrive l'Adesione 'incerta' e poi si chiama l'altra Scuola: se la risposta si perde, qui
-- resta scritto cosa può essere arrivato, e con quale identificativo. Un nuovo tentativo usa lo stesso,
-- quindi non la raddoppia; senza, scuole_con_rimozioni la fa togliere.

-- null = p_utente non è un Membro. Altrimenti un esito già deciso ('ok' se ha già aderito), oppure id e
-- contenuto: ciò che si può mandare all'altra Scuola, e nient'altro.
create function public.prepara_adesione_altrove(
  p_utente uuid, p_scuola uuid, p_annuncio uuid, p_adesso timestamptz
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_profilo public.profili;
  v_copia public.copie;
  v_adesione public.adesioni_altrove;
  v_persona uuid;
begin
  -- Come in registra_adesione_da_fuori: dopo una sospensione la Copia non c'è più.
  perform 1 from public.elenco_federazione for share;
  -- Il blocco mette in fila due richieste dello stesso Utente: l'identificativo resta uno.
  select * into v_profilo from public.profili where id = p_utente for update;
  if not found then return null; end if;

  select * into v_adesione from public.adesioni_altrove
  where utente_id = p_utente and scuola_id = p_scuola and annuncio_id = p_annuncio for update;
  if v_adesione.stato = 'confermata' then return '{"esito": "ok"}'; end if;
  if v_adesione.stato = 'chiusa' then return '{"esito": "chiuso"}'; end if;
  -- Senza Referenti la bacheca è in sola lettura, anche verso le altre Scuole.
  if not public.ha_referenti() then return '{"esito": "sola_lettura"}'; end if;

  select * into v_copia from public.copie where scuola_id = p_scuola and id = p_annuncio;
  -- Nascosta qui: nemmeno i Referenti, che la vedono ancora, possono aderire.
  if not found or v_copia.nascosta then return '{"esito": "chiuso"}'; end if;

  -- Nella Conversazione di gruppo di una Proposta entra anche chi risponde a una sua Richiesta: con un
  -- identificativo solo, lì è una persona sola.
  v_persona := coalesce((
    select y.persona from public.adesioni_altrove y
    where y.utente_id = p_utente and y.scuola_id = p_scuola and y.persona is not null
      and coalesce(y.proposta_id, y.annuncio_id) = coalesce(v_copia.proposta_id, v_copia.id)
    limit 1
  ), gen_random_uuid());
  -- Con lo stesso identificativo, una rimozione in sospeso toglierebbe anche l'Adesione nuova.
  if exists (
    select 1 from public.rimozioni_altrove
    where scuola_id = p_scuola and annuncio_id = p_annuncio and persona = v_persona
  ) then return '{"esito": "in_rimozione"}'; end if;

  -- Un'Adesione nuova ha un id nuovo: una risposta vecchia su quella tolta non la riguarda.
  delete from public.adesioni_altrove where id = v_adesione.id and stato = 'tolta';
  insert into public.adesioni_altrove as x
    (utente_id, scuola_id, annuncio_id, tipo, proposta_id, persona, aderito_il, ultimo_tentativo_il, sentita_il)
  values (p_utente, p_scuola, p_annuncio, v_copia.tipo, v_copia.proposta_id, v_persona, p_adesso, p_adesso, p_adesso)
  on conflict (utente_id, scuola_id, annuncio_id) do update
    set ultimo_tentativo_il = p_adesso, tentativi = x.tentativi + 1, sentita_il = p_adesso
  returning * into v_adesione;

  return jsonb_build_object('id', v_adesione.id, 'contenuto', jsonb_build_object(
    'annuncio', p_annuncio, 'persona', v_adesione.persona,
    'nome', v_profilo.nome, 'cognome', v_profilo.cognome, 'personale', v_profilo.personale
  ));
end $$;

-- L'altra Scuola ha registrato l'Adesione. false = intanto qui si è deciso di toglierla.
create function public.conferma_adesione_altrove(p_adesione bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.adesioni_altrove set stato = 'confermata'
  where id = p_adesione and stato in ('incerta', 'confermata');
  return found;
end $$;

-- L'altra Scuola non ha registrato l'Adesione. Se c'è stato un altro tentativo non basta per
-- dimenticarla: quello può essere riuscito, e allora va tolta.
create function public.annulla_adesione_altrove(p_adesione bigint) returns void
language sql security definer set search_path = '' as $$
  delete from public.adesioni_altrove where id = p_adesione and stato = 'incerta' and tentativi = 1;
$$;

-- L'identificativo da usare con l'altra Scuola, anche quando l'Annuncio si è chiuso (la Conversazione si
-- rilegge). persona null = non ha aderito; null = non è un Membro. scrivere false = questa Scuola è in sola
-- lettura: ciò che dice l'altra non basta.
create function public.persona_altrove(p_utente uuid, p_scuola uuid, p_annuncio uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('persona', (
    select a.persona from public.adesioni_altrove a
    where a.utente_id = p.id and a.scuola_id = p_scuola and a.annuncio_id = p_annuncio
      and a.stato in ('confermata', 'chiusa')
  ), 'scrivere', public.ha_referenti())
  from public.profili p where p.id = p_utente;
$$;

-- ─────────────────────────────────────────── Chi aderisce: togliere

-- Fino a quando può arrivare una richiesta di aderire rimasta senza risposta; null = nessuna. Una
-- richiesta vale 5 minuti: il doppio lascia margine agli orologi.
create function public.aderire_arriva_fino_a(
  p_stato public.stato_adesione_altrove, p_tentativi int, p_ultimo_tentativo_il timestamptz
) returns timestamptz
language sql immutable set search_path = '' as $$
  select case when p_stato = 'incerta' or p_tentativi > 1 then p_ultimo_tentativo_il + interval '10 minutes' end;
$$;

-- Toglie delle Adesioni da qui subito, e dall'altra Scuola appena risponde. p_senza_notizie: non le toglie
-- chi aveva aderito, ma questa Scuola, che non ne ha notizie da 30 giorni.
create function public.togli_adesioni_altrove(p_adesioni bigint[], p_senza_notizie boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  with tolte as (delete from public.adesioni_altrove where id = any (p_adesioni) returning *)
  insert into public.rimozioni_altrove (scuola_id, annuncio_id, persona, ripeti_dopo, senza_notizie)
  select scuola_id, annuncio_id, persona, public.aderire_arriva_fino_a(stato, tentativi, ultimo_tentativo_il),
    p_senza_notizie
  from tolte where persona is not null;
  if found then perform public.prova_lavoro('adesioni'); end if;
end $$;

-- La propria. Se l'ha già tolta l'altra Scuola, chiude l'avviso.
create function public.togli_adesione_altrove(p_adesione bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.adesioni_altrove where id = p_adesione and utente_id = auth.uid()) then
    raise exception 'Questa Adesione non c''è più';
  end if;
  perform public.togli_adesioni_altrove(array[p_adesione], false);
end $$;

-- Chi esce dalla Scuola, in qualunque modo, sparisce anche dalle altre. È "before delete", come
-- uscita_membro: dopo non si saprebbe più con quali identificativi lo conoscono.
create function public.tg_uscita_membro_altrove() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.rimozioni_altrove (scuola_id, persona, ripeti_dopo)
  select scuola_id, persona, max(public.aderire_arriva_fino_a(stato, tentativi, ultimo_tentativo_il))
  from public.adesioni_altrove where utente_id = old.id and persona is not null
  group by scuola_id, persona;
  if found then perform public.prova_lavoro('adesioni'); end if;
  return old;
end $$;
create trigger uscita_membro_altrove before delete on public.profili
  for each row execute function public.tg_uscita_membro_altrove();

-- Toglie delle Adesioni dei propri Membri lasciando loro un avviso, e dall'altra Scuola appena risponde.
-- p_da_referente: le toglie un Referente di questa Scuola.
create function public.togli_con_avviso(p_adesioni bigint[], p_da_referente boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  with chiuse as (
    select * from public.adesioni_altrove where id = any (p_adesioni) and persona is not null for update
  ), avvisi as (
    update public.adesioni_altrove a
    set stato = 'tolta', persona = null, tolta_il = now(), tolta_da_referente = p_da_referente
    from chiuse c where a.id = c.id
  )
  insert into public.rimozioni_altrove (scuola_id, annuncio_id, persona, ripeti_dopo)
  select scuola_id, annuncio_id, persona, public.aderire_arriva_fino_a(stato, tentativi, ultimo_tentativo_il)
  from chiuse;
  if found then perform public.prova_lavoro('adesioni'); end if;
end $$;

-- Chiude tutte le Adesioni dei propri Membri in una Scuola (null = in tutte).
create function public.chiudi_adesioni_altrove(p_scuola uuid) returns void
language sql security definer set search_path = '' as $$
  select public.togli_con_avviso(array(
    select id from public.adesioni_altrove where p_scuola is null or scuola_id = p_scuola
  ), false);
$$;

-- Un Referente toglie l'Adesione di un Membro, anche la propria.
create function public.togli_adesione_membro(p_adesione bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.e_referente() then raise exception 'Solo un Referente può togliere l''Adesione di un Membro'; end if;
  if not exists (select 1 from public.adesioni_altrove where id = p_adesione and persona is not null) then
    raise exception 'Questa Adesione non c''è più';
  end if;
  perform public.togli_con_avviso(array[p_adesione], true);
end $$;

-- Le Adesioni dei Membri a una Copia, quando un Referente la Nasconde e sceglie di toglierle (nascondi_copia).
create function public.togli_adesioni_alla_copia(p_scuola uuid, p_copia uuid) returns void
language sql security definer set search_path = '' as $$
  select public.togli_con_avviso(array(
    select id from public.adesioni_altrove where scuola_id = p_scuola and annuncio_id = p_copia
  ), true);
$$;

-- "Da vedere": basta che la veda un Referente.
create function public.segna_adesione_vista(p_adesione bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.e_referente() then raise exception 'Solo un Referente può segnare un''Adesione come vista'; end if;
  update public.adesioni_altrove set vista = true where id = p_adesione;
  if not found then raise exception 'Questa Adesione non c''è più'; end if;
end $$;

-- Una Scuola esce dall'elenco: si chiude tutto con lei, in entrambe le direzioni. Di chi veniva da lì
-- resta la storia degli Annunci chiusi, come "Utente di" seguito dal nome che la Scuola aveva.
create function public.tg_scuola_fuori_elenco() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.chiudi_adesioni_altrove(old.id);
  perform public.chiudi_adesioni_da_fuori(old.id);
  perform public.annulla_segnalazioni(old.id);
  update public.persone_altre_scuole set scuola_nome = old.nome where scuola_id = old.id;
  return null;
end $$;
create trigger scuola_fuori_elenco after delete on public.scuole_federazione
  for each row execute function public.tg_scuola_fuori_elenco();

-- Le Scuole collegate a cui c'è qualcosa da far togliere adesso, comprese le Adesioni rimaste incerte
-- senza che nessuno riprovasse: chi ha aderito le ha lette come non riuscite.
create function public.scuole_con_rimozioni(p_adesso timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.togli_adesioni_altrove(array(
    select id from public.adesioni_altrove
    where stato = 'incerta' and ultimo_tentativo_il < p_adesso - interval '10 minutes'
    for update
  ), false);
  return (
    select coalesce(jsonb_agg(distinct scuola_id), '[]') from public.rimozioni_altrove
    where (prossimo_tentativo_il is null or prossimo_tentativo_il <= p_adesso)
      and public.scuola_collegata(scuola_id, p_adesso) is not null
  );
end $$;

-- La prossima cosa da far togliere a una Scuola, o null. Da qui in poi si considera tentata.
-- Tra due tentativi passano almeno 9 minuti (il lavoro parte ogni 10) e una richiesta ne vale 5: quando
-- uno è confermato, quelli prima non possono più arrivare e cancellare un'Adesione nuova. Vengono prima
-- le nuove e poi quelle tentate da più tempo, così una che non riesce non ferma le altre.
create function public.prendi_rimozione(p_scuola uuid, p_adesso timestamptz) returns jsonb
language sql security definer set search_path = '' as $$
  update public.rimozioni_altrove set prossimo_tentativo_il = p_adesso + interval '9 minutes'
  where id = (
    select id from public.rimozioni_altrove
    where scuola_id = p_scuola and (prossimo_tentativo_il is null or prossimo_tentativo_il <= p_adesso)
    order by prossimo_tentativo_il nulls first, id
    limit 1 for update skip locked
  )
  returning jsonb_build_object('id', id, 'contenuto',
    jsonb_build_object('annuncio', annuncio_id, 'persona', persona, 'senza_notizie', senza_notizie));
$$;

-- L'altra Scuola ha confermato una richiesta partita a p_partita.
create function public.rimozione_confermata(p_rimozione bigint, p_partita timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.rimozioni_altrove where id = p_rimozione and (ripeti_dopo is null or ripeti_dopo <= p_partita);
  update public.rimozioni_altrove set prossimo_tentativo_il = ripeti_dopo where id = p_rimozione;
end $$;

-- ─────────────────────────────────────────── Chi aderisce: cosa ha fatto l'altra Scuola

-- Le Adesioni di cui chiedere notizie, Scuola per Scuola: di un Utente, o di tutti (null).
-- Risponde null se p_utente non è un Membro.
create function public.adesioni_da_confrontare(p_utente uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when p_utente is null or exists (select 1 from public.profili where id = p_utente) then (
    select coalesce(jsonb_agg(jsonb_build_object('scuola', s.scuola_id, 'adesioni', s.adesioni)), '[]')
    from (
      select scuola_id, jsonb_agg(
        jsonb_build_object('id', id, 'annuncio', annuncio_id, 'persona', persona) order by id) as adesioni
      from public.adesioni_altrove
      where stato in ('confermata', 'chiusa') and (p_utente is null or utente_id = p_utente)
      group by scuola_id
    ) s
  ) end;
$$;

-- p_stati: [{id, stato}], con gli stati di stato_adesioni_altrui. Una chiusa che risulta tolta è diventata
-- "Utente di" seguito dalla Scuola, 30 giorni dopo la chiusura: chi aveva aderito lo sapeva già, quindi
-- si dimentica senza avvisi. sentita_il si aggiorna al più una volta al giorno.
create function public.salva_stato_adesioni(p_stati jsonb, p_adesso timestamptz) returns void
language sql security definer set search_path = '' as $$
  with r as (
    select (x ->> 'id')::bigint as id,
      (case x ->> 'stato' when 'attiva' then 'confermata' else x ->> 'stato' end)::public.stato_adesione_altrove as stato
    from jsonb_array_elements(p_stati) x
  ), dimenticate as (
    delete from public.adesioni_altrove a using r
    where a.id = r.id and a.stato = 'chiusa' and r.stato = 'tolta'
  )
  update public.adesioni_altrove a
  set stato = r.stato,
      persona = case when r.stato <> 'tolta' then a.persona end,
      tolta_il = case when r.stato = 'tolta' then p_adesso end,
      sentita_il = p_adesso
  from r
  where a.id = r.id and a.stato in ('confermata', 'chiusa') and not (a.stato = 'chiusa' and r.stato = 'tolta')
    and (a.stato <> r.stato or a.sentita_il < p_adesso - interval '1 day');
$$;

-- ─────────────────────────────────────────── Scadenze a 30 giorni

-- Gli Annunci di questa Scuola che riguardano ciascuna persona di un'altra: finché uno è Aperto, o non
-- sono passati 30 giorni dalla chiusura dell'ultimo, il suo nome resta.
create function public.annunci_delle_persone() returns table (persona_id bigint, annuncio_id uuid)
language sql stable security definer set search_path = '' as $$
  select persona_id, annuncio_id from public.adesioni where persona_id is not null
  union
  -- Anche dove ha solo scritto, ad esempio prima di togliere l'Adesione: il nome resta finché lì si legge.
  select persona_id, public.annuncio_della_conversazione(conversazione_id) from public.messaggi
  where persona_id is not null;
$$;

-- Tutte le scadenze a 30 giorni delle Adesioni tra Scuole, una volta al giorno. Ripeterla non cambia niente.
-- Un orologio solo: p_adesso è il now() del lavoro, lo stesso con cui le RPC degli Utenti scrivono le loro ore
-- (tolta_il in togli_con_avviso); il server passa la sua ora solo dove è lui ad agire.
create function public.scadenze_adesioni(p_adesso timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- Chi ospita: "Utente di" seguito dalla Scuola.
  perform public.anonimizza_persone(array(
    select x.persona_id from public.annunci_delle_persone() x join public.annunci a on a.id = x.annuncio_id
    group by x.persona_id
    having bool_and(a.stato <> 'aperto') and max(a.chiuso_il) < p_adesso - interval '30 days'
  ));
  -- Chi aderisce: l'avviso di un'Adesione tolta, se chi aveva aderito non lo chiude prima.
  delete from public.adesioni_altrove where stato = 'tolta' and tolta_il < p_adesso - interval '30 days';
  -- Chi aderisce: da 30 giorni l'altra Scuola non risponde. Qui non resta niente, e quando torna le si
  -- chiede di togliere tutto.
  perform public.togli_adesioni_altrove(array(
    select id from public.adesioni_altrove
    where stato in ('confermata', 'chiusa') and sentita_il < p_adesso - interval '30 days'
    for update
  ), true);
end $$;

-- ─────────────────────────────────────────── Privilegi sulle funzioni

revoke execute on function
  public.registra_adesione_da_fuori(uuid, uuid, uuid, text, text, boolean, timestamptz),
  public.togli_adesione_altrui(uuid, uuid, uuid, boolean), public.aderenti_per(uuid, uuid, uuid),
  public.aderenti_da_fuori(), public.togli_adesione_da_fuori(bigint), public.tg_dimentica_persona(),
  public.adesioni_che_si_chiudono(uuid[]), public.anonimizza_persone(bigint[]), public.chiudi_adesioni_da_fuori(uuid), public.tg_chiudi_adesioni_da_fuori(), public.adesioni_da_chiudere(uuid),
  public.prepara_adesione_altrove(uuid, uuid, uuid, timestamptz),
  public.conferma_adesione_altrove(bigint), public.annulla_adesione_altrove(bigint),
  public.persona_altrove(uuid, uuid, uuid), public.stato_adesioni_altrui(uuid, jsonb),
  public.aderire_arriva_fino_a(public.stato_adesione_altrove, int, timestamptz),
  public.togli_adesioni_altrove(bigint[], boolean), public.togli_adesione_altrove(bigint),
  public.tg_uscita_membro_altrove(), public.togli_con_avviso(bigint[], boolean),
  public.chiudi_adesioni_altrove(uuid), public.togli_adesione_membro(bigint),
  public.togli_adesioni_alla_copia(uuid, uuid), public.segna_adesione_vista(bigint), public.tg_scuola_fuori_elenco(),
  public.scuole_con_rimozioni(timestamptz), public.prendi_rimozione(uuid, timestamptz),
  public.rimozione_confermata(bigint, timestamptz),
  public.adesioni_da_confrontare(uuid), public.salva_stato_adesioni(jsonb, timestamptz),
  public.annunci_delle_persone(), public.scadenze_adesioni(timestamptz)
from public, anon, authenticated;
grant execute on function
  public.aderenti_da_fuori(), public.togli_adesione_da_fuori(bigint), public.togli_adesione_altrove(bigint),
  public.togli_adesione_membro(bigint), public.segna_adesione_vista(bigint),
  public.adesioni_da_chiudere(uuid)
to authenticated;
grant execute on function
  public.registra_adesione_da_fuori(uuid, uuid, uuid, text, text, boolean, timestamptz),
  public.togli_adesione_altrui(uuid, uuid, uuid, boolean), public.aderenti_per(uuid, uuid, uuid),
  public.prepara_adesione_altrove(uuid, uuid, uuid, timestamptz),
  public.conferma_adesione_altrove(bigint), public.annulla_adesione_altrove(bigint),
  public.persona_altrove(uuid, uuid, uuid), public.stato_adesioni_altrui(uuid, jsonb),
  public.scuole_con_rimozioni(timestamptz), public.prendi_rimozione(uuid, timestamptz),
  public.rimozione_confermata(bigint, timestamptz),
  public.adesioni_da_confrontare(uuid), public.salva_stato_adesioni(jsonb, timestamptz)
to service_role;

-- I Referenti vedono subito in "Da vedere" una nuova Adesione di un Membro; chi ha aderito, che è stata tolta.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.adesioni_altrove;
  end if;
end $$;
