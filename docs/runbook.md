# Runbook: installare e gestire la bacheca

_Per chi gestisce il server di una Scuola e per l'associazione. Serve a far funzionare la bacheca anche quando lo sviluppatore non è raggiungibile. I testi tra [parentesi quadre] vanno completati._

> **Stato attuale.** Non ci sono ancora utenti veri. Prima di farne entrare vanno rifatti i documenti in `docs/legal/`: descrivono ancora i servizi cloud, l'accesso con Google e l'associazione come unica titolare. Vanno rivisti con il DPO della Scuola, che deve anche dire se il server rispetta le regole ACN.

## In breve

- Ogni Scuola ha la sua bacheca, tutta su un **suo server**, con Docker Compose ([ADR 0005](adr/0005-tutto-sul-server-della-scuola.md)). Database, password, foto e backup non escono da lì.
- Si entra con **email e password** ([ADR 0006](adr/0006-email-e-password-sul-server.md)). Nessuno si iscrive da solo: le persone le aggiungono i Referenti, dall'app.
- Si gestisce con un comando solo, `./bacheca`, dalla cartella in cui è installata. Senza altro mostra l'elenco dei comandi.
- **`./bacheca controlla`** dice cosa funziona, cosa no e come correggere. Si parte sempre da qui.
- Il backup parte da solo ogni giorno. Senza la **passphrase dei backup** non si apre: deve stare anche nel gestore delle password della Scuola.
- Richieste sui dati personali: si risponde **entro 1 mese**. Violazioni dei dati: avvisare il/la dirigente **entro 24 ore**.

---

## 1. Prima di iniziare

**Il server.** Una macchina della Scuola sempre accesa, con Linux o con Windows:

- **Linux**, fisica o virtuale: 2 processori, 4 GB di memoria, 40 GB di disco. Le foto pesano al massimo 2 MB l'una. Servono [Docker](https://docs.docker.com/engine/install/) con Docker Compose 2.24 o più recente, `curl`, `openssl` e `perl`
- **Windows** Server 2019 o più recente, oppure Windows 10 o 11 Pro, con almeno 8 GB di memoria e 60 GB liberi. L'installatore crea da solo una macchina virtuale Linux con Hyper-V. Se quel Windows è già una macchina virtuale, è meglio creare accanto una macchina Ubuntu e seguire i passi per Linux
- deve poter raggiungere Internet quando si installa o si aggiorna, per scaricare le immagini
- un disco diverso, o una cartella di rete, per i backup.

**L'indirizzo.** Un nome come `bacheca.liceovolta.it`, che il DNS della Scuola fa puntare al server. Deve essere HTTPS: le password viaggiano su questo collegamento. Chi può raggiungerlo lo decide la Scuola:

| Dove si usa la bacheca | Cosa serve | Certificato HTTPS |
|---|---|---|
| Anche da casa | Porte 80 e 443 aperte da Internet verso il server | `automatico`: lo ottiene e lo rinnova la bacheca |
| Solo nella rete della Scuola | Il nome punta all'indirizzo interno del server | `certificato`: lo dà la Scuola, che lo rinnova |
| Dietro un proxy che la Scuola ha già | Il proxy riceve HTTPS e inoltra alla porta HTTP della bacheca, WebSocket compresi | `proxy`: quello del proxy |

Per la **Federazione** le altre Scuole devono raggiungere il server da Internet: con una bacheca solo interna non è possibile.

**Le persone.** Chi gestisce il server (aggiornamenti del sistema, spazio su disco, copie dei backup), chi lo sostituisce, e il primo Referente, indicato dal dirigente scolastico.

**Dove sono le credenziali.** Nel gestore delle password della Scuola: la passphrase dei backup, l'accesso al server e, se c'è, la chiave privata della Federazione. Le altre password le crea l'installazione e stanno nel file `.env` sul server, che è anche dentro ogni backup.

## 2. Installare

**Su Linux.** I comandi sono per Ubuntu 24.04; su altri sistemi cambia solo il primo.

```bash
sudo apt update && sudo apt install -y docker.io docker-compose-v2 curl openssl perl
sudo docker run --rm -v /opt/bacheca:/bacheca ghcr.io/comparesan/bacheca
cd /opt/bacheca
sudo ./bacheca installa
```

Il secondo comando mette in `/opt/bacheca` l'ultima versione pubblicata. Da lì in poi tutti i comandi di questo documento si danno in quella cartella, con `sudo` se il tuo utente non può usare Docker.

**Su Windows.** Prima chiedi a chi gestisce la rete un indirizzo libero e fisso per la bacheca.

1. Copia sul server `Installa-Bacheca.cmd`, che si riceve dall'associazione, e fai doppio clic. Se Windows avvisa che non riconosce il file: **Ulteriori informazioni**, poi **Esegui comunque**.
2. Rispondi alle domande sulla cartella e sulla rete. Se serve, il server si riavvia: quando rientri l'installazione riprende da sola.
3. Quando Ubuntu è pronto partono le stesse domande di Linux.

Nella cartella scelta restano `Aggiorna`, `Controlla` e `Terminale`, da aprire con un doppio clic: `Terminale` è la riga di comando della macchina virtuale, già in `/opt/bacheca`, per tutti gli altri comandi di questo documento. La macchina si accende con il server. Se `Installa-Bacheca.cmd` si interrompe, si rilancia: riprende da dove era rimasto.

`./bacheca installa` fa alcune domande: nome della Scuola, indirizzo, certificato, email del primo Referente, cartella dei backup. Con `certificato`, metti prima `certificato.pem` (con tutta la catena) e `chiave.pem` in `docker/certificati/` (su Windows nella cartella `certificati`, quando l'installatore lo chiede). Poi crea le password, avvia tutto e controlla. La prima volta scarica circa 4 GB.

Alla fine:

1. **Copia `BACKUP_PASSPHRASE` da `.env` nel gestore delle password.**
2. Consegna al primo Referente la **password provvisoria** che leggi sul terminale. Al primo accesso ne sceglie una sua, completa il profilo e aggiunge gli altri (sezione 9).

Se si ferma durante l'avvio, correggi ciò che dice e riprendi con `./bacheca avvia`. Se sul server c'è già una bacheca, non la tocca.

**Per cambiare qualcosa dopo:** modifica `.env` e lancia `./bacheca avvia`. Non cambiare i valori in fondo al file, "Generati dall'installazione". Un certificato nuovo della Scuola si copia al posto del vecchio, poi `docker compose restart web`; su Windows si copia in `certificati` e si rilancia `Installa-Bacheca.cmd`.

## 3. Ogni mese

1. `./bacheca controlla`: deve finire con `Tutto a posto.`
2. `df -h`: se il disco è pieno oltre l'80%, fai spazio o ingrandiscilo.
3. Aggiorna il sistema operativo e Docker, poi la bacheca (sezione 6). La macchina virtuale creata su Windows installa da sola gli aggiornamenti di sicurezza, e se serve riparte alle 3:30.
4. **Prova un ripristino** su un'altra macchina (sezione 5): un backup mai provato non è un backup. Poi cancella la prova con `docker compose down --volumes`, dopo aver controllato di essere **sulla macchina di prova**.

**Se qualcosa non va:** `docker compose ps -a` mostra i servizi, `docker compose logs --tail 100 <servizio>` cosa dicono.

| Servizio | A cosa serve |
|---|---|
| `web` | Il sito, HTTPS e l'ingresso di tutte le richieste |
| `db` | Il database Postgres, con le regole della bacheca |
| `auth` | Controlla email e password, e tiene le sessioni |
| `rest` | Lettura e scrittura dei dati, con i permessi di chi chiama |
| `realtime` | Gli aggiornamenti immediati |
| `storage` | Le foto dei Racconti |
| `server` | Gli scambi con le altre Scuole |
| `backup` | Il backup di ogni giorno |
| `prepara` | Aggiorna il database a ogni avvio, poi si ferma: `Exited (0)` è giusto |

### L'eliminazione degli account non usati

Ogni notte il database elimina gli account di chi non apre la bacheca da oltre 12 mesi, Referenti compresi, e quelli di chi non completa il profilo entro 30 giorni dall'ultima password ricevuta. Dopo 30 giorni non valgono più neanche le password provvisorie date ai Membri. Chi vuole tornare lo chiede a un Referente. Per controllare che giri, apri il database con `./bacheca sql`:

```sql
select d.status, d.start_time, d.return_message
from cron.job_run_details d join cron.job j using (jobid)
where j.jobname = 'account-inutilizzati' order by d.start_time desc limit 5;
```

Deve esserci una riga per notte, con `succeeded`. Se è vuoto da più di un giorno, esegui `./bacheca avvia`. Se c'è `failed`, `return_message` dice perché: apri una issue, senza dati personali.

Per sapere chi sta per essere eliminato (non usa la bacheca da 11 mesi):

```sql
select p.nome, p.cognome, coalesce(u.il, p.created_at::date) as ultimo_utilizzo
from profili p left join utilizzi u on u.utente_id = p.id
where coalesce(u.il, p.created_at::date) < current_date - interval '11 months';
```

## 4. I backup

Il servizio `backup` ne fa uno al giorno, in `CARTELLA_BACKUP` (di solito `backup/`). Guarda l'età dell'ultimo, non l'ora: se il server era spento, lo fa all'accensione. Per farne uno subito: `./bacheca backup`.

Ogni file `bacheca-AAAA-MM-GG-HHMMSS.tar.gpg` contiene **tutto**: database, account, foto, configurazione e chiavi. È cifrato (AES-256) con `BACKUP_PASSPHRASE`, e viene riaperto subito per controllare che sia integro. Dopo `GIORNI_BACKUP` giorni (30) si cancella.

> **Un backup sullo stesso disco non protegge da un disco rotto, da un furto o da un ransomware.** Metti `CARTELLA_BACKUP` su un altro disco o su una cartella di rete, e copiane uno a settimana su un supporto che di solito è scollegato. I file sono cifrati: conservali comunque in un posto controllato dalla Scuola.

**Su Windows** ogni mattina alle 6 i backup nuovi vengono copiati dalla macchina virtuale nella cartella `backup` accanto a `Aggiorna`. È comunque lo stesso computer: la copia settimanale altrove serve lo stesso.

Servono altre due cose, fuori dal server: la passphrase, e i file in `docker/certificati/` se il certificato lo dà la Scuola.

**Cambiare la passphrase:** scrivine una nuova in `.env` (`openssl rand -hex 24`), salvala nel gestore, `./bacheca avvia`, `./bacheca backup`. I backup vecchi si aprono solo con quella vecchia: tienila finché ci sono.

## 5. Ripristino da un backup

Sostituisce database, foto e `.env` con quelli del backup. Ciò che è arrivato dopo va perso.

**Sullo stesso server**, se i dati sono rovinati:

```bash
./bacheca ripristina backup/bacheca-2027-01-15-020000.tar.gpg
```

Chiede la passphrase, controlla il file prima di toccare qualcosa, salva la situazione attuale in un altro backup e vuole una conferma scritta. La configurazione di prima resta in `.env.prima-del-ripristino-…`: cancellala quando non serve più.

**Su un server nuovo**, se quello vecchio è perso:

1. Prepara il server come nella sezione 2, ma fermati prima di `./bacheca installa`. La versione deve essere quella del backup o più recente: l'ultima va sempre bene.
2. Se il certificato lo dà la Scuola, copialo in `docker/certificati/`.
3. `./bacheca ripristina /percorso/del/backup.tar.gpg`
4. Fai puntare il DNS al server nuovo. Se cambia l'indirizzo della bacheca, cambialo in `.env`.

**Su Windows**, se si è persa la macchina virtuale o tutto il server: lancia `Installa-Bacheca.cmd`. Quando lo chiede, copia il backup nella cartella `backup` (se è lo stesso server c'è già), poi scrivi `BACKUP` e la passphrase. Se trova il disco della macchina di prima non lo cancella: lo mette da parte.

**Dopo ogni ripristino, riapplica le cancellazioni.** Il backup contiene ancora i dati cancellati dopo la sua data:

- le richieste: il registro della Scuola (sezione 7) dice cosa è stato cancellato
- gli account eliminati dall'app dopo il backup non sono registrati da nessuna parte. Un Referente lo chiede alla Scuola: "chi ha eliminato l'account dopo il [data] lo elimini di nuovo"
- per ciò che è stato pubblicato dopo il backup, avvisa che è perso.

## 6. Aggiornare

```bash
./bacheca aggiorna
```

Su Windows: doppio clic su `Aggiorna`. Scarica l'ultima versione pubblicata, fa un backup, aggiorna il database e controlla. La bacheca si ferma per meno di un minuto. Se la versione è già l'ultima, lo dice. L'associazione avvisa quando esce una versione; quelle di sicurezza vanno installate **entro una settimana**.

**Se non riesce:** ogni modifica al database vale tutta o niente. Se una fallisce, il database resta com'era prima di quella modifica. Guarda perché con `docker compose logs prepara` e avvisa lo sviluppatore. Per tornare intanto alla versione di prima:

```bash
./bacheca torna
```

I dati restano. Se il database era già passato alla versione nuova, alla fine lo dice: ripristina allora il backup fatto prima dell'aggiornamento (sezione 5).

**Pubblicare una versione** (associazione). Su GitHub: **Releases**, **Draft a new release**, un'etichetta nuova come `v1.2.0`, due righe su cosa cambia, **Publish release**. In circa 15 minuti i controlli provano il codice, costruiscono la versione e la installano da zero: solo se tutto riesce le Scuole la ricevono con `aggiorna`. L'esito si vede in **Actions**.

- Per provarla prima su una Scuola di prova, pubblica `v1.2.0-rc.1` segnando **Set as a pre-release**, e lì esegui `./bacheca aggiorna 1.2.0-rc.1`.
- L'ultimo numero cresce per le correzioni, quello in mezzo per le novità. Una versione pubblicata non si cambia: se è sbagliata, se ne pubblica un'altra.
- Alla release viene allegato `Installa-Bacheca.cmd`, da mandare alle Scuole con Windows. Quello vecchio continua a funzionare: installa sempre l'ultima versione.
- **Solo la prima volta**, rendi pubblico il pacchetto: pagina `bacheca` in **Packages**, **Package settings**, **Change visibility**. Non può tornare privato ([ADR 0007](adr/0007-versioni-pubblicate.md)).

Chi usa una copia del codice con git, per sviluppare, con `aggiorna` riceve invece ciò che è su `main`.

**Postgres.** Il numero dell'immagine in `compose.yml` non va cambiato a mano: un salto di versione maggiore (dalla 17 alla 18) richiede una conversione dei dati, e i backup si ripristinano solo sulla stessa versione maggiore.

## 7. Richieste sui dati personali

Chi chiede di vedere, correggere o cancellare i propri dati scrive a **[indirizzo della Scuola]**. Titolare dei dati è la Scuola: i ruoli vanno confermati con il suo DPO.

1. Chi legge l'email la **inoltra a chi gestisce il server il giorno stesso**.
2. **Identità:** si risponde solo se la richiesta arriva dall'email dell'account, che un Referente legge in **Persone e password**. Da un altro indirizzo, si chiede prima conferma da quell'email o di persona. Chi non è Membro (per esempio una persona ritratta in una foto) viene riconosciuto dal Referente.
3. Chi gestisce il server fa il lavoro **entro 2 settimane**:
   - **Accesso:** prepara a mano un file (JSON o PDF) con profilo, Annunci, Adesioni, Messaggi e foto della persona.
   - **Cancellazione:** cancella con `./bacheca sql` l'Annuncio, il Racconto o il Messaggio indicati, e le foto come nel riquadro qui sotto. Se chi chiede ha **tra 14 e 17 anni**, si cancella senza chiedere motivi.
4. Chi gestisce il server prepara la risposta. Il/la **dirigente la approva**. La risposta parte **entro 1 mese** dalla richiesta.
5. **Registro:** tienilo nella Scuola, non su GitHub. Scrivi la data, il tipo di richiesta, cosa è stato fatto e quando si è risposto. Per le cancellazioni, elenca gli identificativi tecnici di ciò che è stato cancellato (id degli Annunci, percorsi delle foto), così si possono riapplicare dopo un ripristino. **Mai nomi, email o testi.**

I dati cancellati restano nei backup cifrati fino a 30 giorni (`GIORNI_BACKUP`), poi spariscono. Vale anche per le copie su altri supporti: cancellale con lo stesso ritmo.

**Cancellare una foto.** Il percorso è `<id dell'Annuncio>/<file>.webp`. Va tolta tramite il servizio delle foto: cancellando solo la riga nel database, il file resterebbe sul disco.

```bash
echo "select name from storage.objects where name like '<id>/%';" | ./bacheca sql
docker compose exec storage node -e '
  fetch("http://127.0.0.1:5000/object/racconti/" + process.argv[1], { method: "DELETE", headers: { authorization: "Bearer " + process.env.SERVICE_KEY } })
    .then(async (r) => console.log(r.status, await r.text()))' '<percorso>'
```

Deve rispondere `200`.

## 8. Violazione dei dati

Esempi: il server compromesso o rubato, la passphrase dei backup finita in mano sbagliata, qualcuno che vede la bacheca senza essere della Scuola.

1. **Entro 24 ore:** chi se ne accorge avvisa chi gestisce il server e il/la dirigente, che coinvolge il DPO.
2. **Contenere:**
   - se il server è compromesso, **scollegalo dalla rete** senza spegnerlo e non riusarlo: si riparte da un server nuovo (sezione 5), con un backup di prima dell'attacco
   - se è uscito `.env`, chi lo ha può entrare in tutto. Dopo il ripristino vanno cambiate le password: chiedi allo sviluppatore.
   - se possono essere usciti il database o un backup aperto, sono uscite anche le password dei Membri, come hash: avvisali di cambiarle qui e ovunque usassero la stessa
   - se è uscita la passphrase dei backup, cambiala (sezione 4), fai un backup e cancella tutti quelli vecchi, anche le copie
   - se è uscita la chiave della Federazione: sezione 10.
3. **Valutare** con il DPO quanto è grave: quali dati, quante persone, se ci sono minorenni.
4. **Entro 72 ore**, se c'è un rischio per le persone, la Scuola notifica il **Garante** con la procedura online sul sito [garanteprivacy.it](https://www.garanteprivacy.it).
5. Se il rischio è **alto**, si avvisano direttamente i Membri.
6. **Registro:** nella Scuola, anche se non si notifica nulla: cosa è successo, cosa si è fatto, la valutazione e se si è notificato.

Se il problema è nel codice, avvisa subito lo sviluppatore, senza dati personali: le altre Scuole hanno lo stesso.

## 9. La Scuola, i Referenti e la moderazione

Nome e primo Referente si impostano dal server: nessuno può farlo dall'app.

**Configurare la Scuola.** Il nome è quello che i Membri vedono in alto nella bacheca. Sta in `.env`, in `SCUOLA_NOME="Liceo Volta"`: dopo averlo cambiato, `./bacheca avvia`. Finché manca non entra nessuno.

**Aggiungere persone.** Lo fanno i Referenti, dall'app: toccano il nome della Scuola in alto, poi **Persone e password**.

1. Scrivono una persona per riga (nome, cognome, email), o incollano le colonne da un foglio di calcolo, fino a 200 alla volta. Va aggiunto **solo chi è della Scuola**: la bacheca non può controllarlo.
2. L'app mostra una **password provvisoria** per ognuno, **una volta sola**: si copiano e si consegnano di persona, a ognuno la sua. Il file con l'elenco va cancellato dopo la consegna.
3. Al primo accesso la persona sceglie una password propria, conferma nome e cognome e dichiara di avere almeno 14 anni.

L'email serve solo per entrare: la bacheca non ne manda. Chi non è ancora entrato si vede in **Non ancora entrati**, dove si può togliere.

**Password dimenticata.** In **Persone e password** un Referente tocca **Nuova password** e consegna quella provvisoria. Prima si assicura che a chiederla sia davvero quella persona: finché non viene cambiata, chi la conosce può entrare al posto suo. Quella vecchia e gli accessi aperti altrove non valgono più, al massimo entro un'ora. A un **Referente** la password la dà solo chi gestisce il server:

```bash
./bacheca password nome.cognome@liceovolta.it
```

**Troppi tentativi.** Dopo 30 password sbagliate in un'ora l'account aspetta la fine dell'ora. Una password provvisoria nuova lo sblocca subito.

**Nominare un Referente.** Serve per il primo Referente, e se la Scuola resta senza: nessun Membro lo diventa in automatico. Lo indica il dirigente scolastico, solo tra il personale della Scuola: un Referente legge le Conversazioni di tutti, anche dei minorenni.

1. Esegui, con l'email con cui la persona entra o entrerà. Maiuscole e spazi ai lati non contano, e ripeterlo non fa danni:
   ```bash
   ./bacheca referente nome.cognome@liceovolta.it
   ```
2. Leggi la risposta:
   - `Fatto: ora è Referente.` La persona era già Membro: chiedile di ricaricare la pagina.
   - `Account creato: …` Non aveva un account. **Ricontrolla l'email** e consegnale la password provvisoria: avrà il ruolo appena completa il profilo.
   - `In attesa: …` Ha un account ma non ha completato il profilo: avrà il ruolo appena lo fa. Se ha perso la password, `./bacheca password`.

In ogni caso diventa Personale e Referente insieme. Per vedere le nomine in attesa, o annullarne una, con `./bacheca sql`:

```sql
select * from nomine_in_attesa;
select annulla_nomina_referente('nome.cognome@liceovolta.it');
```

Se la persona è già Referente, annullare la nomina non le toglie l'incarico.

**Personale e altri Referenti.** Da qui fanno i Referenti, dall'app: toccano il nome della Scuola in alto e usano i pulsanti accanto a ogni Membro.

- Ogni nuovo Utente è considerato studente. **Segna Personale** indica chi lavora nella Scuola: accanto al suo nome tutti leggono "personale". **Togli Personale** corregge un errore.
- **Rendi Referente** compare solo accanto a chi è Personale: uno studente non può diventarlo.
- A un Referente non si può togliere Personale.

- **Lascia l'incarico** toglie il ruolo a chi lo tocca, che resta Membro. L'ultimo Referente non può lasciare né essere rimosso: deve prima nominarne un altro. Può però eliminare il proprio account, dopo un avviso.

**Senza Referenti la bacheca è in sola lettura**, anche appena installata: si legge, si ritirano i propri Annunci e si tolgono le proprie Adesioni, ma non si pubblica, aderisce o scrive, nemmeno nelle altre Scuole. Torna attiva appena c'è un Referente: nominalo come qui sopra.

**Chi lascia la Scuola** va rimosso da un Referente, con **Rimuovi** accanto al suo nome: la bacheca non può saperlo da sola. Perde l'account e non può rientrare. Se torna, un Referente la aggiunge di nuovo: rifà il profilo ed entra come studente.

Per vedere chi sono i Referenti:

```sql
select p.nome, p.cognome, u.email from profili p join auth.users u on u.id = p.id where p.referente;
```

**Quando il Referente non basta.** Il Referente fa quello che l'app permette: segnare chi è **Personale**, **Nascondere** Annunci e Messaggi, **ritirare** Annunci e **rimuovere** Membri. Rimuovere un Membro elimina il suo account: i suoi Annunci Aperti diventano Ritirati e i Racconti restano sotto "Utente rimosso". Per tutto il resto scrive in privato a chi gestisce il server. Per esempio:

- una foto di un Racconto contestata dopo che la Proposta è Conclusa
- i contenuti di un account eliminato
- un problema che riguarda un altro Referente.

Chi gestisce il server usa `./bacheca sql` solo per ciò che l'app non permette, e annota nel registro della Scuola cosa ha fatto. Per le foto: sezione 7.

## 10. Federazione: l'elenco delle Scuole

L'associazione decide quali Scuole fanno parte della Federazione con un file firmato, l'**elenco**. Ogni Scuola lo scarica ogni 10 minuti e lo accetta solo se la firma è giusta e se non è più vecchio di quello che ha già. Se qualcosa non va, tiene il precedente.

> **Da scegliere prima di partire:** l'indirizzo pubblico dell'elenco, **[indirizzo dell'elenco]**. Deve essere https, restare raggiungibile anche se la bacheca dell'associazione non c'è più e non tenere in cache il file per più di qualche minuto: il ritardo si somma ai 10 minuti.

### Le chiavi

- **Chiave privata dell'associazione:** firma l'elenco. Sta **solo** nel [gestore delle password dell'associazione]. Mai in un file, in un'email, in una chat, o su GitHub. Chi la ha può ammettere una Scuola falsa.
- **Chiave pubblica dell'associazione:** serve a controllare la firma. Si dà a ogni Scuola e non è segreta.
- **Chiavi di una Scuola:** ogni Scuola ha le proprie e all'associazione manda solo la **pubblica**. La privata firma le richieste alle altre Scuole. Se arriva una chiave privata, quella coppia va buttata e rifatta.

### Preparare il computer

Servono `git` e [Node.js](https://nodejs.org) 22.17 o più recente. La prima volta:

```bash
git clone https://github.com/CompareSan/bacheca.git
cd bacheca
npm ci
```

I comandi si danno da questa cartella. Tieni l'elenco **fuori** dal repository, come `~/federazione/elenco.json` negli esempi (`mkdir -p ~/federazione`).

**Solo la prima volta**, crea le chiavi dell'associazione:

```bash
npm run --silent federazione -- chiavi
```

Copia la privata nel gestore delle password, salva accanto la pubblica e chiudi il terminale. Una Scuola crea le proprie sul suo server, con `./bacheca chiavi-federazione`.

### Modificare l'elenco

1. **Scarica l'elenco pubblicato**, per non partire da una copia vecchia (salta questo passo la prima volta):
   ```bash
   curl -f -o ~/federazione/elenco.json "[indirizzo dell'elenco]"
   ```
2. **Dai la chiave privata allo strumento.** Incollala e premi Invio: non si vede e non resta nella cronologia.
   ```bash
   read -rs FEDERAZIONE_CHIAVE_PRIVATA_ASSOCIAZIONE && export FEDERAZIONE_CHIAVE_PRIVATA_ASSOCIAZIONE
   ```
3. **Fai la modifica.** Ogni comando aumenta il numero dell'elenco, lo firma e mostra le Scuole con il loro identificativo (`<id>`):

   | Cosa | Comando, dopo `npm run --silent federazione --` |
   |---|---|
   | Creare l'elenco, solo la prima volta | `crea ~/federazione/elenco.json` |
   | Aggiungere una Scuola | `aggiungi ~/federazione/elenco.json "Liceo Volta" https://bacheca.liceovolta.it "<chiave pubblica della Scuola>"` |
   | Cambiare nome, indirizzo o chiave | `modifica ~/federazione/elenco.json <id> --nome "Liceo A. Volta" --indirizzo https://bacheca.avolta.edu.it --chiave "<chiave>"` (bastano le opzioni che cambiano) |
   | Sospendere una Scuola | `sospendi ~/federazione/elenco.json <id>` |
   | Riammetterla | `riammetti ~/federazione/elenco.json <id>` |

   L'indirizzo è quello della bacheca della Scuola, senza altro dopo. Prima di aggiungere una Scuola o cambiarne la chiave, **verifica la richiesta con una telefonata** a un numero che conosci già: un'email può essere falsa.
4. **Controlla** il file, con la chiave pubblica:
   ```bash
   npm run --silent federazione -- mostra ~/federazione/elenco.json "<chiave pubblica dell'associazione>"
   ```
5. **Pubblica** il file all'indirizzo dell'elenco e chiudi il terminale. Le Scuole raggiungibili lo leggono entro 10 minuti. Non modificarlo a mano: la firma non varrebbe più.

**Che cosa succede con una sospensione.** Entro 10 minuti la Scuola Sospesa e le altre smettono di scambiarsi richieste e cancellano le Copie; le bacheche interne non si fermano. Dopo la riammissione gli Annunci Condivisi tornano da soli entro circa un'ora, le Adesioni no. Lo strumento conta le sospensioni, quindi l'effetto c'è anche se una Scuola era spenta e legge l'elenco solo dopo la riammissione.

Se lo strumento dice che la firma non è valida, il file è stato alterato o la chiave non è quella dell'associazione: riparti dall'elenco pubblicato.

### Se la chiave privata dell'associazione è persa o esposta

1. Crea una coppia nuova con `chiavi` e salvala nel gestore.
2. Scarica l'elenco pubblicato, controllalo con `mostra` e guarda che le Scuole siano quelle giuste. Dai allo strumento la chiave privata **nuova**, poi firma di nuovo l'elenco indicando la pubblica **vecchia**:
   ```bash
   npm run --silent federazione -- rifirma ~/federazione/elenco.json "<chiave pubblica vecchia>"
   ```
   Pubblicalo. Numero e identificativi proseguono.
3. Ogni Scuola deve sostituire `FEDERAZIONE_CHIAVE_ASSOCIAZIONE` (qui sotto). Finché non lo fa, continua a fidarsi della chiave vecchia: se è stata **esposta**, avvisa subito tutte le Scuole e segui anche la sezione 8.

### Collegare una Scuola all'elenco

Lo fa chi gestisce il server della Scuola. Senza questi passi la bacheca funziona come sempre, fuori dalla Federazione. L'indirizzo della bacheca deve essere raggiungibile da Internet, in HTTPS e con un certificato riconosciuto da tutti.

1. Crea le chiavi della Scuola:
   ```bash
   ./bacheca chiavi-federazione
   ```
   Scrive la **privata** in `.env`: copiala anche nel gestore delle password. Mostra la **pubblica**.
2. Manda all'associazione nome della Scuola, indirizzo della bacheca e chiave **pubblica**. L'associazione verifica per telefono, aggiunge la Scuola all'elenco e risponde con il suo **identificativo** (`<id>`), l'indirizzo dell'elenco e la propria chiave pubblica.
3. Completa `.env`:
   - `FEDERAZIONE_ELENCO_URL`: l'indirizzo dell'elenco
   - `FEDERAZIONE_CHIAVE_ASSOCIAZIONE`: la chiave **pubblica** dell'associazione
   - `FEDERAZIONE_ID_SCUOLA`: l'identificativo
4. `./bacheca avvia`
5. Dopo 10 minuti un Referente tocca il nome della propria Scuola in alto: vede le Scuole della Federazione, la propria con scritto "La tua Scuola" e le altre con "Raggiungibile".
6. Sulla bacheca di tutti i Membri c'è il pulsante **Altre scuole**. Gli Annunci Condivisi delle altre Scuole arrivano entro un'ora. Per non aspettare: `echo "select chiama_lavoro('copie');" | ./bacheca sql`.

Per uscire dalla Federazione, svuota `FEDERAZIONE_ELENCO_URL` e lancia `./bacheca avvia`.

**Se qualcosa non va:**

| Cosa vede il Referente | Cosa controllare |
|---|---|
| Nessuna Scuola | `docker compose logs server`. Se non c'è niente, controlla che `select jobname from cron.job;` mostri `federazione-elenco` |
| Nessuna Scuola è "La tua Scuola" | `FEDERAZIONE_ID_SCUOLA`. Dopo averlo corretto, aspetta 10 minuti |
| "Non riesco a controllare" | `docker compose logs server`: spesso manca `FEDERAZIONE_CHIAVE_PRIVATA` |
| "Altre scuole" resta vuota o non si aggiorna | `docker compose logs server`: per ogni Scuola da cui non si riesce a scaricare c'è una riga con il suo identificativo e il motivo |
| Un cambiamento arriva alle altre Scuole solo dopo un'ora | Il segnale non parte o non arriva. `docker compose logs server` delle due Scuole, e `select jobname from cron.job;` deve mostrare `federazione-segnali` |
| Un'Adesione tolta, o il nome di chi ha eliminato l'account, resta in un'altra Scuola | `docker compose logs server`: finché l'altra Scuola non conferma, ogni 10 minuti c'è una riga "Adesioni da togliere" con il suo identificativo e il motivo. Si sistema da sola quando risponde. `select scuola_id, count(*) from rimozioni_altrove group by 1;` dice quante ne mancano |
| "Non ci riconosce" su **tutte** le altre | La chiave privata non corrisponde alla pubblica nell'elenco, o la Scuola è stata Sospesa da poco |
| "Non ci riconosce" su **una** sola | Quella Scuola non legge l'elenco: avvisa chi la gestisce |
| "La tua Scuola è Sospesa" | L'ha sospesa l'associazione: rivolgiti a lei |
| "Scambi in pausa" | Da almeno 24 ore la lettura dell'elenco non riesce: `docker compose logs server`, e controlla `FEDERAZIONE_ELENCO_URL` e `FEDERAZIONE_CHIAVE_ASSOCIAZIONE`. Riprende da sola |
| "Non raggiungibile" | Il server dell'altra Scuola è spento o non è raggiungibile da Internet, o il suo certificato è scaduto |
| "Versione diversa" | Una delle due Scuole deve aggiornare l'installazione. Se succede con tutte le altre, è la tua |

### Sostituire la chiave di una Scuola

Serve se la chiave privata è persa o esposta, o quando chi la conosceva lascia l'incarico. Ogni Scuola ha una sola chiave valida alla volta: durante il cambio le altre rifiutano le sue richieste per qualche minuto. La bacheca interna non si ferma.

1. **La Scuola** crea una coppia nuova con `docker compose exec server node --experimental-strip-types scripts/federazione/elenco.ts chiavi`, salva la privata nel gestore e manda la **pubblica** all'associazione. Non cambia ancora `.env`.
2. **L'associazione** verifica la richiesta con una telefonata, poi cambia la chiave con `modifica … <id> --chiave "<chiave pubblica nuova>"`, controlla e pubblica l'elenco. L'identificativo resta lo stesso.
3. **La Scuola** aspetta 10 minuti, poi mette la privata nuova in `FEDERAZIONE_CHIAVE_PRIVATA`, in `.env`, e lancia `./bacheca avvia`.
4. Un Referente controlla che le altre Scuole siano "Raggiungibili", poi si cancella la chiave vecchia dal gestore. Non va mai riusata.

### Se la chiave privata di una Scuola è stata esposta

Chi la ha può fingersi quella Scuola con tutte le altre: leggere ciò che le è Condiviso e agire a nome dei suoi Membri. Non può entrare nella sua bacheca né leggerne il database. **Ogni minuto conta: si comincia dall'elenco, non dall'installazione.**

1. **Subito, per telefono,** la Scuola avvisa l'associazione, che avvisa lo sviluppatore.
2. L'associazione rende inutile la chiave esposta:
   - se la Scuola può creare subito le chiavi nuove, segui "Sostituire la chiave di una Scuola" **senza aspettare** al passo 3: cambia `.env` appena l'elenco è pubblicato
   - se non può, o se non è chiaro chi controlla la sua installazione, **sospendila** con `sospendi`. Le sue Copie spariscono dalle altre Scuole e le Adesioni tra lei e le altre si chiudono, e non tornano: per questo è la seconda scelta. Si riammette quando la chiave nuova è nell'elenco.
3. Le Scuole raggiungibili smettono di accettare la chiave vecchia entro 10 minuti. Chiedi a ogni Scuola di controllare, con `./bacheca sql`, che `select numero, letto_il from elenco_federazione;` mostri il numero dell'elenco nuovo: chi è rimasto a quello vecchio accetta ancora la chiave esposta.
4. Cerca da dove è uscita. Se era il server o il gestore delle password, è uscito probabilmente anche il resto di `.env`: segui la sezione 8.
5. È una possibile **violazione dei dati**: segui la sezione 8, per la Scuola e per quelle con cui scambiava dati.
