-- Le Conversazioni con chi ha aderito da un'altra Scuola (ADR 0004). I Messaggi stanno solo qui, nella Scuola
-- che ospita l'Annuncio: quella di chi scrive da fuori li inoltra senza conservarli. Chi partecipa, quando si
-- scrive e quando si rilegge lo decide questa Scuola, con le regole di sempre applicate alla persona.
-- Le richieste tra le due Scuole stanno in supabase/functions/_shared/conversazioni.ts.

-- La colonna messaggi.persona_id è in 20261220000500_adesioni_altrove.sql, dove la usa aderenti_da_fuori.

-- Fin dove ha letto una persona di un'altra Scuola: l'ultimo Messaggio che le è arrivato. Sta qui, accanto ai
-- Messaggi, così la sua Scuola chiede solo quanti sono i non letti e non conserva niente.
create table public.letture_da_fuori (
  conversazione_id uuid not null references public.conversazioni (id) on delete cascade,
  persona_id bigint not null references public.persone_altre_scuole (id) on delete cascade,
  letto_fino_a bigint not null,
  primary key (conversazione_id, persona_id)
);
create index letture_da_fuori_persona_idx on public.letture_da_fuori (persona_id);
-- Nessuna policy e nessun privilegio: la usano solo messaggi_per e non_letti_per.
alter table public.letture_da_fuori enable row level security;

-- ─────────────────────────────────────────── Regole

-- La Conversazione di cui chiede una persona di un'altra Scuola, dall'Annuncio a cui ha aderito.
-- p_gruppo false = quella della sua Adesione: di gruppo per una Proposta, privata per una Richiesta;
-- true = quella di gruppo della Proposta a cui è collegata la Richiesta.
create function public.conversazione_di_persona(p_persona bigint, p_annuncio uuid, p_gruppo boolean) returns uuid
language sql stable security definer set search_path = '' as $$
  select k.id from public.annunci a join public.conversazioni k
    on case
      when p_gruppo then k.proposta_id = a.proposta_id
      when a.tipo = 'proposta' then k.proposta_id = a.id
      else k.adesione_id = (select ad.id from public.adesioni ad where ad.annuncio_id = a.id and ad.persona_id = p_persona)
    end
  where a.id = p_annuncio;
$$;

-- Cosa può fare una persona di un'altra Scuola in una Conversazione: null = niente, 'leggere' o 'scrivere'.
-- Partecipa come un Membro (partecipa_conversazione). In più, tra Scuole: mentre l'Annuncio è Aperto deve
-- essere Condiviso (e se la Scuola non ha Referenti si legge soltanto), e chiuso si rilegge per 30 giorni. Nascosto, lo vedono solo l'Autore e i Referenti.
create function public.accesso_da_fuori(p_conversazione uuid, p_persona bigint, p_adesso timestamptz) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when a.nascosto then null
    when a.stato = 'aperto' then case when exists (
      select 1 from public.condivisioni c where c.annuncio_id = a.id and c.stato = 'approvata'
    ) then case when public.ha_referenti() then 'scrivere' else 'leggere' end end
    when a.chiuso_il > p_adesso - interval '30 days' then 'leggere'
  end
  from public.conversazioni k join public.annunci a on a.id = public.annuncio_della_conversazione(k.id)
  where k.id = p_conversazione and (
    exists (select 1 from public.adesioni ad where ad.annuncio_id = k.proposta_id and ad.persona_id = p_persona)
    or exists (
      select 1 from public.annunci r join public.adesioni ad on ad.annuncio_id = r.id
      where r.proposta_id = k.proposta_id and r.tipo = 'esperto' and ad.persona_id = p_persona
    )
    or exists (select 1 from public.adesioni ad where ad.id = k.adesione_id and ad.persona_id = p_persona)
  );
$$;

-- I Messaggi dopo p_dopo, per chi legge da un'altra Scuola: i nomi già abbreviati, con la Scuola (nome null =
-- "Utente di" seguito dalla Scuola; anche la Scuola null = "Utente rimosso"). Un Messaggio Nascosto lo vede solo chi l'ha scritto (p_persona); `nascosti` dice quali
-- di quelli già letti sono stati Nascosti, perché l'app li tolga. Al massimo 100: `altri` = ce ne sono ancora.
-- Chi può leggere lo decide chi la chiama.
create function public.messaggi_conversazione(p_conversazione uuid, p_persona bigint, p_dopo bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  with nuovi as (
    select m.* from public.messaggi m
    where m.conversazione_id = p_conversazione and m.id > p_dopo
      and (not m.nascosto or m.persona_id = p_persona)
    order by m.id limit 101
  ), primi as (select * from nuovi order by id limit 100)
  select jsonb_build_object(
    'messaggi', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id,
        'nome', public.nome_abbreviato(coalesce(u.nome, p.nome), coalesce(u.cognome, p.cognome)),
        'scuola', case when p.id is not null then p.scuola_id
                       when u.id is not null then (select id from public.scuole_federazione where questa) end,
        'personale', coalesce(u.personale, p.personale, false),
        'tu', coalesce(m.persona_id = p_persona, false),
        'testo', m.testo, 'nascosto', m.nascosto, 'created_at', m.created_at
      ) order by m.id)
      from primi m
        left join public.profili u on u.id = m.autore_id
        left join public.persone_altre_scuole p on p.id = m.persona_id
    ), '[]'),
    'altri', (select count(*) > 100 from nuovi),
    'nascosti', coalesce((
      select jsonb_agg(m.id order by m.id) from public.messaggi m
      where m.conversazione_id = p_conversazione and m.id <= p_dopo and m.nascosto
    ), '[]')
  );
$$;

-- ─────────────────────────────────────────── RPC per il server
-- p_scuola è sempre la Scuola che ha firmato: l'identificativo di una persona vale solo insieme a lei.

-- I Messaggi per una persona di un'altra Scuola, con `scrivere` = può ancora scrivere. null = non può leggere.
-- Ciò che arriva è letto: i non letti di quella persona ripartono dall'ultimo.
create function public.messaggi_per(
  p_scuola uuid, p_annuncio uuid, p_persona uuid, p_gruppo boolean, p_dopo bigint, p_adesso timestamptz
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_persona bigint := (
    select id from public.persone_altre_scuole where scuola_id = p_scuola and identificativo = p_persona
  );
  v_conversazione uuid := public.conversazione_di_persona(v_persona, p_annuncio, p_gruppo);
  v_accesso text := public.accesso_da_fuori(v_conversazione, v_persona, p_adesso);
  v_risposta jsonb;
begin
  if v_accesso is null then return null; end if;
  v_risposta := public.messaggi_conversazione(v_conversazione, v_persona, p_dopo);
  insert into public.letture_da_fuori as l (conversazione_id, persona_id, letto_fino_a)
  select v_conversazione, v_persona, max((m ->> 'id')::bigint) from jsonb_array_elements(v_risposta -> 'messaggi') m
  having count(*) > 0
  on conflict (conversazione_id, persona_id) do update set letto_fino_a = greatest(l.letto_fino_a, excluded.letto_fino_a);
  return v_risposta || jsonb_build_object('scrivere', v_accesso = 'scrivere');
end $$;

-- Quanti Messaggi non letti hanno le persone di p_scuola, per Conversazione. p_adesioni: [{annuncio, persona}],
-- le Adesioni di uno studente. Contano i Messaggi degli altri non Nascosti, dopo l'ultimo arrivato a lui, nelle
-- Conversazioni che può leggere. Ogni Conversazione compare una volta, con tutti gli indirizzi da cui si apre
-- (il gruppo di una Proposta anche dalle sue Richieste); quelle senza non letti non compaiono.
create function public.non_letti_per(p_scuola uuid, p_adesioni jsonb, p_adesso timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  with indirizzi as (
    select distinct p.id as persona, (x ->> 'annuncio')::uuid as annuncio, g.gruppo
    from jsonb_array_elements(p_adesioni) x
      join public.persone_altre_scuole p on p.scuola_id = p_scuola and p.identificativo = (x ->> 'persona')::uuid
      cross join (values (false), (true)) g (gruppo)
  ), leggibili as (
    select k.conversazione, i.persona,
      jsonb_agg(jsonb_build_object('annuncio', i.annuncio, 'gruppo', i.gruppo) order by i.annuncio, i.gruppo) as dove
    from indirizzi i
      cross join lateral (select public.conversazione_di_persona(i.persona, i.annuncio, i.gruppo) as conversazione) k
    where public.accesso_da_fuori(k.conversazione, i.persona, p_adesso) is not null
    group by k.conversazione, i.persona
  )
  select coalesce(jsonb_agg(jsonb_build_object('non_letti', r.n, 'dove', r.dove)), '[]')
  from (
    select k.dove, count(*) as n
    from leggibili k
      join public.messaggi m on m.conversazione_id = k.conversazione
      left join public.letture_da_fuori l on l.conversazione_id = k.conversazione and l.persona_id = k.persona
    where m.id > coalesce(l.letto_fino_a, 0) and not m.nascosto and m.persona_id is distinct from k.persona
    group by k.conversazione, k.persona, k.dove
  ) r;
$$;

-- Scrive il Messaggio di una persona di un'altra Scuola. Lo stesso p_invio una seconda volta non ne scrive
-- un altro: risponde con quello già scritto. Esiti: ok (con id), sola_lettura, non_disponibile, non_valido.
create function public.scrivi_messaggio_da_fuori(
  p_scuola uuid, p_annuncio uuid, p_persona uuid, p_gruppo boolean, p_invio uuid, p_testo text, p_adesso timestamptz
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_persona bigint;
  v_conversazione uuid;
  v_id bigint;
begin
  select id into v_persona from public.persone_altre_scuole
  where scuola_id = p_scuola and identificativo = p_persona for share;
  select id into v_id from public.messaggi where persona_id = v_persona and invio = p_invio;
  if found then return jsonb_build_object('esito', 'ok', 'id', v_id); end if;

  v_conversazione := public.conversazione_di_persona(v_persona, p_annuncio, p_gruppo);
  -- Bloccate, le Adesioni e la condivisione non finiscono prima che il Messaggio sia scritto.
  perform 1 from public.adesioni where persona_id = v_persona for share;
  perform 1 from public.condivisioni
  where annuncio_id = public.annuncio_della_conversazione(v_conversazione) and stato = 'approvata' for share;
  case public.accesso_da_fuori(v_conversazione, v_persona, p_adesso)
    when 'scrivere' then null;
    when 'leggere' then return '{"esito": "sola_lettura"}';
    else return '{"esito": "non_disponibile"}';
  end case;

  insert into public.messaggi (conversazione_id, autore_id, persona_id, invio, testo)
  values (v_conversazione, null, v_persona, p_invio, p_testo) returning id into v_id;
  return jsonb_build_object('esito', 'ok', 'id', v_id);
exception
  when check_violation or not_null_violation then return '{"esito": "non_valido"}';
  -- Lo stesso invio arrivato due volte insieme.
  when unique_violation then
    return jsonb_build_object('esito', 'ok', 'id',
      (select id from public.messaggi where persona_id = v_persona and invio = p_invio));
end $$;

-- La Conversazione privata di una persona della Scuola che firma, per i Referenti di quella Scuola (ADR 0004:
-- le private tra Scuole diverse le leggono i Referenti di entrambe). Che la richiesta venga da un suo Referente
-- lo afferma la Scuola che firma: da qui non si può verificare. Si verifica invece che la persona sia sua e
-- che la Conversazione sia privata: quelle di gruppo restano ai soli Referenti di questa Scuola. Si legge
-- finché la legge la persona; nessun Messaggio Nascosto, nemmeno suo. null = non si legge.
create function public.messaggi_privati_per(
  p_scuola uuid, p_annuncio uuid, p_persona uuid, p_dopo bigint, p_adesso timestamptz
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_persona bigint := (
    select id from public.persone_altre_scuole where scuola_id = p_scuola and identificativo = p_persona
  );
  v_conversazione uuid := (
    select k.id from public.conversazioni k join public.adesioni ad on ad.id = k.adesione_id
    where ad.annuncio_id = p_annuncio and ad.persona_id = v_persona
  );
begin
  if public.accesso_da_fuori(v_conversazione, v_persona, p_adesso) is null then return null; end if;
  return public.messaggi_conversazione(v_conversazione, null, p_dopo) || '{"scrivere": false}';
end $$;

-- ─────────────────────────────────────────── La Scuola di chi ha aderito

-- Per un Referente: dove leggere la Conversazione privata di un Membro in un'altra Scuola. null = p_utente non
-- è un Referente; persona null = quell'Adesione non c'è, non vale più o non ha una Conversazione privata.
create function public.conversazione_privata_membro(p_utente uuid, p_adesione bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object('scuola', a.scuola_id, 'annuncio', a.annuncio_id, 'persona', a.persona)
    from public.adesioni_altrove a
    where a.id = p_adesione and a.tipo <> 'proposta' and a.stato in ('confermata', 'chiusa')
  ), '{"persona": null}')
  from public.profili p where p.id = p_utente and p.referente;
$$;

-- ─────────────────────────────────────────── Privilegi sulle funzioni

revoke execute on function
  public.conversazione_di_persona(bigint, uuid, boolean), public.accesso_da_fuori(uuid, bigint, timestamptz),
  public.messaggi_conversazione(uuid, bigint, bigint),
  public.messaggi_per(uuid, uuid, uuid, boolean, bigint, timestamptz),
  public.scrivi_messaggio_da_fuori(uuid, uuid, uuid, boolean, uuid, text, timestamptz),
  public.messaggi_privati_per(uuid, uuid, uuid, bigint, timestamptz), public.conversazione_privata_membro(uuid, bigint),
  public.non_letti_per(uuid, jsonb, timestamptz)
from public, anon, authenticated;
grant execute on function
  public.messaggi_per(uuid, uuid, uuid, boolean, bigint, timestamptz),
  public.scrivi_messaggio_da_fuori(uuid, uuid, uuid, boolean, uuid, text, timestamptz),
  public.messaggi_privati_per(uuid, uuid, uuid, bigint, timestamptz), public.conversazione_privata_membro(uuid, bigint),
  public.non_letti_per(uuid, jsonb, timestamptz)
to service_role;
