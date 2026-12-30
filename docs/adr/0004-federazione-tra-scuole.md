# Federazione tra Scuole con un protocollo nostro

Le Scuole, che hanno installazioni separate ([ADR 0003](0003-una-installazione-per-scuola.md)), si collegano in una Federazione per scambiarsi gli Annunci Condivisi. I server si parlano direttamente con un protocollo nostro, e ne fanno parte solo le Scuole in un elenco tenuto dall'associazione. Come in Mastodon, ogni Scuola conserva una copia degli Annunci Condivisi delle altre. A differenza di Mastodon, la rete è chiusa, si condivide solo con un'approvazione e le copie scadono, perché molti Utenti sono minorenni.

## Considered Options

- **ActivityPub**, aperto a Mastodon e ad altri: scartato perché i dati dei minorenni finirebbero su server fuori dal nostro controllo, dove cancellazione e moderazione non si possono garantire.
- **Nessuna copia**, con l'originale letto ogni volta dalla Scuola di origine: renderebbe immediata ogni cancellazione, ma gli Annunci sparirebbero dalle altre Scuole quando quella di origine non è raggiungibile.
- **Un server dell'associazione da cui passa tutto**, o una password unica per la rete: il primo darebbe all'associazione i dati di ogni Scuola, la seconda esporrebbe tutti se una sola Scuola la perdesse.
- **Il browser dello studente che parla direttamente con l'altra Scuola**, con un lasciapassare firmato: darebbe Conversazioni istantanee, ma ogni Scuola dovrebbe aprirsi ai browser di tutta la rete. Passando dal proprio server, i server parlano solo con altri server.
- **Blocco tra singole Scuole**: scartato. L'unica protezione è l'elenco dell'associazione.

## Consequences

### Fiducia tra server

- **Elenco:** l'associazione pubblica un file firmato con nome, indirizzo e chiave pubblica di ogni Scuola. Lo modifica con uno strumento da riga di comando; la chiave di firma sta nel suo gestore delle password. Le Scuole rifiutano un elenco non firmato o più vecchio di quello che hanno.
- **Richieste:** ogni Scuola ha una propria chiave privata e firma ciò che invia. I contenuti non passano mai dall'associazione. Una richiesta vale 5 minuti e una volta sola, e non è mai ripetuta in automatico.
- **Risposte:** non sono firmate. Chi chiama se ne fida perché arrivano via TLS dall'indirizzo scritto nell'elenco firmato, e non segue rinvii ad altri indirizzi. Chi controllasse dominio o server di una Scuola potrebbe quindi falsificarne le risposte, ma dal server avrebbe comunque anche la chiave. A un estraneo si risponde sempre allo stesso modo; il motivo di un rifiuto si dice solo a una Scuola ammessa, riconosciuta dalla firma. Fa eccezione la versione del protocollo, che si controlla prima.
- **Nessuna catena:** mentre risponde, una Scuola non ne chiama altre. Così due Scuole che si chiamano insieme non si aspettano a vicenda.
- **Sospesa:** ogni Scuola ricontrolla l'elenco ogni 10 minuti, quindi una sospensione vale entro quel tempo. Le altre cancellano le sue Copie, rifiutano le sue richieste e chiudono le Adesioni in entrambe le direzioni, che non tornano con la riammissione. L'elenco conta le sospensioni di ogni Scuola: chi si perde sospensione e riammissione tra due letture se ne accorge dal numero e chiude lo stesso. Chi non riesce a leggere l'elenco per 24 ore interrompe i propri scambi finché non ci riesce: intanto conserva le Copie ma non le mostra.
- **Ammissione:** il dirigente firma un accordo su moderazione, cancellazione e trattamento dei dati.
- **Versioni:** ogni richiesta porta il numero di versione del protocollo. Finché ne esiste una sola, una versione diversa è scollegata con un messaggio chiaro. Dalla seconda in poi ogni server parla l'attuale e la precedente; chi resta più indietro è scollegato, ma la sua bacheca interna continua a funzionare.

### Condivisione e Copie

- **Condivisione:** la chiede l'Autore e la approva un Referente, anche se l'Autore è lui; resta scritto chi ha approvato. Un rifiuto ha un motivo che l'Autore può leggere. Vale per tutte le Scuole. Riguarda solo Proposte e Richieste; i Racconti, che hanno foto, restano interni.
- **Richieste collegate:** si condividono solo se è Condivisa la loro Proposta, perché chi risponde a una Richiesta di esperto entra nella Conversazione di gruppo della Proposta.
- **Interruzione:** l'Autore o un Referente può smettere di condividere in ogni momento. Le Copie spariscono e le Adesioni da altre Scuole si chiudono, dopo un avviso che dice quante sono. Luogo e Quando si cambiano senza una nuova approvazione.
- **Aggiornamento:** a ogni cambiamento la Scuola di origine manda un segnale senza contenuto, e le altre scaricano l'elenco completo dei suoi Annunci Condivisi. Il primo segnale parte subito; i cambiamenti ravvicinati si raggruppano e arrivano di solito entro un minuto, così né una Scuola molto attiva né una che manda segnali senza fine fanno scaricare di continuo. L'elenco si scarica comunque ogni ora. Ciò che non è più nell'elenco sparisce: se un segnale si perde, una cancellazione tarda al massimo un'ora tra Scuole raggiungibili. Una Copia non riconfermata entro 7 giorni scade.
- **Dove si vedono:** in una vista separata, "Altre scuole", sempre con il nome della Scuola.
- **Scuola senza Referenti:** non offre Annunci Condivisi e rifiuta le Adesioni da fuori finché non ne ha uno. Chi aveva già aderito da fuori legge le Conversazioni ma non scrive. Continua a vedere le Copie, che sono moderate dalla Scuola di origine, ma i suoi Membri non aderiscono né scrivono nelle altre Scuole: la sola lettura vale anche lì.

### Partecipare da un'altra Scuola

- **Percorso:** lo studente usa solo la bacheca della propria Scuola. Il suo server inoltra la richiesta e garantisce per lui; non conserva né registra i Messaggi che passano. Le Conversazioni tra Scuole si aggiornano ogni pochi secondi, non all'istante, e il numero dei non letti, in totale e per ogni Conversazione, ogni minuto.
- **Adesioni e Conversazioni** stanno solo nella Scuola di origine.
- **Scuola non raggiungibile:** aderire e scrivere non riescono, e niente resta in coda, così nessuno aderisce ore dopo senza saperlo. Ciò che toglie accesso o dati (Adesioni tolte, account eliminati) si ritenta invece fino alla conferma.
- **Risposta persa:** se la Scuola di origine registra l'Adesione ma la conferma non arriva, lo studente la legge come non riuscita. Può riprovare, e non si raddoppia; se non lo fa, dopo 10 minuti la sua Scuola la fa togliere. Nella Scuola di origine si vede, con il suo nome, finché la rimozione non arriva: quindi almeno 10 minuti.
- **Togliere un'Adesione:** sparisce subito dalla bacheca dello studente, e la sua Scuola chiede all'altra di toglierla ogni 10 minuti, finché conferma. Su un Annuncio ormai chiuso la storia resta e il nome diventa "Utente rimosso", come per un Membro che esce. Tolta l'ultima, il nome diventa "Utente rimosso" anche sui Messaggi. Ciò che resta da chiedere sono solo identificativi (Scuola, Annuncio, persona): vale anche se l'account non c'è più, o se l'altra Scuola è fuori dall'elenco e poi torna.
- **Aderire di nuovo:** si può subito, con un identificativo nuovo che la rimozione in sospeso non tocca. Se invece lo studente è ancora nella stessa Proposta l'identificativo deve restare quello, e bisogna aspettare la conferma.
- **Cosa ha fatto l'altra Scuola:** la Scuola dello studente chiede ogni ora, e quando lui apre "Le mie Adesioni", come stanno le sue. Così lo si sa anche se una delle due era spenta, senza avvisi che si possono perdere.
- **Identificativo casuale:** è uno per Proposta, comprese le sue Richieste, e uno per ogni Richiesta non collegata. Uno per Adesione farebbe comparire la stessa persona due volte nella Conversazione di gruppo; uno per Scuola collegherebbe tra loro Annunci che non c'entrano.
- **Avviso:** ogni volta che si aderisce o si chiede di condividere, la conferma dice quali dati escono e chi potrà leggerli.

### Dati personali

- **Nome:** il profilo chiede nome e cognome separati. Le altre Scuole vedono nome, iniziale del cognome e Scuola; il nome completo lo vedono solo la propria Scuola e i Referenti di quella che ospita l'Annuncio. Il Personale è sempre indicato come tale.
- **Chi ha aderito:** una Copia mostra solo il numero. I nomi si vedono dopo aver aderito.
- **La Scuola che ospita** conserva nome, cognome, Scuola, se è Personale e un identificativo casuale, mai l'email. 30 giorni dopo la chiusura dell'Annuncio il nome diventa "Utente di" seguito dalla Scuola, e chi aveva aderito da fuori perde la Conversazione. Se elimina l'account, diventa subito "Utente rimosso". Chi perde l'Adesione senza toglierla (interruzione, sospensione, un Referente che la toglie) diventa subito "Utente di" sui Messaggi che ha scritto. Se la sua Scuola esce dall'elenco, sugli Annunci chiusi resta "Utente di" seguito dal nome che la Scuola aveva.
- **La Scuola di chi aderisce** conserva solo a quale Annuncio e quando (con l'identificativo casuale), finché l'altra Scuola non toglie il nome, 30 giorni dopo la chiusura: fino ad allora serve a rileggere la Conversazione. Il titolo non lo conserva: viene dalla Copia o, se non c'è più, lo dice l'altra Scuola mentre si guarda l'elenco. Di un'Adesione tolta resta l'avviso, senza identificativo, finché lo studente lo chiude e al massimo 30 giorni. Se l'altra Scuola non è raggiungibile per 30 giorni, cancella anche questo e le comunica la chiusura quando torna; lì sugli Annunci chiusi vale la regola dei 30 giorni dopo la chiusura.

### Moderazione

- I Referenti della Scuola di origine decidono sull'originale e possono togliere chi ha aderito.
- I Referenti delle altre possono Nascondere la Copia sulla propria bacheca. Se la Copia sparisce e poi torna, è ancora Nascosta: ogni Scuola ricorda quali ha Nascosto, senza conservarne il contenuto. Le Adesioni già date restano, ma nello stesso passaggio vedono di chi sono e possono toglierle. Possono togliere in ogni momento le Adesioni dei propri Membri.
- **Conversazioni private tra Scuole diverse:** le possono leggere i Referenti di entrambe, e chi scrive ne è avvisato. Quelle di gruppo, solo i Referenti della Scuola che le ospita.
- **Segnalazioni:** i Referenti di entrambe le Scuole vedono contenuto e motivo. Il nome di chi segnala lo vede solo la sua Scuola; in una Conversazione privata però l'altra Scuola può capire chi è, e chi segnala ne è avvisato. Del nome di chi ha scritto si conserva solo ciò che la Scuola saprà togliere quando l'account non c'è più: altrimenti solo la sua Scuola. Si cancellano 30 giorni dopo essere state gestite, e quelle mai gestite dopo 90 giorni; nessuna resta di più. Con la sospensione o l'uscita dall'elenco di una Scuola, quelle non ancora arrivate non le si mandano più. È l'unico caso in cui un Messaggio di gruppo è conservato fuori dalla Scuola che lo ospita.
- Domande di condivisione, Adesioni dei propri Membri altrove e Segnalazioni arrivano ai Referenti in un elenco nell'app, "Da vedere". Niente email per ora.

### Ordine

- Si costruisce appena una Scuola autonoma ha account verificati, Personale e Referenti, e si prova tra due installazioni di prova gestite da noi. Così si vede funzionare prima che una Scuola vera aderisca. Il resto della gestione di una Scuola e l'installazione guidata vengono dopo, ma prima di far entrare studenti veri.
