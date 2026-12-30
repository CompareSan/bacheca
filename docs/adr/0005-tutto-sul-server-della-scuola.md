---
status: amended by ADR-0006
---

# Tutto sul server della Scuola, con Docker Compose

_Da [ADR 0006](0006-email-e-password-sul-server.md) Google non serve più: si entra con email e password conservate sul server. Il resto vale._

Ogni Scuola installa la bacheca su un proprio server: sito, database, accesso, foto e backup girano lì con Docker Compose. Non servono più account Supabase, Cloudflare o GitHub Actions. Resta la regola dell'[ADR 0003](0003-una-installazione-per-scuola.md), un'installazione per ogni Scuola; cambia dove sta, e cade la scelta degli account cloud. Il database resta Postgres, con i componenti open source di Supabase scelti nell'[ADR 0002](0002-supabase-backend.md), ospitati da noi invece che da loro.

L'abbiamo scelto perché i dati dei minorenni restino nella Scuola, senza fornitori esterni e senza un canone per Scuola. Il lavoro di mantenere un server, che nell'ADR 0003 aveva fatto scartare questa strada, lo riduce un comando solo (`./bacheca`) per installare, controllare, aggiornare, salvare e ripristinare.

## Considered Options

- **SQLite**: un file solo e nessun servizio in più, ma le regole del dominio (chi vede cosa, ciclo di vita, Federazione) sono policy RLS, funzioni e trigger di Postgres, e gli aggiornamenti immediati leggono il suo registro delle modifiche. Andrebbero riscritte tutte in un backend nuovo, con i loro test.
- **Postgres con un backend nostro** al posto dei componenti di Supabase: meno contenitori, ma bisognerebbe riscrivere accesso con Google, API, foto e aggiornamenti immediati, cioè la parte più delicata per la sicurezza.
- **La distribuzione completa di Supabase**: porta anche pannello, log, pooler e trasformazione delle immagini, che non usiamo. Prendiamo solo i cinque servizi che servono.

## Consequences

- **Google resta**: si entra con l'account Workspace della Scuola, ed è quello che dice chi ne fa parte. Il server deve raggiungere Google, e serve un indirizzo con un dominio vero e HTTPS. Una Scuola senza Google Workspace non può usare la bacheca, come prima.
- **La Scuola gestisce un server**: sistema operativo, spazio, copie dei backup fuori dalla macchina. Serve una persona che se ne occupi, e una che la sostituisca.
- **Un server nella scuola non è esente dalle regole ACN** per le amministrazioni pubbliche: va verificato con il DPO della prima Scuola.
- La Federazione richiede che il server sia raggiungibile da Internet. Una bacheca solo interna funziona, ma da sola.
- Il codice che parla con le altre Scuole non gira più in Edge Functions ma in un piccolo server Node. I percorsi (`/functions/v1/…`) restano gli stessi, perché fanno parte del protocollo tra Scuole ([ADR 0004](0004-federazione-tra-scuole.md)).
- Il backup è una copia fisica del database: semplice e completa, ma si ripristina solo sulla stessa versione maggiore di Postgres. Il passaggio alla successiva andrà preparato da noi.
- Le versioni dei componenti sono fissate in `compose.yml`. Seguire i loro avvisi di sicurezza e pubblicare gli aggiornamenti tocca all'associazione.
