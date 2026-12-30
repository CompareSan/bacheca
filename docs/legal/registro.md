# Registro delle attività di trattamento

_Art. 30 GDPR, secondo il modello semplificato del Garante. Bozza 0.1 per la revisione dell'associazione. Non contiene dati personali._

**Titolare:** 123 We Start ODV, Via Aristide Gabelli 39, 00135 Roma, C.F. 97848510588, we@123westart.com.
**Rappresentante legale:** il/la presidente, Carolina Goretti.
**DPO:** non nominato, perché non è obbligatorio (art. 37).
**Responsabile della tenuta:** il/la presidente. Lo sviluppatore volontario lo aggiorna.
**Ultimo aggiornamento:** 20 novembre 2026.

## Misure di sicurezza comuni a tutti i trattamenti

- La bacheca è accessibile solo con un account Google.
- Ogni Comunità è chiusa, con accesso su invito.
- Le regole di accesso stanno nel database (Row Level Security): ognuno vede solo le proprie Comunità.
- Le foto stanno in un bucket privato e si vedono solo con URL firmati che scadono dopo 1 ora.
- Tutto il traffico passa su HTTPS.
- Solo lo sviluppatore ha accesso amministrativo, con l'autenticazione a due fattori sugli account dei fornitori.
- Le copie di sicurezza sono cifrate.
- Il registro delle violazioni e delle richieste è tenuto come issue private, senza dati personali.

## Fornitori (responsabili del trattamento, art. 28)

| Fornitore | Ruolo | Garanzie |
|---|---|---|
| Supabase Pte. Ltd. (Singapore) | Database, autenticazione e foto. Regione Irlanda (UE). | DPA incluso nei termini. SCC per l'accesso da Singapore e dagli USA. |
| Cloudflare, Inc. (USA) | Pubblica il sito (Pages) | DPA nel Self-Serve Agreement. DPF e SCC. |
| GitHub, Inc. (USA) | Conserva le copie di sicurezza cifrate ed esegue il job di backup | DPA di GitHub. DPF e SCC. Vede solo dati cifrati. |

Google (accesso con Google) è un **titolare autonomo**, non un responsabile.

## Trattamenti

| # | Trattamento | Finalità | Base giuridica | Interessati | Dati | Destinatari | Trasferimenti extra UE | Conservazione |
|---|---|---|---|---|---|---|---|---|
| 1 | Account Utente | Accesso alla bacheca, conferma dell'età e accettazione delle condizioni | Legittimo interesse (art. 6.1.f); vedi la valutazione nella DPIA | Utenti dai 14 anni in su, inclusi minorenni | Nome, email, foto e identificativo Google; nome e cognome indicati nel profilo; momento della conferma dei 14 anni; versione e momento dell'accettazione delle condizioni | Supabase | Singapore e USA (SCC) | Fino all'eliminazione dell'account |
| 2 | Comunità e bacheca | Organizzare le attività: Annunci, Adesioni, Racconti | Legittimo interesse | Utenti | Appartenenza alle Comunità e ruolo; testi degli Annunci, Adesioni, Racconti | Membri della stessa Comunità; Supabase; Cloudflare | Singapore e USA (SCC, DPF) | Fino all'eliminazione dell'account. Poi i contenuti chiusi restano senza nome ("Utente rimosso") e quelli aperti vengono ritirati |
| 3 | Conversazioni | Coordinarsi su un Annuncio | Legittimo interesse | Utenti | Messaggi, stato di lettura | Partecipanti alla Conversazione; Referenti; Supabase | Come sopra | Come il trattamento 2 |
| 4 | Foto dei Racconti | Raccontare i progetti conclusi | Legittimo interesse per la pubblicazione nella bacheca chiusa; consenso delle persone ritratte (art. 96 L. 633/1941), raccolto dall'Autore | Utenti e persone ritratte (solo maggiorenni riconoscibili) | Immagini | Membri della Comunità; Supabase (CDN) | Possibile cache della CDN fuori dall'UE (SCC) | Come il trattamento 2; rimozione su richiesta di chi è ritratto |
| 5 | Moderazione | Far rispettare le regole della bacheca | Legittimo interesse | Utenti | Stato Nascosto, rimozioni, segnalazioni ai volontari (issue `moderazione` senza dati personali) | Referenti; sviluppatore | — | Per la durata della Comunità |
| 6 | Copie di sicurezza | Ripristino in caso di guasto | Legittimo interesse | Come i trattamenti 1–4 | Copia cifrata del database e delle foto | GitHub (solo dati cifrati) | USA (DPF, SCC), ma solo dati cifrati | 90 giorni |
| 7 | Richieste degli interessati e violazioni | Rispondere agli interessati; adempiere agli artt. 33–34 | Obbligo legale (art. 6.1.c) | Chi fa una richiesta; persone coinvolte in una violazione | Email della richiesta; contenuto della richiesta (le issue non contengono dati personali) | Presidente; sviluppatore; Garante, se si notifica | — | 5 anni |
| 8 | Registri tecnici | Sicurezza e funzionamento del servizio | Legittimo interesse | Utenti | IP, dati di accesso | Supabase; Cloudflare | Come sopra | Secondo i fornitori (pochi giorni) |
