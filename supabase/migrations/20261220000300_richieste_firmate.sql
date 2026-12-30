-- Le richieste firmate tra i server delle Scuole (ADR 0004). Firma, scadenza e destinatario li
-- controlla il server (supabase/functions/_shared/scuole.ts); qui si decide con chi ci si può scambiare
-- qualcosa e si ricordano le richieste già ricevute, perché ognuna valga una volta sola.

-- ─────────────────────────────────────────── Tabelle

-- L'identificativo lo sceglie chi manda, quindi è unico solo insieme al mittente: una Scuola non può
-- consumare quelli di un'altra. Nessuna chiave esterna verso scuole_federazione: una Scuola tolta
-- dall'elenco e rimessa subito farebbe dimenticare le sue richieste ancora valide.
create table public.richieste_ricevute (
  mittente uuid not null,
  id uuid not null,
  -- Da questo momento il server la rifiuta comunque.
  scade_il timestamptz not null,
  primary key (mittente, id)
);
create index richieste_ricevute_scade_idx on public.richieste_ricevute (scade_il);

-- Nessuna policy e nessun privilegio: la usano solo le funzioni qui sotto.
alter table public.richieste_ricevute enable row level security;

-- ─────────────────────────────────────────── RPC per il server

-- Indirizzo e chiave di una Scuola con cui ci si può scambiare richieste, in entrambe le direzioni.
-- null = con lei non ci si scambia niente.
create function public.scuola_collegata(p_scuola uuid, p_adesso timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('indirizzo', s.indirizzo, 'chiave', s.chiave)
  from public.scuole_federazione s
  where s.id = p_scuola and s.stato = 'ammessa' and not s.questa and public.scambi_attivi(p_adesso);
$$;

-- Segna una richiesta come ricevuta. false = lo era già. È un'unica istruzione: di due copie arrivate
-- insieme, la seconda aspetta la prima e poi trova la riga.
create function public.registra_richiesta(p_mittente uuid, p_id uuid, p_scade timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.richieste_ricevute (mittente, id, scade_il) values (p_mittente, p_id, p_scade)
  on conflict do nothing;
  return found;
end $$;

-- Gli identificativi delle Scuole collegate.
create function public.scuole_collegate(p_adesso timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(s.id order by s.nome), '[]')
  from public.scuole_federazione s where public.scuola_collegata(s.id, p_adesso) is not null;
$$;

-- Le stesse, per un Referente. null = p_utente non lo è.
create function public.scuole_da_controllare(p_utente uuid, p_adesso timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.scuole_collegate(p_adesso)
  where exists (select 1 from public.profili p where p.id = p_utente and p.referente);
$$;

-- ─────────────────────────────────────────── Lavori pianificati

-- Dimentica le richieste scadute da almeno un'ora. Il margine copre gli orologi non allineati e una
-- richiesta che il server sta ancora controllando mentre scade.
create function public.cancella_richieste_scadute(p_adesso timestamptz) returns void
language sql security definer set search_path = '' as $$
  delete from public.richieste_ricevute where scade_il < p_adesso - interval '1 hour';
$$;

-- ─────────────────────────────────────────── Privilegi sulle funzioni

revoke execute on function
  public.scuola_collegata(uuid, timestamptz), public.registra_richiesta(uuid, uuid, timestamptz),
  public.scuole_collegate(timestamptz), public.scuole_da_controllare(uuid, timestamptz), public.cancella_richieste_scadute(timestamptz)
from public, anon, authenticated;
grant execute on function
  public.scuola_collegata(uuid, timestamptz), public.registra_richiesta(uuid, uuid, timestamptz),
  public.scuole_collegate(timestamptz), public.scuole_da_controllare(uuid, timestamptz)
to service_role;
