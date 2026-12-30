// L'ingresso per gli Utenti di questa Scuola. Riconosce chi chiama solo dalla sessione: le firme delle
// Scuole qui non valgono niente. Quello per gli altri server è in scuole.ts.
import { aderisciAltrove, chiHaAderitoAltrove, mieAdesioniAltrove } from "./adesioni.ts";
import { conversazioneAltrove, conversazioneMembroAltrove, nonLettiAltrove, scriviAltrove } from "./conversazioni.ts";
import { ERRORI, ErroreUtente } from "./errore-utente.ts";
import {
  type ConfigurazioneScuola, ErroreScuola, MASSIMO_RICHIESTA, type Problema, chiamaScuola, leggiCorpo,
} from "./richieste.ts";
import { type Server, messaggioPerLog, rispondiJson } from "./server.ts";

export interface ConfigurazioneUtente {
  /** L'Utente a cui appartiene la sessione, o null se non è valida. */
  utenteDellaSessione: (token: string) => Promise<string | null>;
}
type ServerUtente = Server & ConfigurazioneScuola;

/**
 * Una cosa che l'app può chiedere al server. `utente` viene dalla sessione, che resta valida per un po'
 * anche dopo che l'account è stato eliminato: chi può fare cosa lo decide la RPC nel database.
 */
type Operazione = (utente: string, dati: unknown, server: ServerUtente) => Promise<unknown>;

const OPERAZIONI: Record<string, Operazione> = {
  scuole_raggiungibili: scuoleRaggiungibili,
  aderisci_altrove: aderisciAltrove,
  chi_ha_aderito_altrove: chiHaAderitoAltrove,
  mie_adesioni_altrove: mieAdesioniAltrove,
  conversazione_altrove: conversazioneAltrove,
  scrivi_altrove: scriviAltrove,
  conversazione_membro_altrove: conversazioneMembroAltrove,
  non_letti_altrove: nonLettiAltrove,
};

export async function gestisciUtente(req: Request, server: ServerUtente & ConfigurazioneUtente): Promise<Response> {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  try {
    const token = /^Bearer (\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
    const utente = token ? await server.utenteDellaSessione(token) : null;
    if (!utente) throw new ErroreUtente("accesso");
    const { operazione, dati } = await leggiDomanda(req);
    if (!Object.hasOwn(OPERAZIONI, operazione)) throw new ErroreUtente("operazione_sconosciuta");
    return rispondiJson(200, { risposta: (await OPERAZIONI[operazione](utente, dati, server)) ?? null });
  } catch (e) {
    const codice = e instanceof ErroreUtente ? e.codice : "errore";
    if (codice === "errore") console.error(`Richiesta di un Utente: ${messaggioPerLog(e)}`);
    return rispondiJson(ERRORI[codice], { errore: codice });
  }
}

async function leggiDomanda(req: Request): Promise<{ operazione: string; dati: unknown }> {
  try {
    const { operazione, dati } = JSON.parse(await leggiCorpo(req.body, MASSIMO_RICHIESTA));
    if (typeof operazione === "string") return { operazione, dati };
  } catch {
    // Come se mancasse l'operazione.
  }
  throw new ErroreUtente("non_valida");
}

/** Per i Referenti: prova a chiamare ogni Scuola collegata e dice com'è andata. */
async function scuoleRaggiungibili(
  utente: string, _: unknown, server: ServerUtente,
): Promise<{ id: string; esito: "raggiungibile" | Problema }[]> {
  const scuole = (await server.db.rpc("scuole_da_controllare", {
    p_utente: utente, p_adesso: server.adesso().toISOString(),
  })) as string[] | null;
  if (!scuole) throw new ErroreUtente("non_permesso");
  return Promise.all(scuole.map(async (id) => {
    try {
      await chiamaScuola(server, id, "raggiungibile");
      return { id, esito: "raggiungibile" };
    } catch (e) {
      if (!(e instanceof ErroreScuola)) throw e;
      return { id, esito: e.problema };
    }
  }));
}
