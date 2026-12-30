-- 123 We Start — schema di partenza della bacheca.
-- Vocabolario: vedi GLOSSARY.md. Decisioni: docs/adr/.
--
-- Principio: le letture passano dalle policy RLS; le transizioni del ciclo di vita
-- (concludere, ritirare, nascondere, rimuovere un Membro…) passano da
-- funzioni RPC `security definer` che applicano le regole del dominio in un'unica transazione.
--
-- Ordine del file: tipi, tabelle, helper d'accesso, trigger, policy, RPC, funzioni amministrative,
-- foto, privilegi, realtime.

-- ─────────────────────────────────────────── Tipi

create type public.tipo_annuncio as enum ('proposta', 'esperto', 'materiale');
create type public.stato_annuncio as enum ('aperto', 'concluso', 'soddisfatta', 'ritirato');

-- ─────────────────────────────────────────── Tabelle: Scuola e Utenti

-- La Scuola di questa installazione (ADR 0003): una sola riga, garantita dalla chiave.
-- La scrive solo configura_scuola, dall'amministrazione; la legge chi è Membro.
create table public.scuola (
  unica boolean primary key default true check (unica),
  nome text not null check (length(trim(nome)) between 1 and 60),
  -- Domini Google Workspace ammessi, minuscoli. Li controlla motivo_account_rifiutato.
  domini text[] not null check (cardinality(domini) > 0)
);

-- Utente. Avere un profilo È essere Membro della Scuola: ogni accesso alla bacheca parte da qui
-- (e_membro). Non conserviamo la data di nascita: verifichiamo i 14 anni all'iscrizione e basta.
create table public.profili (
  id uuid primary key references auth.users (id) on delete cascade,
  -- Niente parentesi tonde, nemmeno a larghezza intera: dove c'è solo testo l'etichetta del Personale
  -- è "(personale)", e uno studente potrebbe imitarla. Stessa regola in completa_profilo.
  nome text not null check (length(trim(nome)) between 1 and 60)
    constraint nome_senza_parentesi check (nome !~ '[()（）]'),
  -- Intero lo vede solo la Scuola: alle altre va nome_abbreviato (ADR 0004).
  cognome text not null check (length(trim(cognome)) between 1 and 60)
    constraint cognome_senza_parentesi check (cognome !~ '[()（）]'),
  -- Chi non è Personale è uno studente. Lo cambiano solo imposta_personale e nomina_referente_da_email.
  personale boolean not null default false,
  -- Lo cambiano solo nomina_referente e nomina_referente_da_email.
  referente boolean not null default false,
  eta_confermata_il timestamptz not null default now(),
  created_at timestamptz not null default now(),
  -- Versione delle condizioni d'uso accettata e quando; null = non ha ancora accettato nulla.
  -- Il momento lo decide il server; il client sceglie solo la versione (costante nel frontend).
  -- Il database non impone l'accettazione nelle policy: è il client a chiederla prima della bacheca.
  termini_versione text,
  termini_accettati_il timestamptz,
  -- Un Referente legge le Conversazioni di tutti, anche dei minorenni: non può essere uno studente.
  constraint referente_e_personale check (personale or not referente)
);

-- L'ultimo giorno in cui ognuno ha aperto la bacheca. Sta fuori dai profili perché quelli li leggono tutti i
-- Membri, e ogni loro modifica fa ricaricare la bacheca a chi la sta guardando. Nessun client la legge.
create table public.utilizzi (
  utente_id uuid primary key references public.profili (id) on delete cascade,
  il date not null default current_date
);

-- Chi è stato rimosso da un Referente e non può rientrare finché non è riammesso. Il suo account di accesso
-- non c'è più: lo si riconosce da quello di Google, che resta lo stesso anche se rifà l'accesso.
create table public.esclusioni (
  id bigint generated always as identity primary key,
  -- auth.identities.provider_id: l'identificativo che Google dà all'account, non l'email. Di solito uno.
  account_google text[] not null,
  nome text not null,
  escluso_il timestamptz not null default now()
);

-- Referenti nominati dall'amministrazione prima del loro primo accesso. Nessun client la legge: la
-- scrive nomina_referente_da_email e la applica completa_profilo.
create table public.nomine_in_attesa (
  email text primary key check (email = lower(trim(email)) and email like '%_@_%'),
  nominato_il timestamptz not null default now()
);

-- ─────────────────────────────────────────── Tabelle: Annunci e Adesioni

create table public.annunci (
  id uuid primary key default gen_random_uuid(),
  tipo public.tipo_annuncio not null,
  titolo text not null check (length(trim(titolo)) between 1 and 80),
  testo text not null default '' check (length(testo) <= 600),
  -- null = "Utente rimosso" (account eliminato)
  autore_id uuid references public.profili (id) on delete set null,
  -- Proposta servita da una Richiesta (facoltativo)
  proposta_id uuid references public.annunci (id),
  stato public.stato_annuncio not null default 'aperto',
  racconto text check (length(racconto) <= 600),
  nascosto boolean not null default false,
  created_at timestamptz not null default now(),
  chiuso_il timestamptz,
  -- Luogo e Quando di una Proposta: testo libero, null = "da definire"
  luogo text check (length(luogo) <= 80),
  quando text check (length(quando) <= 80),
  -- Conferma delle foto del Racconto (art. 96 L. 633/1941): le persone riconoscibili sono
  -- maggiorenni e d'accordo. La registra solo concludi_proposta; senza, le foto sono rifiutate.
  foto_confermate_il timestamptz,
  constraint solo_richieste_collegate check (proposta_id is null or tipo <> 'proposta'),
  constraint concluso_solo_proposte check (stato <> 'concluso' or tipo = 'proposta'),
  constraint soddisfatta_solo_richieste check (stato <> 'soddisfatta' or tipo <> 'proposta'),
  constraint racconto_solo_conclusi check (racconto is null or stato = 'concluso'),
  constraint chiuso_coerente check ((stato = 'aperto') = (chiuso_il is null)),
  constraint luogo_quando_solo_proposte check ((luogo is null and quando is null) or tipo = 'proposta')
);
create index annunci_created_at_idx on public.annunci (created_at desc);
create index annunci_proposta_idx on public.annunci (proposta_id);

create table public.adesioni (
  id bigint generated always as identity primary key,
  annuncio_id uuid not null references public.annunci (id) on delete cascade,
  -- null = "Utente rimosso" su un Annuncio ormai chiuso
  utente_id uuid references public.profili (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (annuncio_id, utente_id)
);
create index adesioni_utente_idx on public.adesioni (utente_id);

-- ─────────────────────────────────────────── Tabelle: Conversazioni e Messaggi
--
-- Una Conversazione ha esattamente un'ancora:
--   - proposta_id: la Conversazione di gruppo della Proposta (una per Proposta);
--   - adesione_id: la Conversazione privata di un'Adesione a una Richiesta (collegata o no).
--     Togliere l'Adesione cancella a cascata la Conversazione e i suoi Messaggi.
--
-- Chi partecipa NON è copiato in una tabella: si ricava dalle Adesioni a ogni lettura.
-- Così l'accesso segue le Adesioni senza codice in più (chi toglie l'Adesione o esce dalla
-- Scuola perde la Conversazione; chi arriva dopo legge tutta la storia).

create table public.conversazioni (
  id uuid primary key default gen_random_uuid(),
  proposta_id uuid unique references public.annunci (id) on delete cascade,
  adesione_id bigint unique references public.adesioni (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint una_sola_ancora check ((proposta_id is null) <> (adesione_id is null))
);

create table public.messaggi (
  id bigint generated always as identity primary key,
  conversazione_id uuid not null references public.conversazioni (id) on delete cascade,
  -- null = "Utente rimosso" (account eliminato)
  autore_id uuid references public.profili (id) on delete set null default auth.uid(),
  testo text not null constraint testo_valido check (char_length(testo) between 1 and 2000),
  nascosto boolean not null default false,
  created_at timestamptz not null default now()
);
create index messaggi_conversazione_idx on public.messaggi (conversazione_id, id);
create index messaggi_autore_idx on public.messaggi (autore_id);

-- Quando un Utente ha letto l'ultima volta una Conversazione. Non letti = Messaggi di altri
-- arrivati dopo quel momento (tutti, se non l'ha mai aperta).
create table public.letture_conversazioni (
  conversazione_id uuid not null references public.conversazioni (id) on delete cascade,
  utente_id uuid not null references public.profili (id) on delete cascade,
  letta_il timestamptz not null default now(),
  primary key (conversazione_id, utente_id)
);
create index letture_conversazioni_utente_idx on public.letture_conversazioni (utente_id);

-- ─────────────────────────────────────────── Helper d'accesso (security definer: niente ricorsione RLS)

-- L'utente corrente è un Membro? Chi ha fatto l'accesso ma non ha completato il profilo non lo è.
create function public.e_membro() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profili where id = auth.uid());
$$;

create function public.e_referente() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profili where id = auth.uid() and referente);
$$;

-- La Scuola ha almeno un Referente? Senza, la bacheca è in sola lettura e non scambia Adesioni né Messaggi
-- con le altre Scuole. Si calcola ogni volta, quindi alla nomina tutto torna com'era.
create function public.ha_referenti() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profili where referente);
$$;

-- Per le RPC che in sola lettura sono rifiutate. Il motivo è quello che l'app mostra a chi ci prova.
create function public.serve_un_referente() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.ha_referenti() then
    raise exception 'La Scuola non ha Referenti: finché non ne ha uno la bacheca è in sola lettura';
  end if;
end $$;

-- L'Annuncio è visibile all'utente corrente? (Membro, e se Nascosto solo Autore o Referenti)
create function public.puo_vedere_annuncio(a uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from annunci x
    where x.id = a and e_membro()
      and (not x.nascosto or x.autore_id = auth.uid() or e_referente())
  );
$$;

-- L'Annuncio a cui è ancorata la Conversazione: la Proposta, o la Richiesta dell'Adesione.
create function public.annuncio_della_conversazione(c uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(k.proposta_id, ad.annuncio_id)
  from conversazioni k left join adesioni ad on ad.id = k.adesione_id
  where k.id = c;
$$;

-- L'utente corrente partecipa alla Conversazione?
-- Gruppo: ha un'Adesione alla Proposta (l'Autore ne ha sempre una) o a una sua Richiesta di esperto
-- collegata, qualunque sia lo stato della Richiesta. Chi ha offerto solo materiale non entra.
create function public.partecipa_conversazione(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from conversazioni k join adesioni ad on ad.annuncio_id = k.proposta_id
    where k.id = c and ad.utente_id = auth.uid()
  ) or exists (
    select 1 from conversazioni k
      join annunci r on r.proposta_id = k.proposta_id and r.tipo = 'esperto'
      join adesioni ad on ad.annuncio_id = r.id
    where k.id = c and ad.utente_id = auth.uid()
  ) or exists (
    -- Privata: chi si è offerto, l'Autore della Richiesta e, se è collegata, l'Autore della Proposta.
    select 1 from conversazioni k
      join adesioni ad on ad.id = k.adesione_id
      join annunci r on r.id = ad.annuncio_id
      left join annunci p on p.id = r.proposta_id
    where k.id = c and auth.uid() in (ad.utente_id, r.autore_id, p.autore_id)
  );
$$;

-- Leggono i partecipanti e i Referenti, anche senza un'Adesione. Mentre l'Annuncio è Nascosto,
-- puo_vedere_annuncio lascia leggere solo l'Autore e i Referenti.
create function public.puo_leggere_conversazione(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (partecipa_conversazione(c) or e_referente())
    and puo_vedere_annuncio(annuncio_della_conversazione(c));
$$;

-- Scrive solo chi partecipa (un Referente non basta), finché l'Annuncio è Aperto e non Nascosto e la
-- Scuola ha un Referente.
create function public.puo_scrivere_conversazione(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select partecipa_conversazione(c) and puo_vedere_annuncio(a.id) and a.stato = 'aperto' and not a.nascosto
    and ha_referenti()
  from annunci a where a.id = annuncio_della_conversazione(c);
$$;

-- ─────────────────────────────────────────── Trigger di dominio: Annunci

-- Una Richiesta si collega solo a una Proposta Aperta.
create function public.tg_controlla_collegamento() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.proposta_id is not null and not exists (
    select 1 from annunci where id = new.proposta_id and tipo = 'proposta' and stato = 'aperto'
  ) then
    raise exception 'Una Richiesta può collegarsi solo a una Proposta aperta';
  end if;
  return new;
end $$;
create trigger controlla_collegamento before insert on public.annunci
  for each row execute function public.tg_controlla_collegamento();

-- Un Luogo o un Quando vuoto è "da definire": lo salviamo come null. trim() toglie solo gli spazi,
-- non tab, a capo e spazi non separabili (U+00A0): togliamo anche quelli, ai bordi, prima di
-- decidere se è vuoto.
create function public.tg_luogo_quando_vuoti() returns trigger
language plpgsql set search_path = public as $$
begin
  new.luogo := nullif(btrim(new.luogo, E' \t\n\r' || chr(160)), '');
  new.quando := nullif(btrim(new.quando, E' \t\n\r' || chr(160)), '');
  return new;
end $$;
create trigger luogo_quando_vuoti before insert or update of luogo, quando on public.annunci
  for each row execute function public.tg_luogo_quando_vuoti();

-- L'Autore di una Proposta ha sempre un'Adesione.
create function public.tg_autore_aderisce() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.tipo = 'proposta' and new.autore_id is not null then
    insert into adesioni (annuncio_id, utente_id) values (new.id, new.autore_id);
  end if;
  return new;
end $$;
create trigger autore_aderisce after insert on public.annunci
  for each row execute function public.tg_autore_aderisce();

-- Quando una Proposta si chiude (Conclusa o Ritirata), le sue Richieste ancora Aperte diventano Ritirate.
create function public.tg_chiudi_richieste_collegate() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.tipo = 'proposta' and old.stato = 'aperto' and new.stato <> 'aperto' then
    update annunci set stato = 'ritirato', chiuso_il = now()
    where proposta_id = new.id and stato = 'aperto';
  end if;
  return new;
end $$;
create trigger chiudi_richieste_collegate after update of stato on public.annunci
  for each row execute function public.tg_chiudi_richieste_collegate();

-- ─────────────────────────────────────────── Trigger di dominio: Conversazioni

-- Ogni Proposta nasce con la sua Conversazione di gruppo.
create function public.tg_crea_conversazione_proposta() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.tipo = 'proposta' then
    insert into conversazioni (proposta_id) values (new.id);
  end if;
  return new;
end $$;
create trigger crea_conversazione_proposta after insert on public.annunci
  for each row execute function public.tg_crea_conversazione_proposta();

-- Ogni Adesione a una Richiesta nasce con la sua Conversazione privata.
create function public.tg_crea_conversazione_adesione() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from annunci where id = new.annuncio_id and tipo <> 'proposta') then
    insert into conversazioni (adesione_id) values (new.id);
  end if;
  return new;
end $$;
create trigger crea_conversazione_adesione after insert on public.adesioni
  for each row execute function public.tg_crea_conversazione_adesione();

-- Il testo di un Messaggio perde gli spazi ai bordi (anche tab, a capo, U+00A0):
-- così "solo spazi" diventa vuoto e la check lo rifiuta.
create function public.tg_messaggio_testo() returns trigger
language plpgsql set search_path = public as $$
begin
  new.testo := btrim(new.testo, E' \t\n\r' || chr(160));
  return new;
end $$;
create trigger messaggio_testo before insert on public.messaggi
  for each row execute function public.tg_messaggio_testo();

-- ─────────────────────────────────────────── Trigger di dominio: uscita dalla Scuola

-- Chi esce (elimina l'account, è rimosso da un Referente o è cancellato dal pannello di Supabase)
-- perde le Adesioni sugli Annunci ancora Aperti, compresa quella automatica sulle sue Proposte, e i
-- suoi Annunci ancora Aperti diventano Ritirati (le Richieste collegate seguono
-- tg_chiudi_richieste_collegate). Gli Annunci già chiusi non cambiano.
-- È "before delete": dopo, gli ON DELETE SET NULL rendono anonima la storia ("Utente rimosso")
-- e non si saprebbe più di chi erano.
create function public.tg_uscita_membro() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from adesioni ad using annunci an
  where ad.annuncio_id = an.id and an.stato = 'aperto' and ad.utente_id = old.id;

  update annunci set stato = 'ritirato', chiuso_il = now()
  where autore_id = old.id and stato = 'aperto';
  return old;
end $$;
create trigger uscita_membro before delete on public.profili
  for each row execute function public.tg_uscita_membro();

-- ─────────────────────────────────────────── RLS

alter table public.scuola enable row level security;
alter table public.profili enable row level security;
alter table public.nomine_in_attesa enable row level security;
alter table public.esclusioni enable row level security;
alter table public.utilizzi enable row level security;
alter table public.annunci enable row level security;
alter table public.adesioni enable row level security;
alter table public.conversazioni enable row level security;
alter table public.messaggi enable row level security;
alter table public.letture_conversazioni enable row level security;

-- e_membro() ed e_referente() non dipendono dalla riga: dentro (select …) si valutano una volta per query.

create policy scuola_select on public.scuola for select to authenticated
  using ((select public.e_membro()));

-- Profili: li vedono i Membri. Si può cambiare solo il proprio nome e cognome
-- (il limite alla colonna sta nei privilegi, in fondo).
create policy profili_select on public.profili for select to authenticated
  using ((select public.e_membro()));
create policy profili_update on public.profili for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy esclusioni_select on public.esclusioni for select to authenticated
  using ((select public.e_referente()));
-- Si scrive solo con rimuovi_membro e riammetti_membro.

create policy annunci_select on public.annunci for select to authenticated
  -- Stessa regola di puo_vedere_annuncio, ma sulle colonne della riga:
  -- così vale anche per la riga appena inserita (INSERT … RETURNING).
  using (
    (select public.e_membro())
    and (not nascosto or autore_id = auth.uid() or (select public.e_referente()))
  );
create policy annunci_insert on public.annunci for insert to authenticated
  with check (
    (select public.e_membro()) and (select public.ha_referenti()) and autore_id = auth.uid()
    and stato = 'aperto' and not nascosto and racconto is null and chiuso_il is null
    and foto_confermate_il is null
  );
-- Nessuna policy di update/delete: il ciclo di vita passa dalle RPC.

create policy adesioni_select on public.adesioni for select to authenticated
  using (public.puo_vedere_annuncio(annuncio_id));
create policy adesioni_insert on public.adesioni for insert to authenticated
  with check (
    utente_id = auth.uid() and (select public.ha_referenti())
    and public.puo_vedere_annuncio(annuncio_id)
    and exists (
      select 1 from public.annunci a
      where a.id = annuncio_id and a.stato = 'aperto' and not a.nascosto
        -- sulle proprie Richieste l'Autore è solo Autore
        and not (a.tipo <> 'proposta' and a.autore_id = auth.uid())
    )
  );
create policy adesioni_delete on public.adesioni for delete to authenticated
  using (
    utente_id = auth.uid()
    and exists (
      select 1 from public.annunci a
      where a.id = annuncio_id and a.stato = 'aperto'
        -- l'Autore di una Proposta non può togliere la propria Adesione
        and not (a.tipo = 'proposta' and a.autore_id = auth.uid())
    )
  );

create policy conversazioni_select on public.conversazioni for select to authenticated
  using (public.puo_leggere_conversazione(id));
-- Le Conversazioni le creano solo i trigger.

-- Un Messaggio Nascosto lo vedono solo il suo autore e i Referenti.
create policy messaggi_select on public.messaggi for select to authenticated
  using (public.puo_leggere_conversazione(conversazione_id)
    and (not nascosto or autore_id = auth.uid() or (select public.e_referente())));
create policy messaggi_insert on public.messaggi for insert to authenticated
  with check (autore_id = auth.uid() and not nascosto and public.puo_scrivere_conversazione(conversazione_id));
-- Nessuna policy di update/delete: un Messaggio non si modifica né si cancella.

create policy letture_conversazioni_select on public.letture_conversazioni for select to authenticated
  using (utente_id = auth.uid());
-- Si scrive solo con segna_conversazione_letta.

-- ─────────────────────────────────────────── RPC: account

-- I domini Google Workspace (hd) dell'account: un elemento per ogni identità Google collegata, null se
-- quell'account Google è personale. null al posto dell'elenco = nessuna identità Google.
-- È l'unico punto che sa dove si trova hd: Supabase Auth lo scrive in auth.identities a ogni accesso e
-- l'Utente non può cambiarlo. Mai leggerlo da auth.users.raw_user_meta_data, che l'Utente modifica,
-- e mai ripiegare sul dominio dell'email: un account personale può avere un'email della Scuola.
create function public.domini_google(p_utente uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select array_agg(lower(nullif(identity_data -> 'custom_claims' ->> 'hd', '')))
  from auth.identities where user_id = p_utente and provider = 'google';
$$;

-- Le email degli account Google collegati, minuscole. Come hd, le scrive solo Supabase Auth: quella in
-- auth.users invece può cambiarla l'Utente, e non deve bastare a prendersi la nomina di un altro.
create function public.email_google(p_utente uuid) returns setof text
language sql stable security definer set search_path = public as $$
  select lower(identity_data ->> 'email') from auth.identities where user_id = p_utente and provider = 'google';
$$;

-- Gli identificativi degli account Google collegati.
create function public.account_google(p_utente uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(provider_id), '{}') from auth.identities where user_id = p_utente and provider = 'google';
$$;

-- Perché l'account corrente non può entrare nella Scuola; null = è ammesso.
-- L'app la chiama prima di mostrare il modulo del profilo, ma a decidere è completa_profilo.
-- I messaggi non rivelano i domini della Scuola a chi non è ammesso.
create function public.motivo_account_rifiutato() returns text
language plpgsql stable security definer set search_path = public as $$
declare
  ammessi text[];
  trovati text[];
  validi int;
begin
  -- Una sessione può restare aperta dopo che l'account è stato rimosso.
  if not exists (select 1 from auth.users where id = auth.uid()) then
    return 'Questo account è stato eliminato: esci e accedi di nuovo';
  end if;
  select domini into ammessi from scuola;
  if ammessi is null then return 'La Scuola non è ancora configurata: avvisa chi gestisce la bacheca.'; end if;

  trovati := domini_google(auth.uid());
  if trovati is null then return 'Si entra solo con Google, usando l''account della tua Scuola.'; end if;
  -- Il confronto è esatto: un sottodominio è un altro dominio.
  select count(*) into validi from unnest(trovati) d where d = any (ammessi);
  if validi = cardinality(trovati) then
    if exists (select 1 from esclusioni where account_google && account_google(auth.uid())) then
      return 'Un Referente ti ha rimosso dalla bacheca. Per rientrare rivolgiti a un Referente della tua Scuola.';
    end if;
    return null;
  end if;
  -- Supabase unisce gli account Google con la stessa email e non dice quale è in uso: se uno non è
  -- della Scuola non si entra, altrimenti chi lo possiede userebbe la bacheca al posto del Membro.
  if validi > 0 then
    return 'Al tuo account sono collegati più account Google e non tutti sono della Scuola: avvisa chi gestisce la bacheca.';
  end if;
  if array_remove(trovati, null) = '{}' then
    return 'Questo è un account Google personale. Per entrare usa l''account Google della tua Scuola.';
  end if;
  return 'Questo account Google non è di questa Scuola. Per entrare usa l''account Google della tua Scuola.';
end $$;

-- Il nome che vedono le altre Scuole: "Maria Grazia" e "De Luca" diventano "Maria Grazia D.".
-- È l'unica implementazione: l'interfaccia riceve il nome già abbreviato.
create function public.nome_abbreviato(p_nome text, p_cognome text) returns text
language sql immutable set search_path = '' as $$
  select trim(p_nome) || ' ' || upper(left(trim(p_cognome), 1)) || '.'
$$;

create function public.completa_profilo(p_nome text, p_cognome text, p_data_nascita date) returns void
language plpgsql security definer set search_path = public as $$
declare motivo text;
begin
  if auth.uid() is null then raise exception 'Serve l''accesso'; end if;
  motivo := motivo_account_rifiutato();
  if motivo is not null then raise exception '%', motivo; end if;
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

  -- Se era già stato nominato Referente dall'amministrazione, lo diventa adesso. Con un update, non
  -- nell'insert: i trigger che seguono i Referenti guardano gli update.
  delete from nomine_in_attesa where email in (select email_google(auth.uid()));
  if found then update profili set personale = true, referente = true where id = auth.uid(); end if;
end $$;

create function public.accetta_termini(p_versione text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Serve l''accesso'; end if;
  if coalesce(trim(p_versione), '') = '' then raise exception 'Versione delle condizioni d''uso mancante'; end if;
  update profili set termini_versione = trim(p_versione), termini_accettati_il = now()
  where id = auth.uid();
  if not found then raise exception 'Completa prima il profilo'; end if;
end $$;

-- Eliminazione account (GDPR). Le regole di uscita stanno in tg_uscita_membro.
create function public.elimina_account() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Serve l''accesso'; end if;
  delete from auth.users where id = auth.uid();
end $$;

-- L'app la chiama quando si apre la bacheca. Scrive al massimo una volta al giorno.
create function public.registra_utilizzo() returns void
language sql security definer set search_path = public as $$
  insert into utilizzi as u (utente_id) select id from profili where id = auth.uid()
  on conflict (utente_id) do update set il = excluded.il where u.il < excluded.il;
$$;

-- ─────────────────────────────────────────── RPC: Membri e Referenti

-- La persona è l'unico Referente? Blocca le righe dei Referenti fino alla fine della transazione: due che
-- lasciano, o si rimuovono a vicenda, nello stesso momento vanno in fila, e il secondo vede l'esito del primo.
create function public.ultimo_referente(p_utente uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_referenti uuid[];
begin
  select array_agg(id) into v_referenti
  from (select id from profili where referente order by id for update) r;
  return v_referenti = array[p_utente];
end $$;

-- Lascia l'incarico e resta Membro del Personale.
create function public.lascia_incarico() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not e_referente() then raise exception 'Non sei un Referente'; end if;
  if ultimo_referente(auth.uid()) then
    raise exception 'Sei l''unico Referente: prima di lasciare l''incarico nominane un altro';
  end if;
  update profili set referente = false where id = auth.uid();
end $$;

-- Rimuovere un Membro elimina il suo account, con le stesse regole dell'eliminazione volontaria. In più non
-- può rientrare finché un Referente non lo riammette.
create function public.rimuovi_membro(p_utente uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not e_referente() then raise exception 'Solo un Referente può rimuovere un Membro'; end if;
  if not exists (select 1 from profili where id = p_utente) then
    raise exception 'Non è un Membro della Scuola';
  end if;
  if ultimo_referente(p_utente) then
    raise exception 'È l''unico Referente: prima di rimuoverlo nominane un altro';
  end if;
  insert into esclusioni (account_google, nome)
  select account_google(id), trim(nome) || ' ' || trim(cognome) from profili where id = p_utente;
  delete from auth.users where id = p_utente;
end $$;

-- Chi è riammesso rifà il profilo ed entra come studente: i ruoli di prima non tornano.
create function public.riammetti_membro(p_esclusione bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not e_referente() then raise exception 'Solo un Referente può riammettere chi è stato rimosso'; end if;
  delete from esclusioni where id = p_esclusione;
  if not found then raise exception 'Non è più tra le persone rimosse'; end if;
end $$;

-- p_personale = true segna il Membro come Personale, false toglie il segno.
create function public.imposta_personale(p_utente uuid, p_personale boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not e_referente() then raise exception 'Solo un Referente può segnare o togliere Personale'; end if;
  update profili set personale = p_personale where id = p_utente and (p_personale or not referente);
  if found then return; end if;
  if exists (select 1 from profili where id = p_utente) then
    raise exception 'È un Referente: resta Personale finché ha l''incarico';
  end if;
  raise exception 'Non è un Membro della Scuola';
end $$;

create function public.nomina_referente(p_utente uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not e_referente() then raise exception 'Solo un Referente può nominare altri Referenti'; end if;
  update profili set referente = true where id = p_utente and personale;
  if found then return; end if;
  if exists (select 1 from profili where id = p_utente) then
    raise exception 'Solo chi è Personale può diventare Referente';
  end if;
  raise exception 'Non è un Membro della Scuola';
end $$;

-- ─────────────────────────────────────────── RPC: ciclo di vita degli Annunci

-- L'Autore cambia Luogo e Quando finché la Proposta è Aperta: solo questi due campi, titolo e testo
-- restano bloccati. Il trigger luogo_quando_vuoti trasforma i valori vuoti in null ("da definire").
-- Messaggio d'errore distinto per l'Autore la cui Proposta non è più Aperta;
-- agli altri non si rivela lo stato della Proposta.
create function public.modifica_luogo_quando(p_annuncio uuid, p_luogo text, p_quando text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform serve_un_referente();
  update annunci set luogo = p_luogo, quando = p_quando
  where id = p_annuncio and tipo = 'proposta' and stato = 'aperto'
    and autore_id = auth.uid() and e_membro();
  if found then return; end if;
  if exists (select 1 from annunci where id = p_annuncio and tipo = 'proposta'
             and autore_id = auth.uid() and e_membro()) then
    raise exception 'La Proposta non è più aperta';
  end if;
  raise exception 'Solo l''Autore può modificare Luogo e Quando';
end $$;

create function public.concludi_proposta(
  p_annuncio uuid, p_racconto text, p_foto_confermate boolean default false
) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform serve_un_referente();
  update annunci set stato = 'concluso', racconto = nullif(trim(p_racconto), ''), chiuso_il = now(),
    foto_confermate_il = case when p_foto_confermate then now() end
  where id = p_annuncio and tipo = 'proposta' and stato = 'aperto'
    and autore_id = auth.uid() and e_membro();
  if not found then raise exception 'Solo l''Autore può concludere una Proposta aperta'; end if;
end $$;

create function public.segna_soddisfatta(p_annuncio uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform serve_un_referente();
  update annunci r set stato = 'soddisfatta', chiuso_il = now()
  where r.id = p_annuncio and r.tipo <> 'proposta' and r.stato = 'aperto' and e_membro()
    and (
      r.autore_id = auth.uid()
      or exists (select 1 from annunci p where p.id = r.proposta_id and p.autore_id = auth.uid())
    );
  if not found then
    raise exception 'Solo l''Autore della Richiesta o della Proposta collegata può segnarla Soddisfatta';
  end if;
end $$;

create function public.ritira_annuncio(p_annuncio uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update annunci set stato = 'ritirato', chiuso_il = now()
  where id = p_annuncio and stato = 'aperto' and e_membro()
    and (autore_id = auth.uid() or e_referente());
  if not found then raise exception 'Solo l''Autore o un Referente può ritirare un Annuncio aperto'; end if;
end $$;

-- ─────────────────────────────────────────── RPC: moderazione
-- p_nascosto = true nasconde, false mostra di nuovo.

create function public.nascondi_annuncio(p_annuncio uuid, p_nascosto boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update annunci set nascosto = p_nascosto where id = p_annuncio and e_referente();
  if not found then raise exception 'Solo un Referente può nascondere un Annuncio'; end if;
end $$;

create function public.nascondi_messaggio(p_messaggio bigint, p_nascosto boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update messaggi set nascosto = p_nascosto
  where id = p_messaggio and e_referente();
  if not found then raise exception 'Solo un Referente può nascondere un Messaggio'; end if;
end $$;

-- ─────────────────────────────────────────── RPC: Messaggi non letti

-- Segna la Conversazione come letta adesso dall'utente corrente. Serve poterla leggere.
create function public.segna_conversazione_letta(c uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not puo_leggere_conversazione(c) then
    raise exception 'Conversazione non disponibile';
  end if;
  insert into letture_conversazioni (conversazione_id, utente_id) values (c, auth.uid())
  on conflict (conversazione_id, utente_id) do update set letta_il = excluded.letta_il;
end $$;

-- I non letti dell'utente corrente, una riga per Conversazione con almeno un non letto.
-- annuncio_id: la Proposta (gruppo) o la Richiesta (privata), per il badge su schede e Dettagli;
-- adesione_id: per il badge accanto a ogni Conversazione privata.
--
-- È security invoker: conta solo le righe che conversazioni_select e messaggi_select lasciano vedere,
-- senza ricopiare qui la visibilità. Conta solo per chi partecipa: un Referente che legge una
-- Conversazione a cui non partecipa non riceve badge. I Messaggi Nascosti non contano mai,
-- nemmeno per i Referenti, che pure li vedono.
create function public.messaggi_non_letti()
returns table (conversazione_id uuid, annuncio_id uuid, adesione_id bigint, non_letti int)
language sql stable security invoker set search_path = public as $$
  select k.id, annuncio_della_conversazione(k.id), k.adesione_id, count(*)::int
  from conversazioni k
    join messaggi m on m.conversazione_id = k.id
    left join letture_conversazioni l on l.conversazione_id = k.id and l.utente_id = auth.uid()
  where partecipa_conversazione(k.id)
    and not m.nascosto
    and m.autore_id is distinct from auth.uid()
    and (l.letta_il is null or m.created_at > l.letta_il)
  group by k.id;
$$;

-- ─────────────────────────────────────────── Funzioni amministrative
-- Si eseguono solo dall'editor SQL di Supabase, mai dai client.

-- Configura la Scuola di questa installazione, o ne cambia nome e domini.
create function public.configura_scuola(p_nome text, p_domini text[]) returns void
language plpgsql security definer set search_path = public as $$
declare d text[];
begin
  select array_agg(distinct lower(trim(x)) order by lower(trim(x))) into d
  from unnest(p_domini) x where trim(x) <> '';
  if d is null then raise exception 'Serve almeno un dominio Google'; end if;
  insert into scuola (nome, domini) values (trim(p_nome), d)
  on conflict (unica) do update set nome = excluded.nome, domini = excluded.domini;
end $$;

-- Rende Personale e Referente chi ha quell'email Google (maiuscole e spazi ai lati non contano). Se non
-- ha ancora un profilo la nomina resta in attesa, e vale appena lo completa. Ripeterla non dà errore.
-- Dice com'è andata: un'email scritta male resterebbe in attesa per sempre.
create function public.nomina_referente_da_email(p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare v_email text := lower(trim(p_email));
begin
  if v_email is null or v_email not like '%_@_%' then raise exception 'Non è un''email: "%"', p_email; end if;
  update profili set personale = true, referente = true where v_email in (select email_google(id));
  if found then return 'Fatto: ora è Referente.'; end if;
  insert into nomine_in_attesa (email) values (v_email) on conflict do nothing;
  return format('In attesa: %s sarà Referente appena completa il profilo. Controlla che l''email sia giusta.', v_email);
end $$;

-- Ogni giorno (pianifica_lavori) elimina gli account non usati da oltre 12 mesi, Referenti compresi, con le
-- stesse regole dell'eliminazione volontaria, e quelli senza profilo creati da più di 7 giorni: di chi è
-- stato rifiutato o non ha finito di iscriversi, la cui email resterebbe qui per sempre. Tutti possono tornare.
create function public.elimina_account_inutilizzati(p_adesso timestamptz) returns void
language sql security definer set search_path = public as $$
  delete from auth.users a
  where exists (
    select 1 from profili p left join utilizzi u on u.utente_id = p.id
    where p.id = a.id and coalesce(u.il, p.created_at::date) < (p_adesso - interval '12 months')::date
  ) or (a.created_at < p_adesso - interval '7 days' and not exists (select 1 from profili where id = a.id));
$$;

create function public.annulla_nomina_referente(p_email text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from nomine_in_attesa where email = lower(trim(p_email));
  if not found then raise exception 'Nessuna nomina in attesa per %', trim(p_email); end if;
end $$;

-- ─────────────────────────────────────────── Foto dei Racconti (Storage)
-- Percorso: <annuncio_id>/<file>.webp — bucket privato, URL firmati.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('racconti', 'racconti', false, 2097152, array['image/webp'])
on conflict (id) do nothing;

-- L'Autore, dopo aver Concluso la Proposta confermando le foto; al massimo 5.
create function public.puo_caricare_foto(p_nome text) returns boolean
language sql stable security definer set search_path = public, storage as $$
  select exists (
    select 1 from annunci a
    where a.id::text = (storage.foldername(p_nome))[1]
      and a.tipo = 'proposta' and a.stato = 'concluso' and a.autore_id = auth.uid()
      and a.foto_confermate_il is not null
      and e_membro() and ha_referenti()
  )
  and (
    select count(*) from storage.objects o
    where o.bucket_id = 'racconti' and (storage.foldername(o.name))[1] = (storage.foldername(p_nome))[1]
  ) < 5;
$$;

create policy racconti_select on storage.objects for select to authenticated
  using (bucket_id = 'racconti' and public.puo_vedere_annuncio(((storage.foldername(name))[1])::uuid));
create policy racconti_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'racconti' and public.puo_caricare_foto(name));

-- ─────────────────────────────────────────── Privilegi sulle tabelle
-- I progetti Supabase recenti non concedono più privilegi automatici sulle tabelle di public:
-- senza questi GRANT il client riceve "permission denied" anche dove le policy RLS lo permettono.
-- Concediamo solo le operazioni che il client fa davvero; le regole fini restano nelle policy
-- e le transizioni di stato nelle funzioni security definer.

grant select on public.scuola, public.profili, public.annunci, public.adesioni, public.conversazioni,
                public.messaggi, public.letture_conversazioni to authenticated;

-- Ai Referenti non serve l'identificativo di Google.
grant select (id, nome, escluso_il) on public.esclusioni to authenticated;

-- Del profilo si cambiano solo nome e cognome: mai Personale e Referente, nemmeno i propri.
revoke update on public.profili from authenticated;
grant update (nome, cognome) on public.profili to authenticated;

grant insert on public.annunci to authenticated;
-- Solo queste colonne: chi ha aderito da un'altra Scuola lo scrive il server.
grant insert (annuncio_id, utente_id), delete on public.adesioni to authenticated;
-- Solo queste colonne: nascosto e created_at restano ai valori predefiniti.
grant insert (conversazione_id, autore_id, testo) on public.messaggi to authenticated;

-- ─────────────────────────────────────────── Privilegi sulle funzioni
-- Postgres lascia eseguire ogni funzione nuova a chiunque: qui si toglie e si concede per nome.
-- Una funzione aggiunta a questo schema va messa in uno degli elenchi.

-- Per utenti autenticati: RPC, helper usati dalle policy, trigger.
revoke execute on function
  public.motivo_account_rifiutato(), public.completa_profilo(text, text, date),
  public.accetta_termini(text), public.elimina_account(),
  public.rimuovi_membro(uuid), public.imposta_personale(uuid, boolean), public.nomina_referente(uuid),
  public.modifica_luogo_quando(uuid, text, text), public.concludi_proposta(uuid, text, boolean),
  public.segna_soddisfatta(uuid), public.ritira_annuncio(uuid),
  public.nascondi_annuncio(uuid, boolean), public.nascondi_messaggio(bigint, boolean),
  public.segna_conversazione_letta(uuid), public.messaggi_non_letti(),
  public.e_membro(), public.e_referente(),
  public.puo_vedere_annuncio(uuid), public.annuncio_della_conversazione(uuid),
  public.partecipa_conversazione(uuid),
  public.puo_leggere_conversazione(uuid), public.puo_scrivere_conversazione(uuid),
  public.tg_controlla_collegamento(), public.tg_autore_aderisce(),
  public.tg_chiudi_richieste_collegate(), public.tg_uscita_membro()
from public, anon;
grant execute on function
  public.motivo_account_rifiutato(), public.completa_profilo(text, text, date),
  public.accetta_termini(text), public.elimina_account(),
  public.rimuovi_membro(uuid), public.imposta_personale(uuid, boolean), public.nomina_referente(uuid),
  public.modifica_luogo_quando(uuid, text, text), public.concludi_proposta(uuid, text, boolean),
  public.segna_soddisfatta(uuid), public.ritira_annuncio(uuid),
  public.nascondi_annuncio(uuid, boolean), public.nascondi_messaggio(bigint, boolean),
  public.segna_conversazione_letta(uuid), public.messaggi_non_letti(),
  public.e_membro(), public.e_referente(),
  public.puo_vedere_annuncio(uuid), public.annuncio_della_conversazione(uuid),
  public.partecipa_conversazione(uuid),
  public.puo_leggere_conversazione(uuid), public.puo_scrivere_conversazione(uuid),
  public.tg_controlla_collegamento(), public.tg_autore_aderisce(),
  public.tg_chiudi_richieste_collegate(), public.tg_uscita_membro()
to authenticated;

revoke execute on function public.lascia_incarico(), public.riammetti_membro(bigint), public.registra_utilizzo() from public, anon;
grant execute on function public.lascia_incarico(), public.riammetti_membro(bigint), public.registra_utilizzo() to authenticated;

-- Nelle policy la valuta il client; dice solo ciò che ogni Membro vede già nell'elenco dei Membri.
revoke execute on function public.ha_referenti() from public, anon;
grant execute on function public.ha_referenti() to authenticated;

-- Amministrative o interne: nessun client.
revoke execute on function
  public.serve_un_referente(), public.ultimo_referente(uuid),
  public.domini_google(uuid), public.email_google(uuid), public.account_google(uuid), public.nome_abbreviato(text, text),
  public.configura_scuola(text, text[]), public.nomina_referente_da_email(text), public.annulla_nomina_referente(text),
  public.elimina_account_inutilizzati(timestamptz)
from public, anon, authenticated;

-- Solo trigger: non serve concederla a nessuno.
revoke execute on function public.tg_luogo_quando_vuoti() from public, anon;

-- Queste restano eseguibili da chiunque, senza rischi: una funzione trigger non si può chiamare
-- direttamente e puo_caricare_foto risponde sempre no a chi non ha fatto l'accesso.
--   tg_crea_conversazione_proposta, tg_crea_conversazione_adesione, tg_messaggio_testo, puo_caricare_foto
grant execute on function public.puo_caricare_foto(text) to authenticated;

-- ─────────────────────────────────────────── Realtime

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime
      add table public.annunci, public.adesioni, public.profili, public.messaggi;
  end if;
end $$;
