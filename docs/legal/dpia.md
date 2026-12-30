# Valutazione d'impatto (DPIA): bacheca 123 We Start, pilota

_Art. 35 GDPR. Bozza 0.1 per la revisione dell'associazione; la firma il/la presidente. Va rivista alla fine del pilota e a ogni cambiamento del trattamento (nuove funzioni come le notifiche, nuovi fornitori, apertura ad altre Comunità)._

## 1. Perché la facciamo

L'elenco del Garante dei trattamenti che richiedono una DPIA comprende (punto 6) i "trattamenti non occasionali di dati relativi a soggetti vulnerabili (minori…)". La bacheca tratta in modo continuativo dati di Utenti dai 14 anni in su, quindi anche di minorenni. L'elenco non prevede una soglia di dimensione, perciò la facciamo anche per un pilota di 10–30 persone.

## 2. Descrizione del trattamento

- **Cos'è:** una bacheca web chiusa. I gruppi dell'associazione (Comunità) la usano per:
  - proporre attività (Proposte)
  - cercare esperti o materiali (Richieste)
  - aderire (Adesioni)
  - parlarsi (Conversazioni)
  - raccontare i progetti conclusi (Racconti, con al massimo 5 foto)
- **Chi la usa:** il pilota coinvolge un gruppo di 10–30 persone già esistente, che si conosce di persona. Ognuno entra con il proprio account Google e il link d'invito della Comunità.
- **Dati:** sono descritti nel [registro](registro.md), trattamenti 1–8. Niente dati particolari (art. 9): l'associazione non ha carattere religioso, filosofico o politico. Non conserviamo la data di nascita.
- **Fornitori:** Supabase (dati in Irlanda), Cloudflare e GitHub (solo copie cifrate). Google è titolare autonomo per l'accesso.
- **Ruoli:**
  - la/il presidente risponde del trattamento
  - lo sviluppatore volontario gestisce la parte tecnica
  - i Referenti moderano la propria Comunità

## 3. Necessità e proporzionalità

### Base giuridica: valutazione del legittimo interesse (art. 6.1.f)

1. **Interesse legittimo.** L'associazione vuole dare ai suoi gruppi uno strumento proprio per organizzare attività tra pari. È lo scopo stesso dell'associazione.
2. **Necessità.** Senza nome e appartenenza alle Comunità la bacheca non può funzionare. Raccogliamo solo quello che serve:
   - niente data di nascita
   - niente telefono
   - niente posizione
   - niente dati di navigazione per statistiche
3. **Bilanciamento.** Molti interessati sono minorenni, e questo pesa a loro favore. Lo compensano:
   - un ambiente chiuso, visibile solo alla propria Comunità
   - un gruppo che si conosce di persona
   - nessuna pubblicità, profilazione o vendita di dati
   - moderazione da parte di Referenti noti
   - l'eliminazione dell'account in autonomia
   - la cancellazione su richiesta senza motivazione per chi ha meno di 18 anni
   - il diritto di opposizione
   - un'informativa scritta per essere capita da un/una 14enne

   Un membro si aspetta ragionevolmente che i suoi contenuti siano visti dal proprio gruppo.
4. **Conclusione.** L'interesse prevale, con le misure indicate.

Il consenso è stato scartato perché la regola dei 14 anni (art. 2-quinquies D.Lgs. 196/2003) riguarda i servizi della società dell'informazione, e non è chiaro che una bacheca gratuita di un ente non profit lo sia. Il contratto è stato scartato per la capacità limitata dei minorenni.

### Altri principi

- **Minimizzazione:** l'età è autodichiarata e si salva solo il momento della conferma. Le foto sono ridotte a 1600 px e 2 MB.
- **Conservazione:** fino all'eliminazione dell'account. Le copie cifrate restano 90 giorni. Se la bacheca chiude, cancelliamo tutto entro 3 mesi.
- **Trasparenza:** [informativa](privacy.md) e [condizioni d'uso](termini.md), accettate al primo accesso con la versione salvata.
- **Diritti:** si esercitano scrivendo all'email dell'associazione. Si risponde entro 1 mese.

## 4. Rischi e misure

| Rischio | Probabilità | Gravità | Misure | Rischio residuo |
|---|---|---|---|---|
| Un estraneo entra in una Comunità (link d'invito diffuso) | Media | Media | Link rinnovabile dal Referente, rinnovato dopo l'inserimento; il Referente può Rimuovere; gruppo che si conosce | Basso |
| Un minorenne con meno di 14 anni si iscrive mentendo | Bassa | Media | Inserimento di persona; i Referenti conoscono il gruppo; l'account viene eliminato appena lo si scopre | Basso |
| Foto di minorenni o di persone non d'accordo | Media | Alta | Casella obbligatoria al caricamento ("maggiorenni e d'accordo"); regola scritta nelle condizioni; rimozione immediata tramite Referente (Nascondi) e sviluppatore | Basso |
| Contenuti offensivi o bullismo tra pari | Media | Alta | Regole della bacheca; Referenti che Nascondono e Rimuovono; segnalazione ai volontari; sospensione dell'account da parte dell'associazione | Medio: dipende dalla presenza dei Referenti |
| Accesso non autorizzato al database (errore nelle regole di accesso) | Bassa | Alta | Row Level Security testata; collaudo con due utenti prima del pilota; bucket privato con URL firmati | Basso |
| Copie di sicurezza esposte | Bassa | Alta | Cifrate prima del caricamento; chiave custodita dall'associazione e dallo sviluppatore; rotazione della chiave in caso di fuga | Basso |
| Perdita di dati (progetto sospeso o cancellato, nessun backup sul piano gratuito) | Media | Media | Backup due volte a settimana con verifica di ripristino mensile; runbook | Basso |
| Dati letti fuori dall'UE (CDN, assistenza dei fornitori) | Media | Bassa | DPA, SCC, DPF; dati principali in Irlanda | Basso |
| Contenuti che restano dopo l'eliminazione dell'account | Alta | Bassa | Nome tolto ("Utente rimosso"); cancellazione su richiesta, senza motivazione per i minorenni; spiegato nell'informativa | Basso |
| Dipendenza da un solo volontario tecnico | Media | Media | Account intestati all'associazione; runbook; best effort dichiarato | Medio |

## 5. Conclusione

Con le misure indicate, il rischio residuo è **accettabile**. Non serve la consultazione preventiva del Garante (art. 36).

Firmato: Carolina Goretti, presidente, data: ____________.
