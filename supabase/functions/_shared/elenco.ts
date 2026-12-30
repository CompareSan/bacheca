// L'elenco delle Scuole ammesse: come l'associazione lo firma e come una Scuola lo legge (ADR 0004).
import { chiavePubblicaValida, firma, firmaValida } from "./firma.ts";
import { ErroreServer, type Server } from "./server.ts";

export interface ScuolaInElenco {
  /** UUID che non cambia mai, nemmeno se cambiano nome, indirizzo o chiave. */
  id: string;
  nome: string;
  /** Solo l'origine, es. "https://bacheca.scuola.it": il percorso lo aggiunge chi scrive a quella Scuola. */
  indirizzo: string;
  chiave: string;
  stato: "ammessa" | "sospesa";
  /**
   * Quante volte è stata sospesa in tutto; non diminuisce mai. Chi si perde sospensione e riammissione
   * tra due letture lo scopre da qui: ciò che una sospensione chiude non deve tornare.
   */
  sospensioni: number;
}

export interface Elenco {
  numero: number;
  data: string;
  scuole: ScuolaInElenco[];
}

/** Il file pubblicato. L'elenco è testo dentro il JSON: la firma vale per quei byte esatti. */
interface FileFirmato {
  elenco: string;
  firma: string;
}

export async function firmaElenco(elenco: Elenco, privata: string): Promise<string> {
  const testo = JSON.stringify(elenco);
  const file: FileFirmato = { elenco: testo, firma: await firma(testo, privata) };
  return JSON.stringify(file, null, 2) + "\n";
}

/** Controlla la firma e restituisce il testo firmato. Prima di questo controllo niente è affidabile. */
export async function testoFirmato(file: string, pubblica: string): Promise<string> {
  const busta = daJson(file) as Partial<FileFirmato> | null;
  if (typeof busta?.elenco !== "string" || typeof busta.firma !== "string")
    throw new ErroreServer("L'elenco non è firmato");
  if (!(await firmaValida(busta.elenco, busta.firma, pubblica)))
    throw new ErroreServer("La firma dell'elenco non è valida");
  return busta.elenco;
}

export function leggiElenco(testo: string): Elenco {
  const elenco = daJson(testo) as Elenco | null;
  if (!Number.isSafeInteger(elenco?.numero) || elenco!.numero < 1) throw new ErroreServer("Numero dell'elenco non valido");
  if (typeof elenco!.data !== "string" || Number.isNaN(Date.parse(elenco!.data)))
    throw new ErroreServer("Data dell'elenco non valida");
  if (!Array.isArray(elenco!.scuole)) throw new ErroreServer("L'elenco non contiene le Scuole");
  elenco!.scuole.forEach((s, i) => {
    const errore = erroreScuola(s);
    if (errore) throw new ErroreServer(`Scuola n. ${i + 1}: ${errore}`);
  });
  for (const campo of ["id", "indirizzo", "chiave"] as const)
    if (new Set(elenco!.scuole.map((s) => s[campo])).size < elenco!.scuole.length)
      throw new ErroreServer(`Due Scuole hanno lo stesso valore in "${campo}"`);
  return elenco!;
}

function erroreScuola(s: Partial<ScuolaInElenco> | null): string | null {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(String(s?.id))) return "identificativo non valido";
  if (typeof s!.nome !== "string" || s!.nome !== s!.nome.trim() || s!.nome.length < 1 || s!.nome.length > 60)
    return "il nome deve avere da 1 a 60 caratteri";
  if (typeof s!.indirizzo !== "string" || !indirizzoValido(s!.indirizzo))
    return "l'indirizzo deve essere come https://bacheca.scuola.it, senza altro dopo";
  if (typeof s!.chiave !== "string" || !chiavePubblicaValida(s!.chiave)) return "chiave pubblica non valida";
  if (s!.stato !== "ammessa" && s!.stato !== "sospesa") return "stato non valido";
  if (!Number.isSafeInteger(s!.sospensioni) || s!.sospensioni! < (s!.stato === "sospesa" ? 1 : 0))
    return "numero di sospensioni non valido";
  return null;
}

const indirizzoValido = (indirizzo: string) =>
  indirizzo.startsWith("https://") && URL.canParse(indirizzo) && new URL(indirizzo).origin === indirizzo;

function daJson(testo: string): unknown {
  try {
    return JSON.parse(testo);
  } catch {
    throw new ErroreServer("L'elenco non è JSON valido");
  }
}

export interface ConfigurazioneElenco {
  urlElenco: string;
  /** Chiave pubblica con cui l'associazione firma l'elenco. */
  chiaveAssociazione: string;
  /** L'identificativo di questa Scuola nell'elenco. */
  idScuola: string;
}

/** Scarica l'elenco e, se è valido e non più vecchio, lo salva. Se lancia un errore resta il precedente. */
export async function aggiornaElenco(server: Server & ConfigurazioneElenco): Promise<void> {
  if (!server.urlElenco || !server.chiaveAssociazione) throw new ErroreServer("Federazione non configurata");
  const testo = await testoFirmato(await scarica(server), server.chiaveAssociazione);
  leggiElenco(testo);
  const salvato = await server.db.rpc("salva_elenco", {
    p_contenuto: testo, p_questa: server.idScuola || null, p_adesso: server.adesso().toISOString(),
  });
  if (!salvato) throw new ErroreServer("L'elenco è più vecchio di quello salvato, o diverso con lo stesso numero");
}

async function scarica({ fetch, urlElenco }: Server & ConfigurazioneElenco): Promise<string> {
  try {
    const risposta = await fetch(urlElenco, { signal: AbortSignal.timeout(20_000) });
    if (risposta.ok) return await risposta.text();
  } catch {
    // Rete, DNS o tempo scaduto: per chi legge i log è lo stesso caso.
  }
  throw new ErroreServer("Elenco non raggiungibile");
}
