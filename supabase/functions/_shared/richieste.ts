// Le richieste tra i server di due Scuole (ADR 0004): come si scrivono, si firmano e si mandano.
// Chi le riceve sta in scuole.ts.
//
// Il corpo è JSON e la firma Ed25519 viaggia a parte, nell'intestazione x-firma. Si firmano, e si
// controllano, i byte esatti del corpo, preceduti da un PREFISSO che non può aprire nessun altro testo
// firmato: l'elenco dell'associazione comincia con "{".
//
// La risposta non è firmata. Chi chiama se ne fida perché arriva via TLS dall'indirizzo scritto
// nell'elenco, che è firmato: per questo i rinvii ad altri indirizzi non si seguono. Vale solo come
// risposta a quella richiesta: non si conserva come prova e non si inoltra a terzi.
import { firma, firmaValida } from "./firma.ts";
import { ErroreServer, type Server } from "./server.ts";

export const PROTOCOLLO = 1;
export const PERCORSO_SCUOLE = "/functions/v1/scuole";
export const VALIDITA_MS = 5 * 60_000;
export const MASSIMO_RICHIESTA = 64 * 1024;
export const MASSIMO_RISPOSTA = 2 * 1024 * 1024;
const ATTESA_MS = 10_000;
const PREFISSO = "123 We Start: richiesta tra Scuole\n";

export interface ConfigurazioneScuola {
  /** L'identificativo di questa Scuola nell'elenco. */
  idScuola: string;
  /** Chiave privata di questa Scuola. Sta solo nei secret dell'installazione. */
  chiavePrivata: string;
}

/** Il server di una Scuola che ne può chiamare altre. */
export type ServerScuola = Server & ConfigurazioneScuola;

export interface Richiesta {
  protocollo: number;
  mittente: string;
  destinatario: string;
  operazione: string;
  contenuto: unknown;
  /** Data ISO dell'orologio di chi manda. */
  inviata: string;
  /** Diverso a ogni invio, anche quando si ripete la stessa operazione. */
  id: string;
}

export async function firmaRichiesta(richiesta: Richiesta, privata: string): Promise<{ corpo: string; firma: string }> {
  const corpo = JSON.stringify(richiesta);
  try {
    return { corpo, firma: await firma(PREFISSO + corpo, privata) };
  } catch {
    throw new ErroreServer("La chiave privata della Scuola manca o non è valida");
  }
}

export const firmaRichiestaValida = (corpo: string, firmaBase64: string, pubblica: string) =>
  firmaValida(PREFISSO + corpo, firmaBase64, pubblica);

/** I motivi per cui una Scuola rifiuta una richiesta, con lo stato HTTP. */
export const RIFIUTI = {
  non_valida: 400,
  versione: 400,
  // Uno solo per mittente sconosciuto, Sospeso o firma sbagliata: a un estraneo non si dice altro.
  non_riconosciuta: 401,
  // Da qui in poi chi chiama è una Scuola ammessa, riconosciuta dalla firma.
  altro_destinatario: 403,
  scaduta: 403,
  operazione_sconosciuta: 404,
  ripetuta: 409,
} as const;
export type Rifiuto = keyof typeof RIFIUTI;

const PROBLEMI = {
  non_collegata: "Le due Scuole non possono scambiarsi richieste",
  non_raggiungibile: "La Scuola non risponde",
  versione: "La Scuola usa una versione diversa del protocollo",
  rifiutata: "La Scuola ha rifiutato la richiesta",
} as const;
export type Problema = keyof typeof PROBLEMI;

/** Una richiesta a un'altra Scuola che non è riuscita. */
export class ErroreScuola extends ErroreServer {
  readonly problema: Problema;
  constructor(problema: Problema, rifiuto?: Rifiuto) {
    super(PROBLEMI[problema] + (rifiuto ? `: ${rifiuto}` : ""));
    this.problema = problema;
  }
}

export const eUuid = (x: unknown): x is string =>
  typeof x === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);

/**
 * Indirizzo e chiave di una Scuola, dall'elenco. null se con lei non ci si scambia niente: è l'unico
 * posto in cui si decide, per le richieste che partono e per quelle che arrivano.
 */
export async function scuolaCollegata({ db, adesso }: Pick<Server, "db" | "adesso">, id: unknown) {
  if (!eUuid(id)) return null;
  const scuola = await db.rpc("scuola_collegata", { p_scuola: id, p_adesso: adesso().toISOString() });
  return scuola as { indirizzo: string; chiave: string } | null;
}

/**
 * Chiede un'operazione a un'altra Scuola e ne restituisce la risposta, o lancia ErroreScuola. Non
 * ritenta mai. Se la risposta si perde, l'operazione può essere avvenuta lo stesso: chi la ripete deve
 * poterlo fare senza danni.
 */
export async function chiamaScuola(
  server: Server & ConfigurazioneScuola, scuola: string, operazione: string, contenuto: unknown = null,
): Promise<unknown> {
  const collegata = await scuolaCollegata(server, scuola);
  if (!collegata) throw new ErroreScuola("non_collegata");
  const { corpo, firma } = await firmaRichiesta({
    protocollo: PROTOCOLLO,
    mittente: server.idScuola,
    destinatario: scuola,
    operazione,
    contenuto,
    inviata: server.adesso().toISOString(),
    id: crypto.randomUUID(),
  }, server.chiavePrivata);

  let stato: number, risposta: { risposta?: unknown; errore?: unknown } | null;
  try {
    const r = await server.fetch(collegata.indirizzo + PERCORSO_SCUOLE, {
      method: "POST",
      headers: { "content-type": "application/json", "x-firma": firma },
      body: corpo,
      redirect: "manual",
      signal: AbortSignal.timeout(ATTESA_MS),
    });
    stato = r.status;
    risposta = JSON.parse(await leggiCorpo(r.body, MASSIMO_RISPOSTA));
  } catch {
    // Rete, tempo scaduto, risposta troppo grande o che non è nostra: per chi chiama è lo stesso caso.
    throw new ErroreScuola("non_raggiungibile");
  }
  if (stato === 200 && risposta?.risposta !== undefined) return risposta.risposta;
  // Dell'altra Scuola si usa solo un codice che conosciamo, mai un testo libero.
  const rifiuto = (Object.keys(RIFIUTI) as Rifiuto[]).find((c) => c === risposta?.errore && RIFIUTI[c] === stato);
  if (!rifiuto) throw new ErroreScuola("non_raggiungibile");
  throw new ErroreScuola(rifiuto === "versione" ? "versione" : "rifiutata", rifiuto);
}

/**
 * Legge un corpo fino al massimo di byte indicato. Lancia un errore se è più grande o se non è UTF-8
 * esatto: così a un testo corrisponde una sola sequenza di byte, quella firmata.
 */
export async function leggiCorpo(corpo: ReadableStream<Uint8Array> | null, massimo: number): Promise<string> {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const lettore = corpo?.getReader();
  let testo = "";
  for (let byte = 0; lettore; ) {
    const { done, value } = await lettore.read();
    if (done) break;
    byte += value.length;
    if (byte > massimo) {
      lettore.cancel().catch(() => {});
      throw new ErroreServer("Corpo troppo grande");
    }
    testo += decoder.decode(value, { stream: true });
  }
  return testo + decoder.decode();
}
