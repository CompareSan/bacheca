-- Condividere un Annuncio con le altre Scuole della Federazione (ADR 0004): la domanda dell'Autore,
-- la risposta di un Referente, l'interruzione.

create type public.stato_condivisione as enum ('in_attesa', 'approvata', 'rifiutata', 'annullata', 'interrotta');

-- Una riga per domanda, e le vecchie restano: così resta scritto chi ha approvato.
-- Un Annuncio è Condiviso quando ha una riga 'approvata'.
create table public.condivisioni (
  id bigint generated always as identity primary key,
  annuncio_id uuid not null references public.annunci (id) on delete cascade,
  stato public.stato_condivisione not null default 'in_attesa',
  chiesta_il timestamptz not null default now(),
  -- Il Referente che ha risposto. null con decisa_il compilata = "Utente rimosso".
  decisa_da uuid references public.profili (id) on delete set null,
  decisa_il timestamptz,
  motivo text check (char_length(motivo) between 1 and 300),
  -- Quando la domanda è stata annullata o la condivisione interrotta.
  chiusa_il timestamptz,
  constraint decisa_coerente check ((stato in ('approvata', 'rifiutata', 'interrotta')) = (decisa_il is not null)),
  constraint motivo_solo_rifiutate check ((stato = 'rifiutata') = (motivo is not null)),
  constraint chiusa_coerente check ((stato in ('annullata', 'interrotta')) = (chiusa_il is not null))
);
create index condivisioni_annuncio_idx on public.condivisioni (annuncio_id);
create index condivisioni_decisa_da_idx on public.condivisioni (decisa_da);
create unique index condivisioni_una_in_corso_idx on public.condivisioni (annuncio_id)
  where stato in ('in_attesa', 'approvata');

alter table public.condivisioni enable row level security;

-- Le domande e i motivi dei rifiuti li leggono solo l'Autore e i Referenti. Che un Annuncio è Condiviso
-- lo sanno tutti i Membri; vedono anche le interruzioni, altrimenti Realtime non le comunicherebbe.
create policy condivisioni_select on public.condivisioni for select to authenticated
  using (
    public.puo_vedere_annuncio(annuncio_id)
    and (
      stato in ('approvata', 'interrotta')
      or (select public.e_referente())
      or exists (select 1 from public.annunci a where a.id = annuncio_id and a.autore_id = auth.uid())
    )
  );
grant select on public.condivisioni to authenticated;
-- Si scrive solo con le funzioni qui sotto.

-- ─────────────────────────────────────────── Fine della condivisione

-- Interrompe la condivisione di un Annuncio o ne annulla la domanda in attesa. Se è una Proposta vale
-- anche per le sue Richieste, che non possono essere Condivise senza di lei.
create function public.chiudi_condivisione(p_annuncio uuid) returns void
language sql security definer set search_path = '' as $$
  update public.condivisioni
  set stato = case stato when 'in_attesa' then 'annullata' else 'interrotta' end::public.stato_condivisione,
    chiusa_il = now()
  where stato in ('in_attesa', 'approvata')
    and annuncio_id in (select id from public.annunci where id = p_annuncio or proposta_id = p_annuncio);
$$;

-- Si condividono solo Annunci Aperti e non Nascosti, comunque smettano di esserlo.
create function public.tg_chiudi_condivisione() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.chiudi_condivisione(new.id);
  return new;
end $$;
create trigger chiudi_condivisione after update of stato, nascosto on public.annunci
  for each row when (new.stato <> 'aperto' or new.nascosto)
  execute function public.tg_chiudi_condivisione();

-- ─────────────────────────────────────────── RPC

create function public.chiedi_condivisione(p_annuncio uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.annunci;
begin
  -- Bloccate fino alla fine, prima la Proposta e poi la Richiesta: nel frattempo nessuna delle due può
  -- chiudersi, essere Nascosta o smettere di essere Condivisa.
  perform 1 from public.annunci
  where id = p_annuncio or id = (select proposta_id from public.annunci where id = p_annuncio)
  order by proposta_id nulls first for update;

  select * into a from public.annunci where id = p_annuncio and autore_id = auth.uid() and public.e_membro();
  if not found then raise exception 'Solo l''Autore può chiedere di condividere un Annuncio'; end if;
  if not public.nella_federazione() then raise exception 'La Scuola non fa parte della Federazione'; end if;
  if a.stato <> 'aperto' or a.nascosto then
    raise exception 'Si possono condividere solo Annunci Aperti e non Nascosti';
  end if;
  if a.proposta_id is not null and not exists (
    select 1 from public.condivisioni where annuncio_id = a.proposta_id and stato = 'approvata'
  ) then
    raise exception 'Per condividere questa Richiesta deve prima essere Condivisa la sua Proposta';
  end if;
  insert into public.condivisioni (annuncio_id) values (p_annuncio)
  on conflict (annuncio_id) where stato in ('in_attesa', 'approvata') do nothing;
  if not found then raise exception 'Hai già chiesto di condividere questo Annuncio'; end if;
end $$;

-- L'Autore ritira una domanda a cui nessuno ha ancora risposto. Se intanto è stata approvata dà errore:
-- l'Autore deve sapere che l'Annuncio è Condiviso.
create function public.annulla_condivisione(p_annuncio uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.condivisioni c set stato = 'annullata', chiusa_il = now()
  from public.annunci a
  where c.annuncio_id = p_annuncio and c.stato = 'in_attesa'
    and a.id = c.annuncio_id and a.autore_id = auth.uid() and public.e_membro();
  if not found then raise exception 'Non c''è una tua domanda in attesa per questo Annuncio'; end if;
end $$;

-- Chi risponde indica la domanda, non l'Annuncio: così non risponde a una domanda diversa da quella letta.
create function public.approva_condivisione(p_condivisione bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.e_referente() then raise exception 'Solo un Referente può approvare una condivisione'; end if;
  if not public.nella_federazione() then raise exception 'La Scuola non fa parte della Federazione'; end if;
  update public.condivisioni set stato = 'approvata', decisa_da = auth.uid(), decisa_il = now()
  where id = p_condivisione and stato = 'in_attesa';
  if not found then raise exception 'Questa domanda non è più in attesa'; end if;
end $$;

create function public.rifiuta_condivisione(p_condivisione bigint, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare m text := coalesce(btrim(p_motivo, E' \t\n\r' || chr(160)), '');
begin
  if not public.e_referente() then raise exception 'Solo un Referente può rifiutare una condivisione'; end if;
  if m = '' then raise exception 'Scrivi il motivo del rifiuto'; end if;
  if char_length(m) > 300 then raise exception 'Il motivo può avere al massimo 300 caratteri'; end if;
  update public.condivisioni set stato = 'rifiutata', motivo = m, decisa_da = auth.uid(), decisa_il = now()
  where id = p_condivisione and stato = 'in_attesa';
  if not found then raise exception 'Questa domanda non è più in attesa'; end if;
end $$;

create function public.interrompi_condivisione(p_annuncio uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- Il blocco fa aspettare chi sta chiedendo di condividere una Richiesta di questa Proposta.
  perform 1 from public.annunci
  where id = p_annuncio and public.e_membro() and (autore_id = auth.uid() or public.e_referente())
  for update;
  if not found then raise exception 'Solo l''Autore o un Referente può interrompere la condivisione'; end if;
  if not exists (select 1 from public.condivisioni where annuncio_id = p_annuncio and stato = 'approvata') then
    raise exception 'Questo Annuncio non è Condiviso';
  end if;
  perform public.chiudi_condivisione(p_annuncio);
end $$;

-- ─────────────────────────────────────────── Privilegi sulle funzioni

revoke execute on function
  public.chiudi_condivisione(uuid), public.tg_chiudi_condivisione(),
  public.chiedi_condivisione(uuid), public.annulla_condivisione(uuid),
  public.approva_condivisione(bigint), public.rifiuta_condivisione(bigint, text),
  public.interrompi_condivisione(uuid)
from public, anon, authenticated;
grant execute on function
  public.chiedi_condivisione(uuid), public.annulla_condivisione(uuid),
  public.approva_condivisione(bigint), public.rifiuta_condivisione(bigint, text),
  public.interrompi_condivisione(uuid)
to authenticated;

-- ─────────────────────────────────────────── Realtime

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.condivisioni;
  end if;
end $$;
