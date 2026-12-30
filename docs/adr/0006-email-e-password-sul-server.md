# Email e password sul server della Scuola, senza Google

Si entra con email e password, conservate sul server della Scuola. Google esce del tutto: con l'[ADR 0005](0005-tutto-sul-server-della-scuola.md) era rimasto l'unico servizio esterno. Una Scuola non ha più bisogno di Google Workspace, di un client OAuth, né di un server che raggiunga Google.

Google diceva anche **chi fa parte della Scuola**, con il dominio dell'account. Ora lo dice la Scuola: nessuno si iscrive da solo, e avere un account vuol dire che un Referente ha aggiunto quella persona. Il server crea una password provvisoria, il Referente la consegna, e chi la riceve ne sceglie una propria prima di vedere la bacheca. Il primo Referente lo crea chi gestisce il server.

## Considered Options

- **Iscrizione libera con approvazione di un Referente**: meno lavoro all'inizio, ma chiunque raggiunga il sito potrebbe scrivere nome ed email di un altro, e il Referente dovrebbe indovinare chi è.
- **Iscrizione aperta alle email del dominio della Scuola**: funziona solo se si verifica l'email, quindi serve un server di posta da configurare e mantenere. Per lo stesso motivo non c'è il recupero della password via email: ne dà una nuova un Referente.
- **Un accesso scritto da noi al posto di Supabase Auth**: sessioni e rinnovi sono la parte in cui è più facile sbagliare. Auth resta per quelli; gli account e le password li scrivono invece le nostre funzioni nel database, dove stanno già le altre regole.

## Consequences

- **I Referenti hanno più lavoro**: aggiungono le persone, anche una classe intera incollata da un foglio di calcolo, e rifanno le password dimenticate. Chi se ne va dalla Scuola va rimosso a mano: prima ci pensava la chiusura del suo account Google. Resta l'eliminazione dopo 12 mesi senza uso.
- **Un Referente che rifà una password può entrare al posto di quella persona** finché lei non la cambia. Per questo la password di un altro Referente la rifà solo chi gestisce il server.
- L'email è solo un nome con cui entrare: non la verifichiamo e non mandiamo niente. Chi la scrive risponde che sia giusta.
- **Le password sono un dato in più da proteggere.** Il database conserva solo gli hash bcrypt, che finiscono anche nei backup cifrati. In una violazione vanno considerate esposte. Non c'è un secondo fattore.
- Dopo 30 password sbagliate in un'ora un account aspetta la fine dell'ora. Qualcuno può farlo apposta a un altro: chi è già entrato resta dentro, e una password provvisoria nuova sblocca. Non limitiamo per indirizzo, perché una Scuola esce su Internet da uno solo.
- Scriviamo direttamente nelle tabelle di Supabase Auth. A ogni aggiornamento della sua versione va provato l'accesso, dalla creazione dell'account in poi.
- Del servizio di accesso il sito espone solo entrare, uscire e sapere chi si è (`docker/web/comune.caddy`): se si aprisse il resto, si potrebbe cambiare email o password senza passare dalle nostre regole.
- Non vale più l'accesso con l'account della Scuola dell'[ADR 0003](0003-una-installazione-per-scuola.md), né quello con Google dell'[ADR 0002](0002-supabase-backend.md).
