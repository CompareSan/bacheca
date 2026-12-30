-- Scuola demo SOLO per sviluppo locale (README.md). Mai in produzione.
-- Le sue persone hanno tutte la stessa password, scritta qui e nel README: prova-bacheca.

do $$
declare
  u record;
  ids uuid[] := '{}';
  p_libro uuid; p_musica uuid; p_orto uuid; p_italia uuid; p_fiori uuid; p_fisa uuid; a uuid;
  s_demo uuid := gen_random_uuid(); s_altra uuid := gen_random_uuid(); p_robot uuid := gen_random_uuid();
begin
  if exists (select 1 from public.profili) then raise exception 'Qui c''è già qualcuno: la Scuola demo va in una bacheca vuota'; end if;
  for u in select * from (values
    ('Giulia', 'Ferri'), ('Marco', 'De Santis'), ('Sara', 'Colombo'),
    ('Luca', 'Moretti'), ('Noemi', 'Gallo'), ('Davide', 'Riva')
  ) as t(nome, cognome) loop
    perform public.crea_account(lower(u.nome) || '@demo.local', '', '');
    select id into strict a from auth.users where email = lower(u.nome) || '@demo.local';
    update auth.users set encrypted_password = extensions.crypt('prova-bacheca', extensions.gen_salt('bf', 6)) where id = a;
    update public.accessi set provvisoria = false where utente_id = a;
    insert into public.profili (id, nome, cognome) values (a, u.nome, u.cognome);
    ids := ids || a;
  end loop;

  perform public.configura_scuola('Scuola demo');
  -- Giulia è Personale e Referente, Marco solo Personale; gli altri sono studenti.
  perform public.nomina_referente_da_email('giulia@demo.local');
  update public.profili set personale = true where id = ids[2];

  insert into public.annunci (tipo, titolo, testo, autore_id) values
    ('proposta', 'Il club del libro', 'Ogni due settimane scegliamo un libro e ne parliamo insieme, in sede o al parco.', ids[1]) returning id into p_libro;
  insert into public.annunci (tipo, titolo, testo, autore_id) values
    ('proposta', 'Club: riflessioni sulla musica', 'Ognuno porta una canzone che ama e racconta perché. Poi la ascoltiamo e ne parliamo.', ids[5]) returning id into p_musica;
  insert into public.annunci (tipo, titolo, testo, autore_id) values
    ('proposta', 'L''orto della scuola', 'Trasformiamo l''aiuola del cortile in un orto da curare insieme: semina in primavera, raccolto a giugno.', ids[6]) returning id into p_orto;
  insert into public.annunci (tipo, titolo, testo, autore_id) values
    ('proposta', 'Alla scoperta del quartiere', 'Alla scoperta dei luoghi del nostro quartiere e della loro storia, con mappe e foto da condividere.', ids[2]) returning id into p_italia;
  insert into public.annunci (tipo, titolo, testo, autore_id) values
    ('proposta', 'Come crescere i propri animali domestici', 'Incontri per imparare a prendersi cura di cani, gatti, conigli e tartarughe.', ids[3]);

  insert into public.annunci (tipo, titolo, testo, autore_id, proposta_id) values
    ('esperto', 'Cerchiamo uno storico o un geologo', 'Per raccontarci la storia e le rocce del quartiere.', ids[2], p_italia),
    ('esperto', 'Cerchiamo un agronomo', 'Qualcuno che ci insegni cosa piantare e come curare l''orto della scuola.', ids[6], p_orto),
    ('esperto', 'Un musicista per il club della musica', 'Ci piacerebbe che qualcuno ci spiegasse come nasce una canzone.', ids[5], p_musica),
    ('materiale', 'Libri per il club del libro', 'Romanzi e fumetti che non leggete più: diventano la biblioteca del club.', ids[1], p_libro),
    ('materiale', 'Attrezzi per il lavoro nell''orto', 'Zappe, rastrelli, annaffiatoi, guanti e semi.', ids[6], p_orto),
    ('materiale', 'Terriccio e vasi', 'Per far crescere le piantine prima di spostarle nell''orto.', ids[4], p_orto);

  insert into public.annunci (tipo, titolo, testo, autore_id) values
    ('proposta', 'Fiori di carta per la sede', 'Laboratorio di fiori di carta crespa.', ids[3]) returning id into p_fiori;
  insert into public.annunci (tipo, titolo, testo, autore_id) values
    ('proposta', 'Libro a fisarmonica di poesie', 'Una poesia e una stampa a testa.', ids[2]) returning id into p_fisa;

  insert into public.adesioni (annuncio_id, utente_id) values
    (p_libro, ids[2]), (p_libro, ids[3]), (p_libro, ids[4]),
    (p_musica, ids[1]), (p_orto, ids[3]), (p_orto, ids[4]),
    (p_fiori, ids[1]), (p_fiori, ids[4]), (p_fiori, ids[5]), (p_fiori, ids[6]),
    (p_fisa, ids[1]), (p_fisa, ids[3]), (p_fisa, ids[5]);

  update public.annunci set stato = 'concluso', chiuso_il = now(),
    racconto = 'Abbiamo riempito gli scaffali della sede di fiori di carta colorata. Ogni visitatore può portarne via uno.'
  where id = p_fiori;
  update public.annunci set stato = 'concluso', chiuso_il = now(),
    racconto = 'Ognuno ha scritto una poesia e stampato una figura: le abbiamo rilegate in un unico libro a fisarmonica, esposto in sede.'
  where id = p_fisa;

  -- La Scuola demo è in una Federazione finta, con una Copia per tipo: le altre Scuole non esistono.
  perform public.salva_elenco(jsonb_build_object('numero', 1, 'scuole', jsonb_build_array(
    jsonb_build_object('id', s_demo, 'nome', 'Scuola demo', 'indirizzo', 'https://demo.invalid', 'chiave', 'demo', 'stato', 'ammessa', 'sospensioni', 0),
    jsonb_build_object('id', s_altra, 'nome', 'Liceo di prova', 'indirizzo', 'https://prova.invalid', 'chiave', 'prova', 'stato', 'ammessa', 'sospensioni', 0)
  ))::text, s_demo, now());
  perform public.sostituisci_copie(s_altra, jsonb_build_array(
    jsonb_build_object('id', p_robot, 'tipo', 'proposta', 'titolo', 'Club di robotica', 'testo', 'Costruiamo un robot che segue una linea.',
      'luogo', 'Laboratorio', 'quando', 'ogni giovedì 15–17', 'autore', 'Elena V.', 'personale', true, 'adesioni', 5),
    jsonb_build_object('id', gen_random_uuid(), 'tipo', 'esperto', 'titolo', 'Cerchiamo chi sa programmare', 'testo', '',
      'autore', 'Pietro S.', 'personale', false, 'adesioni', 0, 'proposta', p_robot),
    jsonb_build_object('id', gen_random_uuid(), 'tipo', 'materiale', 'titolo', 'Motorini elettrici', 'testo', 'Anche usati.',
      'autore', 'Pietro S.', 'personale', false, 'adesioni', 1, 'proposta', p_robot)
  ), now());
end $$;
