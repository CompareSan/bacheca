# Le Scuole installano versioni pubblicate, non il codice

Una Scuola non scarica più il repository: installa e aggiorna **versioni numerate**, pubblicate dall'associazione con una release su GitHub. Una versione è un pacchetto di container in un registro (`ghcr.io/comparesan/bacheca`) con tre parti: `web` e `server`, già costruite e uguali per tutte le Scuole, e un pacchetto con i file che stanno sul server (`bacheca`, `compose.yml`, migration, script di backup). Sul server bastano Docker e pochi comandi di sistema: niente git, account GitHub o costruzione.

Così ciò che arriva su `main` non raggiunge le Scuole finché non lo si decide. La versione diventa quella che le Scuole ricevono (`latest`) solo dopo che i test sono passati e che è stata installata davvero, da zero, nella stessa forma in cui la riceveranno.

Per i server Windows c'è un installatore, `windows/Installa-Bacheca.cmd`, che crea una macchina virtuale Ubuntu con Hyper-V e ci installa la stessa versione. I componenti sono immagini Linux: farli girare direttamente su Windows vorrebbe dire riscriverli.

## Considered Options

- **Il repository con git**, com'era: ogni Scuola riceve qualunque cosa sia su `main`, serve un accesso al codice, e il sito si costruisce sul server.
- **Un archivio da scaricare**, senza registro: servirebbe un secondo posto pubblico oltre a quello delle immagini, da tenere allineato.
- **WSL per Windows**: Microsoft lo indica per lo sviluppo e le prove, non per un servizio sempre acceso.

## Consequences

- **Il pacchetto deve essere pubblico**, altrimenti servirebbe dare una credenziale a ogni Scuola. Con la prima versione diventa pubblico anche il repository, dopo un controllo della sua storia e con una licenza: così le Scuole e i loro DPO possono leggere tutto il codice. Il pacchetto non contiene segreti: chiavi e password nascono sul server di ogni Scuola. Su GitHub un pacchetto reso pubblico non può tornare privato.
- La chiave pubblica di ogni Scuola non è più dentro il sito costruito: la serve Caddy in `/configurazione.js`, dal `.env`.
- Una versione pubblicata non si cambia: per correggerla se ne pubblica un'altra.
- Chi sviluppa continua a usare una copia con git: `./bacheca` riconosce la differenza dal file `.versione`, che c'è solo nelle versioni pubblicate.
- La macchina virtuale su Windows si aggiorna da sola per la sicurezza di Ubuntu. La bacheca no: la versione nuova si installa quando lo decide la Scuola.
