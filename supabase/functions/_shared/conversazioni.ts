// Le Conversazioni con un'altra Scuola (ADR 0004). I Messaggi stanno solo nella Scuola che ospita
// l'Annuncio: quella di chi ha aderito da fuori li inoltra e basta. Qui non si scrivono nel database né nei
// log, nemmeno quando qualcosa non va.
import { campi, eNomeAbbreviato } from "./controlli.ts";
import { ErroreUtente } from "./errore-utente.ts";
import { type ServerScuola, ErroreScuola, chiamaScuola, eUuid } from "./richieste.ts";
import { ErroreServer, type Server } from "./server.ts";

/** Un Messaggio come lo legge chi ha aderito da fuori. */
export interface MessaggioAltrove {
  id: number;
  /** Nome e iniziale del cognome; null = "Utente di" seguito dalla Scuola, o "Utente rimosso" senza Scuola. */
  nome: string | null;
  /** La Scuola di chi l'ha scritto; null = "Utente rimosso". */
  scuola: string | null;
  personale: boolean;
  /** L'ha scritto chi legge. */
  tu: boolean;
  testo: string;
  /** Lo vede ancora solo perché l'ha scritto lui. */
  nascosto: boolean;
  created_at: string;
}

export type EsitoConversazione =
  | { esito: "ok"; scrivere: boolean; messaggi: MessaggioAltrove[]; nascosti: number[]; altri: boolean }
  | { esito: "non_disponibile" | "non_raggiungibile" };

export type EsitoScrittura =
  | { esito: "ok"; id: number }
  | { esito: "sola_lettura" | "non_disponibile" | "non_valido" | "non_raggiungibile" };

/** Più lungo non lo accetta il database che ospita: inutile mandarlo. */
const MASSIMO_TESTO = 2000;

// ─────────────────────────────────────────── La Scuola di chi ha aderito

/** I Messaggi dopo `dopo`, per un proprio Membro: passano e non si conservano. */
export async function conversazioneAltrove(utente: string, dati: unknown, server: ServerScuola): Promise<EsitoConversazione> {
  const { dove, persona, scrivere } = await chi(utente, dati, server);
  const dopo = leggiDopo(dati);
  if (!persona) return { esito: "non_disponibile" };
  const r = await chiediMessaggi(server, dove.scuola, "messaggi", { ...indirizzo(dove, persona), dopo });
  return r.esito === "ok" ? { ...r, scrivere: r.scrivere && scrivere } : r;
}

/**
 * Per un Referente: i Messaggi della Conversazione privata di un Membro in un'altra Scuola. Passano e non si
 * conservano, come per il Membro. Le Conversazioni di gruppo ospitate altrove non le legge.
 */
export async function conversazioneMembroAltrove(utente: string, dati: unknown, server: ServerScuola): Promise<EsitoConversazione> {
  const { adesione } = campi(dati);
  if (!Number.isSafeInteger(adesione)) throw new ErroreUtente("non_valida");
  const dopo = leggiDopo(dati);
  const dove = (await server.db.rpc("conversazione_privata_membro", { p_utente: utente, p_adesione: adesione })) as
    { scuola: string; annuncio: string; persona: string | null } | null;
  if (!dove) throw new ErroreUtente("non_permesso");
  if (!dove.persona) return { esito: "non_disponibile" };
  return chiediMessaggi(server, dove.scuola, "messaggi_privati", { annuncio: dove.annuncio, persona: dove.persona, dopo });
}

function leggiDopo(dati: unknown): number {
  const { dopo } = campi(dati);
  if (!Number.isSafeInteger(dopo) || (dopo as number) < 0) throw new ErroreUtente("non_valida");
  return dopo as number;
}

async function chiediMessaggi(server: ServerScuola, scuola: string, operazione: string, contenuto: unknown): Promise<EsitoConversazione> {
  let r: unknown;
  try {
    r = await chiamaScuola(server, scuola, operazione, contenuto);
  } catch (e) {
    if (!(e instanceof ErroreScuola)) throw e;
    return { esito: "non_raggiungibile" };
  }
  if (r === null) return { esito: "non_disponibile" };
  const { scrivere, messaggi, nascosti, altri } = campi(r);
  // Una risposta che non si capisce vale come nessuna risposta.
  if (typeof scrivere !== "boolean" || typeof altri !== "boolean" || !Array.isArray(messaggi) || !messaggi.every(eMessaggio)
    || !Array.isArray(nascosti) || !nascosti.every(Number.isSafeInteger)) return { esito: "non_raggiungibile" };
  return {
    esito: "ok", scrivere, altri, nascosti,
    messaggi: messaggi.map(({ id, nome, scuola, personale, tu, testo, nascosto, created_at }) =>
      ({ id, nome, scuola, personale, tu, testo, nascosto, created_at })),
  };
}

/**
 * Scrive per un proprio Membro. `invio` lo sceglie l'app e lo tiene finché il Messaggio non parte: se la
 * risposta si perde e si riprova, l'altra Scuola non lo raddoppia. Niente resta in coda.
 */
export async function scriviAltrove(utente: string, dati: unknown, server: ServerScuola): Promise<EsitoScrittura> {
  const { dove, persona, scrivere } = await chi(utente, dati, server);
  const { invio, testo } = campi(dati);
  if (!eUuid(invio) || typeof testo !== "string") throw new ErroreUtente("non_valida");
  if ([...testo].length > MASSIMO_TESTO || testo.includes("\0")) return { esito: "non_valido" };
  if (!persona) return { esito: "non_disponibile" };
  if (!scrivere) return { esito: "sola_lettura" };
  let r: unknown;
  try {
    r = await chiamaScuola(server, dove.scuola, "scrivi", { ...indirizzo(dove, persona), invio, testo });
  } catch (e) {
    if (!(e instanceof ErroreScuola)) throw e;
    return { esito: "non_raggiungibile" };
  }
  const { esito, id } = campi(r);
  if (esito === "ok" && Number.isSafeInteger(id)) return { esito, id: id as number };
  if (esito === "sola_lettura" || esito === "non_disponibile" || esito === "non_valido") return { esito };
  return { esito: "non_raggiungibile" };
}

/** Una Conversazione di un'altra Scuola con Messaggi non letti, con gli indirizzi da cui si apre. */
export interface NonLettiAltrove { scuola: string; non_letti: number; dove: { annuncio: string; gruppo: boolean }[] }

/**
 * I non letti di un proprio Membro: una richiesta per ogni Scuola in cui ha aderito, tutte insieme, così
 * una che non risponde (in `spente`) non ferma le altre. Arrivano solo numeri.
 */
export async function nonLettiAltrove(
  utente: string, _: unknown, server: ServerScuola,
): Promise<{ conversazioni: NonLettiAltrove[]; spente: string[] }> {
  const perScuola = (await server.db.rpc("adesioni_da_confrontare", { p_utente: utente })) as
    { scuola: string; adesioni: { annuncio: string; persona: string }[] }[] | null;
  if (!perScuola) throw new ErroreUtente("non_permesso");
  const conversazioni: NonLettiAltrove[] = [], spente: string[] = [];
  await Promise.all(perScuola.map(async ({ scuola, adesioni }) => {
    try {
      const r = await chiamaScuola(server, scuola, "non_letti", adesioni.map(({ annuncio, persona }) => ({ annuncio, persona })));
      // Una risposta che non si capisce vale come nessuna risposta.
      if (!Array.isArray(r) || !r.every(eNonLetti)) throw new ErroreScuola("non_raggiungibile");
      for (const { non_letti, dove } of r)
        conversazioni.push({ scuola, non_letti, dove: dove.map(({ annuncio, gruppo }) => ({ annuncio, gruppo })) });
    } catch (e) {
      if (!(e instanceof ErroreScuola)) throw e;
      spente.push(scuola);
    }
  }));
  return { conversazioni, spente };
}

function eNonLetti(x: unknown): x is Omit<NonLettiAltrove, "scuola"> {
  const { non_letti, dove } = campi(x);
  return Number.isSafeInteger(non_letti) && (non_letti as number) > 0 && Array.isArray(dove)
    && dove.every((d) => eUuid(campi(d).annuncio) && typeof campi(d).gruppo === "boolean");
}

interface Dove { scuola: string; annuncio: string; gruppo: boolean }

/**
 * L'identificativo con cui l'altra Scuola conosce il Membro; null se non ha (più) aderito. `scrivere` è
 * false quando la propria Scuola è in sola lettura, perché non ha Referenti.
 */
async function chi(
  utente: string, dati: unknown, server: ServerScuola,
): Promise<{ dove: Dove; persona: string | null; scrivere: boolean }> {
  const { scuola, annuncio, gruppo } = campi(dati);
  if (!eUuid(scuola) || !eUuid(annuncio) || typeof gruppo !== "boolean") throw new ErroreUtente("non_valida");
  const mia = (await server.db.rpc("persona_altrove", { p_utente: utente, p_scuola: scuola, p_annuncio: annuncio })) as
    { persona: string | null; scrivere: boolean } | null;
  if (!mia) throw new ErroreUtente("non_permesso");
  return { dove: { scuola, annuncio, gruppo }, persona: mia.persona, scrivere: mia.scrivere };
}

const indirizzo = ({ annuncio, gruppo }: Dove, persona: string) => ({ annuncio, gruppo, persona });

function eMessaggio(x: unknown): x is MessaggioAltrove {
  const { id, nome, scuola, personale, tu, testo, nascosto, created_at } = campi(x);
  return Number.isSafeInteger(id) && (nome === null || eNomeAbbreviato(nome)) && (scuola === null || eUuid(scuola))
    && typeof personale === "boolean" && typeof tu === "boolean" && typeof nascosto === "boolean"
    && typeof testo === "string" && [...testo].length <= MASSIMO_TESTO
    && typeof created_at === "string" && !Number.isNaN(Date.parse(created_at));
}

// ─────────────────────────────────────────── La Scuola che ospita
// `mittente` è la Scuola che ha firmato: agisce solo per le sue persone.

type ServerOspite = Pick<Server, "db" | "adesso">;

export async function messaggi(mittente: string, contenuto: unknown, { db, adesso }: ServerOspite): Promise<unknown> {
  const { dopo } = campi(contenuto);
  if (!Number.isSafeInteger(dopo)) throw new ErroreServer("Conversazione non valida");
  return db.rpc("messaggi_per", { ...leggiIndirizzo(mittente, contenuto), p_dopo: dopo, p_adesso: adesso().toISOString() });
}

export async function scrivi(mittente: string, contenuto: unknown, { db, adesso }: ServerOspite): Promise<unknown> {
  const { invio, testo } = campi(contenuto);
  if (!eUuid(invio) || typeof testo !== "string") throw new ErroreServer("Messaggio non valido");
  // Postgres non accetta il carattere nullo in un testo.
  if (testo.includes("\0")) return { esito: "non_valido" };
  return db.rpc("scrivi_messaggio_da_fuori", {
    ...leggiIndirizzo(mittente, contenuto), p_invio: invio, p_testo: testo, p_adesso: adesso().toISOString(),
  });
}

/** Più Adesioni di così in una Scuola sola non ne ha nessuno: è una richiesta sbagliata. */
const MASSIMO_ADESIONI = 500;

export async function nonLetti(mittente: string, contenuto: unknown, { db, adesso }: ServerOspite): Promise<unknown> {
  if (!Array.isArray(contenuto) || contenuto.length > MASSIMO_ADESIONI
    || !contenuto.every((x) => eUuid(campi(x).annuncio) && eUuid(campi(x).persona)))
    throw new ErroreServer("Adesioni non valide");
  return db.rpc("non_letti_per", {
    p_scuola: mittente, p_adesioni: contenuto.map((x) => ({ annuncio: x.annuncio, persona: x.persona })),
    p_adesso: adesso().toISOString(),
  });
}

/**
 * Per i Referenti della Scuola che firma, che lo afferma: da qui non si può verificare chi sono. Si verifica
 * che la persona sia sua e che la Conversazione sia privata (messaggi_privati_per).
 */
export async function messaggiPrivati(mittente: string, contenuto: unknown, { db, adesso }: ServerOspite): Promise<unknown> {
  const { annuncio, persona, dopo } = campi(contenuto);
  if (!eUuid(annuncio) || !eUuid(persona) || !Number.isSafeInteger(dopo)) throw new ErroreServer("Conversazione non valida");
  return db.rpc("messaggi_privati_per", {
    p_scuola: mittente, p_annuncio: annuncio, p_persona: persona, p_dopo: dopo, p_adesso: adesso().toISOString(),
  });
}

function leggiIndirizzo(mittente: string, contenuto: unknown) {
  const { annuncio, persona, gruppo } = campi(contenuto);
  if (!eUuid(annuncio) || !eUuid(persona) || typeof gruppo !== "boolean") throw new ErroreServer("Conversazione non valida");
  return { p_scuola: mittente, p_annuncio: annuncio, p_persona: persona, p_gruppo: gruppo };
}
