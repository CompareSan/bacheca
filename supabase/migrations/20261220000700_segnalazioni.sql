-- Le Segnalazioni tra Scuole (ADR 0004): un Utente chiede ai Referenti di controllare una Copia, un
-- Annuncio Condiviso o un Messaggio scambiato con un'altra Scuola. La Scuola di chi segnala ne conserva una
-- e ne manda una all'altra, senza il nome di chi segnala. Ognuna la segna come gestita per conto suo, e la
-- cancella 30 giorni dopo.
-- Le richieste tra le due Scuole stanno in supabase/functions/_shared/segnalazioni.ts.
--
-- Chi controlla che si segnali solo ciò che si vede: la Scuola di chi segnala per le Copie e per i propri
-- Annunci e Messaggi; quella che ospita il Messaggio quando chi segnala lo legge da fuori, perché l'altra non
-- l'ha mai avuto. In quel caso la Scuola di chi segnala conserva il Messaggio come glielo manda chi lo
-- ospita, e non come lo descrive l'app: i suoi Referenti devono vedere il contenuto vero.

-- 'annuncio': un Annuncio Condiviso di questa Scuola. Riguarda solo lei: non si manda a nessuno.
-- 'copia': la Copia di un Annuncio di un'altra Scuola.
-- 'messaggio': un Messaggio che sta in questa Scuola, scritto da una persona di un'altra.
-- 'messaggio_altrove': un Messaggio di una Conversazione di un'altra Scuola, letto da fuori.
create type public.oggetto_segnalazione as enum ('annuncio', 'copia', 'messaggio', 'messaggio_altrove');

-- 'da_mandare' finché l'altra Scuola non risponde; 'mandata'; 'rifiutata' = l'altra dice che non c'è
-- niente da segnalare (ad esempio un Messaggio che chi segnala non poteva leggere); 'annullata' = l'altra è
-- stata Sospesa o è uscita dall'elenco prima di riceverla.
create type public.invio_segnalazione as enum ('da_mandare', 'mandata', 'rifiutata', 'annullata');

create table public.segnalazioni (
  id bigint generated always as identity primary key,
  -- Il nome comune nelle due Scuole, scelto da quella di chi segnala: la stessa ricevuta due volte è una.
  invio uuid not null default gen_random_uuid(),
  -- null = l'ha fatta un Membro di questa Scuola; altrimenti la Scuola che l'ha mandata.
  ricevuta_da uuid,
  -- Solo per quelle fatte qui. Lo vedono solo i Referenti, e non esce mai.
  segnalante uuid references public.profili (id) on delete set null,
  -- Per quelle ricevute: 'annuncio' (di qui), 'messaggio' (sta qui) o 'messaggio_altrove' (sta in quella che
  -- l'ha mandata, e l'ha scritto un Membro di questa).
  oggetto public.oggetto_segnalazione not null,
  -- L'Annuncio, la Copia o l'Annuncio della Conversazione, con gli id della Scuola che lo ospita.
  annuncio_id uuid not null,
  messaggio_id bigint,
  -- Per 'messaggio_altrove': la Conversazione di gruppo della Proposta collegata (come in conversazione_altrove).
  gruppo boolean not null default false,
  motivo text not null check (char_length(btrim(motivo)) between 1 and 500),
  -- Il contenuto com'era. Di un 'messaggio_altrove' arriva solo quando l'altra Scuola risponde.
  titolo text check (char_length(titolo) <= 80),
  testo text check (char_length(testo) <= 2000),
  -- L'autore: un Membro di questa Scuola (autore_id), oppure nome e iniziale con la sua Scuola. Senza
  -- nessuno dei due: nome null e Scuola = "Utente di", anche la Scuola null = "Utente rimosso".
  -- Il nome si conserva solo se qui si saprà quando non c'è più: di un Messaggio che sta qui (segue la
  -- persona, tg_autore_*) o di un proprio Membro (autore_id). Di un Messaggio letto altrove scritto da
  -- altri resta solo la Scuola.
  autore_id uuid references public.profili (id) on delete set null,
  autore text check (char_length(autore) <= 70),
  autore_scuola uuid,
  personale boolean,
  scritto_il timestamptz,
  -- A chi va mandata (null = a nessuno) e com'è andata.
  altra_scuola uuid,
  invio_stato public.invio_segnalazione,
  prossimo_tentativo_il timestamptz,
  creata_il timestamptz not null default now(),
  gestita_il timestamptz,
  constraint segnalante_solo_qui check (ricevuta_da is null or segnalante is null),
  constraint da_mandare_a_qualcuno check ((altra_scuola is null) = (invio_stato is null)),
  unique nulls not distinct (ricevuta_da, invio)
);
create index segnalazioni_segnalante_idx on public.segnalazioni (segnalante);
create index segnalazioni_autore_idx on public.segnalazioni (autore_id);

alter table public.segnalazioni enable row level security;

-- Solo i Referenti. Le altre Scuole non sono in questa tabella se non come id.
create policy segnalazioni_select on public.segnalazioni for select to authenticated
  using ((select public.e_referente()));
grant select on public.segnalazioni to authenticated;
-- Si scrive solo con le funzioni qui sotto.

-- Il nome di chi ha scritto da fuori un Messaggio di questa Scuola segue la persona: "Utente rimosso" quando
-- il Messaggio la perde (o sparisce con la Conversazione privata), "Utente di" seguito dalla Scuola quando lo
-- diventa lei.
create function public.tg_autore_rimosso() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.segnalazioni set autore = null, autore_scuola = null
  where oggetto = 'messaggio' and messaggio_id = old.id and autore_id is null;
  return null;
end $$;
create trigger autore_rimosso after update of persona_id on public.messaggi
  for each row when (old.persona_id is not null and new.persona_id is null)
  execute function public.tg_autore_rimosso();
create trigger autore_cancellato after delete on public.messaggi
  for each row when (old.persona_id is not null)
  execute function public.tg_autore_rimosso();

create function public.tg_autore_anonimo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.segnalazioni s set autore = null
  from public.messaggi m
  where s.oggetto = 'messaggio' and s.messaggio_id = m.id and m.persona_id = old.id;
  return null;
end $$;
create trigger autore_anonimo after update of nome on public.persone_altre_scuole
  for each row when (old.nome is not null and new.nome is null)
  execute function public.tg_autore_anonimo();

-- Il Membro di questa Scuola che un'altra conosce con quell'identificativo, se c'è ancora.
create function public.membro_di_persona(p_scuola uuid, p_persona text) returns uuid
language sql stable security definer set search_path = '' as $$
  select utente_id from public.adesioni_altrove where scuola_id = p_scuola and persona = p_persona::uuid limit 1;
$$;

-- ─────────────────────────────────────────── RPC: segnalare

create function public.motivo_segnalazione(p_motivo text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if p_motivo is null or char_length(btrim(p_motivo)) not between 1 and 500 then
    raise exception 'Il motivo deve avere da 1 a 500 caratteri';
  end if;
  return btrim(p_motivo);
end $$;

-- Un Annuncio Condiviso di questa Scuola. Riguarda solo lei: lo vedono i suoi Referenti.
create function public.segnala_annuncio(p_annuncio uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.segnalazioni (segnalante, oggetto, annuncio_id, motivo, titolo, testo, autore_id)
  select auth.uid(), 'annuncio', a.id, public.motivo_segnalazione(p_motivo), a.titolo, a.testo, a.autore_id
  from public.annunci a
  where a.id = p_annuncio and public.e_membro() and public.e_condiviso(a.id);
  if not found then raise exception 'Questo Annuncio non è Condiviso'; end if;
end $$;

-- La Copia di un'altra Scuola, come la vede chi segnala (la stessa regola della policy di copie).
create function public.segnala_copia(p_scuola uuid, p_copia uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.segnalazioni (
    segnalante, oggetto, annuncio_id, motivo, titolo, testo, autore, autore_scuola, personale, altra_scuola, invio_stato
  )
  select auth.uid(), 'copia', c.id, public.motivo_segnalazione(p_motivo), c.titolo, c.testo, c.autore, c.scuola_id,
    c.personale, c.scuola_id, 'da_mandare'
  from public.copie c
  where c.scuola_id = p_scuola and c.id = p_copia
    and public.stato_scambi() = 'attivi'
    and exists (select 1 from public.scuole_federazione s where s.id = c.scuola_id and s.stato = 'ammessa')
    and (not c.nascosta or public.e_referente());
  if not found then raise exception 'Questa Copia non c''è più'; end if;
  perform public.prova_lavoro('segnalazioni');
end $$;

-- Un Messaggio di questa Scuola scritto da una persona di un'altra, che chi segnala può leggere (la stessa
-- regola della policy di messaggi). Va anche alla Scuola di chi l'ha scritto.
create function public.segnala_messaggio(p_messaggio bigint, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.segnalazioni (
    segnalante, oggetto, annuncio_id, messaggio_id, motivo, testo, autore, autore_scuola, personale, scritto_il,
    altra_scuola, invio_stato
  )
  select auth.uid(), 'messaggio', public.annuncio_della_conversazione(m.conversazione_id), m.id,
    public.motivo_segnalazione(p_motivo), m.testo, public.nome_abbreviato(p.nome, p.cognome), p.scuola_id,
    p.personale, m.created_at, p.scuola_id, 'da_mandare'
  from public.messaggi m join public.persone_altre_scuole p on p.id = m.persona_id
  where m.id = p_messaggio and public.puo_leggere_conversazione(m.conversazione_id)
    and (not m.nascosto or public.e_referente());
  if not found then raise exception 'Questo Messaggio non si può segnalare'; end if;
  perform public.prova_lavoro('segnalazioni');
end $$;

-- Un Messaggio di una Conversazione di un'altra Scuola. Qui si sa solo che chi segnala vi ha aderito: se
-- poteva leggere quel Messaggio lo controlla l'altra Scuola, che manda il Messaggio quando risponde.
create function public.segnala_messaggio_altrove(
  p_scuola uuid, p_annuncio uuid, p_gruppo boolean, p_messaggio bigint, p_motivo text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.segnalazioni (
    segnalante, oggetto, annuncio_id, messaggio_id, gruppo, motivo, altra_scuola, invio_stato
  )
  select auth.uid(), 'messaggio_altrove', p_annuncio, p_messaggio, coalesce(p_gruppo, false),
    public.motivo_segnalazione(p_motivo), p_scuola, 'da_mandare'
  from public.adesioni_altrove a
  where a.utente_id = auth.uid() and a.scuola_id = p_scuola and a.annuncio_id = p_annuncio
    and a.stato in ('confermata', 'chiusa') and p_messaggio is not null;
  if not found then raise exception 'Questo Messaggio non si può segnalare'; end if;
  perform public.prova_lavoro('segnalazioni');
end $$;

-- Un Referente che legge la Conversazione privata di un Membro in un'altra Scuola (conversazione_privata_membro)
-- ne segnala un Messaggio come farebbe il Membro: all'altra Scuola arriva lo stesso indirizzo.
create function public.segnala_messaggio_membro(p_adesione bigint, p_messaggio bigint, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.e_referente() then raise exception 'Solo un Referente può segnalare dalla Conversazione di un Membro'; end if;
  insert into public.segnalazioni (segnalante, oggetto, annuncio_id, messaggio_id, motivo, altra_scuola, invio_stato)
  select auth.uid(), 'messaggio_altrove', a.annuncio_id, p_messaggio, public.motivo_segnalazione(p_motivo),
    a.scuola_id, 'da_mandare'
  from public.adesioni_altrove a
  where a.id = p_adesione and a.tipo <> 'proposta' and a.stato in ('confermata', 'chiusa') and p_messaggio is not null;
  if not found then raise exception 'Questo Messaggio non si può segnalare'; end if;
  perform public.prova_lavoro('segnalazioni');
end $$;

-- Ogni Scuola gestisce la propria, una volta per tutti i suoi Referenti.
create function public.segna_segnalazione_gestita(p_segnalazione bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.e_referente() then raise exception 'Solo un Referente può gestire una Segnalazione'; end if;
  update public.segnalazioni set gestita_il = coalesce(gestita_il, now()) where id = p_segnalazione;
  if not found then raise exception 'Questa Segnalazione non c''è più'; end if;
end $$;

-- ─────────────────────────────────────────── Mandare: RPC per il server
-- Come le rimozioni di 20261220000500_adesioni_altrove.sql: si ripete finché l'altra Scuola non risponde.
-- Chi riceve riconosce lo stesso invio, quindi ripetere non raddoppia niente.

create function public.scuole_con_segnalazioni(p_adesso timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(distinct altra_scuola), '[]') from public.segnalazioni
  where invio_stato = 'da_mandare' and (prossimo_tentativo_il is null or prossimo_tentativo_il <= p_adesso)
    and public.scuola_collegata(altra_scuola, p_adesso) is not null;
$$;

-- La prossima da mandare a una Scuola, o null. Da qui in poi si considera tentata. Il nome di chi segnala
-- non c'è.
create function public.prendi_segnalazione(p_scuola uuid, p_adesso timestamptz) returns jsonb
language sql security definer set search_path = '' as $$
  update public.segnalazioni s set prossimo_tentativo_il = p_adesso + interval '9 minutes'
  where id = (
    select id from public.segnalazioni
    where altra_scuola = p_scuola and invio_stato = 'da_mandare'
      and (prossimo_tentativo_il is null or prossimo_tentativo_il <= p_adesso)
    order by prossimo_tentativo_il nulls first, id
    limit 1 for update skip locked
  )
  returning jsonb_build_object('id', s.id, 'contenuto', case s.oggetto
    when 'copia' then jsonb_build_object('invio', s.invio, 'oggetto', 'annuncio', 'annuncio', s.annuncio_id, 'motivo', s.motivo)
    when 'messaggio_altrove' then jsonb_build_object('invio', s.invio, 'oggetto', 'messaggio', 'annuncio', s.annuncio_id,
      'gruppo', s.gruppo, 'messaggio', s.messaggio_id, 'motivo', s.motivo)
    when 'messaggio' then jsonb_build_object('invio', s.invio, 'oggetto', 'messaggio_tuo', 'annuncio', s.annuncio_id,
      'motivo', s.motivo, 'messaggio', jsonb_build_object(
        'nome', s.autore, 'personale', s.personale, 'testo', s.testo, 'created_at', s.scritto_il,
        -- Così la sua Scuola sa quale dei suoi Membri è.
        'persona', (select p.identificativo from public.messaggi m join public.persone_altre_scuole p on p.id = m.persona_id
                    where m.id = s.messaggio_id)))
  end);
$$;

-- L'altra Scuola ha risposto: p_esito 'ok' o 'rifiutata'. Di un 'messaggio_altrove' accolto arriva il
-- Messaggio, già controllato dal server: del suo autore resta il Membro, se è di questa Scuola, o la Scuola.
create function public.segnalazione_mandata(p_segnalazione bigint, p_esito text, p_messaggio jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_membro uuid;
begin
  if p_messaggio is not null then
    v_membro := public.membro_di_persona(
      (select altra_scuola from public.segnalazioni where id = p_segnalazione), p_messaggio ->> 'persona');
  end if;
  update public.segnalazioni set
    invio_stato = case when p_esito = 'ok' then 'mandata' else 'rifiutata' end::public.invio_segnalazione,
    prossimo_tentativo_il = null,
    testo = coalesce(p_messaggio ->> 'testo', testo),
    autore_id = coalesce(v_membro, autore_id),
    autore_scuola = case when p_messaggio is null then autore_scuola when v_membro is null then (p_messaggio ->> 'scuola')::uuid end,
    personale = coalesce((p_messaggio ->> 'personale')::boolean, personale),
    scritto_il = coalesce((p_messaggio ->> 'created_at')::timestamptz, scritto_il)
  where id = p_segnalazione and invio_stato = 'da_mandare';
end $$;

-- Una Scuola Sospesa o uscita dall'elenco (null = tutte) non riceve più quelle in sospeso, nemmeno se torna:
-- come le Adesioni, non tornano con la riammissione.
create function public.annulla_segnalazioni(p_scuola uuid) returns void
language sql security definer set search_path = '' as $$
  update public.segnalazioni set invio_stato = 'annullata', prossimo_tentativo_il = null
  where invio_stato = 'da_mandare' and (p_scuola is null or altra_scuola = p_scuola);
$$;

-- ─────────────────────────────────────────── Ricevere: RPC per il server
-- p_scuola è sempre la Scuola che ha firmato. Del contenuto si fida solo di ciò che ospita lei stessa.

-- Una Segnalazione su un proprio Annuncio: basta che sia stato Condiviso, anche se intanto non lo è più.
-- Il contenuto è quello di qui. Esito 'ok' o 'rifiutata'.
create function public.ricevi_segnalazione_annuncio(
  p_scuola uuid, p_invio uuid, p_annuncio uuid, p_motivo text, p_adesso timestamptz
) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.segnalazioni where ricevuta_da = p_scuola and invio = p_invio) then return 'ok'; end if;
  insert into public.segnalazioni (ricevuta_da, invio, oggetto, annuncio_id, motivo, titolo, testo, autore_id, creata_il)
  select p_scuola, p_invio, 'annuncio', a.id, btrim(p_motivo), a.titolo, a.testo, a.autore_id, p_adesso
  from public.annunci a
  where a.id = p_annuncio and exists (
    select 1 from public.condivisioni c where c.annuncio_id = a.id and c.stato in ('approvata', 'interrotta')
  )
  on conflict (ricevuta_da, invio) do nothing;
  return case when found then 'ok' else 'rifiutata' end;
end $$;

-- Il Messaggio come lo legge chi viene da fuori (messaggi_conversazione), o null. Se l'ha scritto una persona
-- di p_scuola, anche il suo identificativo: quella Scuola sa così quale dei suoi Membri è.
create function public.messaggio_segnalato(p_messaggio bigint, p_scuola uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'nome', public.nome_abbreviato(coalesce(u.nome, p.nome), coalesce(u.cognome, p.cognome)),
    'scuola', case when p.id is not null then p.scuola_id
                   when u.id is not null then (select id from public.scuole_federazione where questa) end,
    'personale', coalesce(u.personale, p.personale, false),
    'testo', m.testo, 'created_at', m.created_at,
    'persona', case when p.scuola_id = p_scuola then p.identificativo end
  )
  from public.messaggi m
    left join public.profili u on u.id = m.autore_id
    left join public.persone_altre_scuole p on p.id = m.persona_id
  where m.id = p_messaggio;
$$;

-- Una Segnalazione su un Messaggio di qui, letto da una persona di p_scuola. Chi segnala non lo dice la
-- richiesta: basta che una persona di quella Scuola possa leggerlo dove dice (annuncio e gruppo, come in
-- messaggi_per) e che non sia Nascosto. Risponde con il Messaggio, che l'altra Scuola conserva.
-- Esito {esito: ok, messaggio} | {esito: rifiutata}. La stessa una seconda volta risponde come la prima.
create function public.ricevi_segnalazione_messaggio(
  p_scuola uuid, p_invio uuid, p_annuncio uuid, p_gruppo boolean, p_messaggio bigint, p_motivo text, p_adesso timestamptz
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint := (select messaggio_id from public.segnalazioni where ricevuta_da = p_scuola and invio = p_invio);
begin
  if v_id is null then
    insert into public.segnalazioni (
      ricevuta_da, invio, oggetto, annuncio_id, messaggio_id, motivo, testo, autore_id, autore, autore_scuola, personale,
      scritto_il, creata_il
    )
    select p_scuola, p_invio, 'messaggio', p_annuncio, m.id, btrim(p_motivo), m.testo, m.autore_id,
      public.nome_abbreviato(p.nome, p.cognome), p.scuola_id, coalesce(p.personale, u.personale), m.created_at, p_adesso
    from public.messaggi m
      left join public.profili u on u.id = m.autore_id
      left join public.persone_altre_scuole p on p.id = m.persona_id
    where m.id = p_messaggio and not m.nascosto and exists (
      select 1 from public.persone_altre_scuole x
      where x.scuola_id = p_scuola and x.identificativo is not null
        and public.conversazione_di_persona(x.id, p_annuncio, p_gruppo) = m.conversazione_id
        and public.accesso_da_fuori(m.conversazione_id, x.id, p_adesso) is not null
    )
    on conflict (ricevuta_da, invio) do nothing
    returning messaggio_id into v_id;
    if v_id is null then
      v_id := (select messaggio_id from public.segnalazioni where ricevuta_da = p_scuola and invio = p_invio);
    end if;
    if v_id is null then return '{"esito": "rifiutata"}'; end if;
  end if;
  -- Il Messaggio com'è adesso: c'è sempre, perché un Messaggio non si cancella. Se l'autore è stato
  -- rimosso nel frattempo, lo si dice.
  return jsonb_build_object('esito', 'ok', 'messaggio', public.messaggio_segnalato(v_id, p_scuola));
end $$;

-- Una Segnalazione su un Messaggio che sta nell'altra Scuola e che ha scritto un Membro di questa. Il
-- contenuto lo manda chi lo ospita, già controllato dal server: qui non c'è altro modo di saperlo. Il
-- Membro si riconosce dall'identificativo; se non c'è più, resta "Utente di" seguito da questa Scuola.
create function public.ricevi_segnalazione_tua(
  p_scuola uuid, p_invio uuid, p_annuncio uuid, p_motivo text, p_messaggio jsonb, p_adesso timestamptz
) returns text
language plpgsql security definer set search_path = '' as $$
declare v_membro uuid := public.membro_di_persona(p_scuola, p_messaggio ->> 'persona');
begin
  insert into public.segnalazioni (
    ricevuta_da, invio, oggetto, annuncio_id, motivo, testo, autore_id, autore_scuola, personale, scritto_il, creata_il
  )
  values (
    p_scuola, p_invio, 'messaggio_altrove', p_annuncio, btrim(p_motivo), p_messaggio ->> 'testo', v_membro,
    case when v_membro is null and p_messaggio ->> 'nome' is not null then
      (select id from public.scuole_federazione where questa) end,
    (p_messaggio ->> 'personale')::boolean, (p_messaggio ->> 'created_at')::timestamptz, p_adesso
  )
  on conflict (ricevuta_da, invio) do nothing;
  return 'ok';
end $$;

-- ─────────────────────────────────────────── Scadenze

-- 30 giorni dopo essere state gestite. Una che l'altra Scuola non ha ancora ricevuto resta finché la
-- Scuola è nell'elenco e non è stata Sospesa (annulla_segnalazioni). Comunque, nessuna resta
-- più di 90 giorni, gestita o no.
create function public.cancella_segnalazioni_vecchie(p_adesso timestamptz) returns void
language sql security definer set search_path = '' as $$
  delete from public.segnalazioni s
  where s.creata_il < p_adesso - interval '90 days'
    or (s.gestita_il < p_adesso - interval '30 days'
      and not (s.invio_stato = 'da_mandare'
        and exists (select 1 from public.scuole_federazione f where f.id = s.altra_scuola)));
$$;

-- ─────────────────────────────────────────── Privilegi sulle funzioni

revoke execute on function
  public.motivo_segnalazione(text), public.segnala_annuncio(uuid, text), public.segnala_copia(uuid, uuid, text),
  public.segnala_messaggio(bigint, text), public.segnala_messaggio_altrove(uuid, uuid, boolean, bigint, text),
  public.segnala_messaggio_membro(bigint, bigint, text),
  public.segna_segnalazione_gestita(bigint), public.tg_autore_rimosso(), public.tg_autore_anonimo(),
  public.membro_di_persona(uuid, text),
  public.scuole_con_segnalazioni(timestamptz), public.prendi_segnalazione(uuid, timestamptz),
  public.segnalazione_mandata(bigint, text, jsonb), public.annulla_segnalazioni(uuid),
  public.ricevi_segnalazione_annuncio(uuid, uuid, uuid, text, timestamptz), public.messaggio_segnalato(bigint, uuid),
  public.ricevi_segnalazione_messaggio(uuid, uuid, uuid, boolean, bigint, text, timestamptz),
  public.ricevi_segnalazione_tua(uuid, uuid, uuid, text, jsonb, timestamptz),
  public.cancella_segnalazioni_vecchie(timestamptz)
from public, anon, authenticated;
grant execute on function
  public.segnala_annuncio(uuid, text), public.segnala_copia(uuid, uuid, text), public.segnala_messaggio(bigint, text),
  public.segnala_messaggio_altrove(uuid, uuid, boolean, bigint, text), public.segnala_messaggio_membro(bigint, bigint, text),
  public.segna_segnalazione_gestita(bigint)
to authenticated;
grant execute on function
  public.scuole_con_segnalazioni(timestamptz), public.prendi_segnalazione(uuid, timestamptz),
  public.segnalazione_mandata(bigint, text, jsonb),
  public.ricevi_segnalazione_annuncio(uuid, uuid, uuid, text, timestamptz),
  public.ricevi_segnalazione_messaggio(uuid, uuid, uuid, boolean, bigint, text, timestamptz),
  public.ricevi_segnalazione_tua(uuid, uuid, uuid, text, jsonb, timestamptz)
to service_role;

-- I Referenti vedono subito una Segnalazione nuova in "Da vedere".
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.segnalazioni;
  end if;
end $$;
