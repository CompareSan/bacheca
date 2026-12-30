// I lavori che hanno bisogno della rete, pianificati o avviati da un cambiamento. Li fa partire solo il database della Scuola
// (chiama_lavoro), con un segreto. Le risposte sono vuote perché pg_net le conserva per ore.
import { aggiornaStatoAdesioni, faiTogliere } from "./adesioni.ts";
import { aggiornaCopie, aggiornaCopieSegnalate, mandaSegnale } from "./copie.ts";
import { type ConfigurazioneElenco, aggiornaElenco } from "./elenco.ts";
import type { ConfigurazioneScuola } from "./richieste.ts";
import { mandaSegnalazioni } from "./segnalazioni.ts";
import { type Server, messaggioPerLog } from "./server.ts";

type ServerLavori = Server & ConfigurazioneElenco & ConfigurazioneScuola;

const LAVORI: Record<string, (server: ServerLavori) => Promise<void>> = {
  elenco: aggiornaElenco,
  copie: aggiornaCopie,
  "copie-segnalate": aggiornaCopieSegnalate,
  segnale: mandaSegnale,
  adesioni: faiTogliere,
  "stato-adesioni": aggiornaStatoAdesioni,
  segnalazioni: mandaSegnalazioni,
};

const rispondi = (status: number) => new Response(null, { status });

export async function gestisciLavori(
  req: Request,
  server: ServerLavori & { segretoLavori: string },
): Promise<Response> {
  if (req.method !== "POST") return rispondi(405);
  if (!(await stessoSegreto(req.headers.get("x-segreto-lavori") ?? "", server.segretoLavori))) return rispondi(401);
  const lavoro = (await req.json().catch(() => null))?.lavoro;
  if (typeof lavoro !== "string" || !Object.hasOwn(LAVORI, lavoro)) return rispondi(400);
  try {
    await LAVORI[lavoro](server);
    return rispondi(204);
  } catch (e) {
    console.error(`Lavoro ${lavoro}: ${messaggioPerLog(e)}`);
    return rispondi(500);
  }
}

/** Confronta le impronte, così il tempo impiegato non dice quanto il segreto era vicino. Vuoto = mai uguale. */
async function stessoSegreto(ricevuto: string, atteso: string): Promise<boolean> {
  const impronta = async (s: string) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([impronta(ricevuto), impronta(atteso)]);
  return atteso !== "" && a.reduce((diversi, x, i) => diversi | (x ^ b[i]), 0) === 0;
}
