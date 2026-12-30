---
status: amended by ADR-0005, ADR-0006
---

# Un'installazione per ogni Scuola

_Da [ADR 0005](0005-tutto-sul-server-della-scuola.md) l'installazione sta su un server della Scuola: non valgono più gli account cloud, il piano Supabase a pagamento e l'esclusione del pacchetto da installare. Da [ADR 0006](0006-email-e-password-sul-server.md) si entra con email e password date dalla Scuola, non con il suo account Google o Microsoft. Il resto vale._

La bacheca si rivolge alle scuole superiori. Ogni Scuola ha una propria installazione, con account Supabase e hosting intestati a lei, e contiene una sola bacheca. L'abbiamo scelto perché ogni Scuola possieda e controlli i propri dati, compresi quelli dei minorenni, e si governi da sola. Sostituisce l'[ADR 0001](0001-multi-comunita.md), che metteva più Comunità nello stesso database; la Comunità diventa la Scuola.

## Considered Options

- **Una piattaforma unica gestita dall'associazione**, con uno spazio per Scuola: molto più semplice ed economica da costruire e mantenere, ma i dati di tutte le Scuole starebbero presso l'associazione.
- **Un pacchetto da installare su una macchina della Scuola**: scartato perché richiede di mantenere un server. Gli account cloud danno alla Scuola il controllo senza quel lavoro.

## Consequences

- L'associazione non può correggere, aggiornare o ripristinare le installazioni. Pubblica le versioni e una procedura guidata di installazione; ogni Scuola le applica.
- Ogni Scuola ha bisogno di un piano Supabase a pagamento: i progetti gratuiti vanno in pausa dopo circa una settimana di inattività e non hanno backup automatici. Serve quindi un budget per Scuola.
- Si entra con l'account della Scuola (prima Google Workspace, poi Microsoft 365 quando servirà). Spariscono i link d'invito e l'Abilitazione.
- La Scuola aderisce come istituzione, tramite il dirigente scolastico, che nomina il primo Referente. I Referenti sono solo personale scolastico, perché leggono le Conversazioni dei minorenni.
- Non c'è successione automatica: l'ultimo Referente non può lasciare l'incarico senza nominarne un altro. Se il suo account sparisce, la bacheca è in sola lettura finché il dirigente non ne fa nominare uno dall'amministrazione dell'installazione.
- Resta il limite dei 14 anni, che esclude per qualche mese una parte delle prime classi. Va verificato con il DPO della prima Scuola, insieme ai ruoli privacy: i documenti legali attuali considerano l'associazione unica titolare e non valgono per le Scuole.
- Il pilota con un gruppo dell'associazione è annullato prima del lancio. La versione con le Comunità resta sul branch `pilota` solo come riferimento, e i suoi dati non vengono migrati. I primi utenti veri saranno quelli di una Scuola.
