# 123 We Start

Bacheca di una Scuola: proporre idee e club, cercare esperti, chiedere materiali e raccontare i progetti conclusi. Ogni installazione contiene una sola Scuola ([ADR 0003](docs/adr/0003-una-installazione-per-scuola.md)).

- Vocabolario del dominio: [GLOSSARY.md](GLOSSARY.md)
- Decisioni architetturali: [docs/adr/](docs/adr/)
- Configurazione della Scuola, gestione, backup e ripristino: [docs/runbook.md](docs/runbook.md)

## Struttura

| Cartella | Cosa contiene |
|---|---|
| `supabase/migrations/` | Schema, regole di permesso (RLS) e RPC del ciclo di vita: **qui vivono le regole del dominio** |
| `supabase/functions/_shared/` | La logica degli scambi con le altre Scuole, senza dipendenze dall'ambiente |
| `server/` | Il server Node che la espone |
| `compose.yml`, `docker/` | I servizi che compongono la bacheca, e la loro configurazione |
| `bacheca` | Il comando per installare, controllare, aggiornare, salvare e ripristinare |
| `supabase/seed.sql` | Scuola demo per lo sviluppo locale |
| `tests/` | Test delle regole contro Postgres reale (PGlite), senza Docker |
| `scripts/federazione/` | Strumento dell'associazione per l'elenco delle Scuole (`npm run federazione`) |
| `src/` | Frontend Vite + TypeScript, senza framework. Lo stile viene dal prototipo originale |

## Installare la bacheca di una Scuola

Serve un server Linux con Docker, o un Windows con Hyper-V, e un indirizzo con HTTPS ([ADR 0005](docs/adr/0005-tutto-sul-server-della-scuola.md)). Il database è Postgres, sullo stesso server. Si entra con email e password: gli account li crea la Scuola ([ADR 0006](docs/adr/0006-email-e-password-sul-server.md)).

```bash
sudo docker run --rm -v /opt/bacheca:/bacheca ghcr.io/comparesan/bacheca
cd /opt/bacheca
sudo ./bacheca installa
```

Le Scuole ricevono versioni pubblicate, non ciò che è su `main` ([ADR 0007](docs/adr/0007-versioni-pubblicate.md)). Su Windows si usa `windows/Installa-Bacheca.cmd`. Requisiti e passi: [docs/runbook.md](docs/runbook.md), sezioni 1 e 2; come si pubblica una versione: sezione 6. Prima di far entrare studenti veri vanno rivisti con il DPO i documenti in `docs/legal/`.

## Sviluppo

```bash
npm install
npm test            # regole del dominio (RLS, ciclo di vita, foto), senza Docker
npm run typecheck
tests/installazione.sh   # con Docker: installa, aggiorna e torna indietro davvero
```

Per usare la bacheca serve un'installazione sul proprio computer, da questa cartella (le immagini si costruiscono qui):

1. `./bacheca installa`, con indirizzo `http://localhost`. L'email del primo Referente lasciala vuota se vuoi la Scuola demo.
2. Carica la Scuola demo, solo in locale: `./bacheca sql < supabase/seed.sql`. Entri con `giulia@demo.local`, password `prova-bacheca`: è una Referente. Le altre persone sono nel file, con la stessa password.
3. `npm run dev` e apri `http://localhost:5173`: Vite serve il codice che stai modificando e inoltra le API all'installazione. Dopo una modifica a migration o server: `./bacheca avvia`.

Per diventare Referente con un'altra email: `./bacheca referente nome@esempio.it`, che scrive anche la password provvisoria.

Per ricominciare da un database vuoto: `docker compose down --volumes`, che cancella **tutti** i dati di quell'installazione, poi `./bacheca avvia`.

## Licenza

Copyright © 2026 gli autori di 123 We Start. Il codice si può usare, modificare e distribuire secondo la [EUPL 1.2](LICENSE), che ha un [testo ufficiale in italiano](https://eur-lex.europa.eu/legal-content/IT/TXT/?uri=CELEX:32017D0863) con lo stesso valore. I due loghi in `public/` non sono compresi: chi distribuisce una versione propria li sostituisce.
