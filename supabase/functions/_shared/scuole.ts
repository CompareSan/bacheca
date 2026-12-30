// L'ingresso per i server delle altre Scuole. Riconosce chi chiama solo dalla firma: le sessioni degli
// Utenti qui non valgono niente. Quello per gli Utenti è in utente.ts.
import { messaggi, messaggiPrivati, nonLetti, scrivi } from "./conversazioni.ts";
import { riceviSegnalazione } from "./segnalazioni.ts";
import { chiHaAderito, riceviAdesione, statoAdesioni, togliAdesione } from "./adesioni.ts";
import {
  type ConfigurazioneScuola, MASSIMO_RICHIESTA, PROTOCOLLO, RIFIUTI, type Richiesta, type Rifiuto, VALIDITA_MS,
  eUuid, firmaRichiestaValida, leggiCorpo, scuolaCollegata,
} from "./richieste.ts";
import { type Server, messaggioPerLog, rispondiJson } from "./server.ts";

/** Quanto può essere avanti l'orologio di chi manda. Se è indietro, la richiesta scade prima. */
const ANTICIPO_MS = 60_000;

/**
 * Una cosa che le altre Scuole possono chiedere a questa. `mittente` è la Scuola che ha firmato:
 * un'operazione agisce solo per i Membri di quella, qualunque cosa dica il contenuto, che va controllato.
 * Non riceve la rete: una Scuola che risponde non ne chiama altre, quindi due che si chiamano insieme
 * non si aspettano a vicenda e una richiesta non ne genera altre all'infinito.
 */
type Operazione = (mittente: string, contenuto: unknown, server: Pick<Server, "db" | "adesso">) => Promise<unknown>;

const OPERAZIONI: Record<string, Operazione> = {
  raggiungibile: async () => true,
  annunci_condivisi: (_mittente, _contenuto, { db }) => db.rpc("annunci_condivisi", {}),
  // I Condivisi di chi manda sono cambiati. Il contenuto si ignora: lo scaricamento parte dopo, a parte.
  segnale: async (mittente, _contenuto, { db, adesso }) => {
    await db.rpc("ricevi_segnale", { p_scuola: mittente, p_adesso: adesso().toISOString() });
  },
  aderisci: riceviAdesione,
  togli_adesione: togliAdesione,
  stato_adesioni: statoAdesioni,
  chi_ha_aderito: chiHaAderito,
  messaggi,
  scrivi,
  non_letti: nonLetti,
  messaggi_privati: messaggiPrivati,
  segnalazione: riceviSegnalazione,
};

class RichiestaRifiutata extends Error {
  readonly motivo: Rifiuto;
  constructor(motivo: Rifiuto) {
    super(motivo);
    this.motivo = motivo;
  }
}

export async function gestisciScuole(req: Request, server: Server & ConfigurazioneScuola): Promise<Response> {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  try {
    const { mittente, operazione, contenuto } = await verifica(req, server);
    const { db, adesso } = server;
    return rispondiJson(200, { risposta: (await OPERAZIONI[operazione](mittente, contenuto, { db, adesso })) ?? null });
  } catch (e) {
    if (e instanceof RichiestaRifiutata) {
      console.warn(`Richiesta di un'altra Scuola rifiutata: ${e.motivo}`);
      return rispondiJson(RIFIUTI[e.motivo], { errore: e.motivo });
    }
    console.error(`Richiesta di un'altra Scuola: ${messaggioPerLog(e)}`);
    return rispondiJson(500, { errore: "errore" });
  }
}

/** L'ordine conta: prima della firma non si scrive niente e non si dice perché si rifiuta. */
async function verifica(req: Request, server: Server & ConfigurazioneScuola): Promise<Richiesta> {
  const rifiuta = (motivo: Rifiuto): never => { throw new RichiestaRifiutata(motivo); };

  let corpo: string, r: Partial<Richiesta> | null;
  try {
    corpo = await leggiCorpo(req.body, MASSIMO_RICHIESTA);
    r = JSON.parse(corpo);
  } catch {
    return rifiuta("non_valida");
  }
  if (!Number.isSafeInteger(r?.protocollo)) return rifiuta("non_valida");
  // Prima della firma, perché un'altra versione può firmare in un altro modo.
  if (r!.protocollo !== PROTOCOLLO) return rifiuta("versione");

  const { mittente, destinatario, operazione, inviata, id } = r!;
  const scuola = await scuolaCollegata(server, mittente);
  if (!scuola || !(await firmaRichiestaValida(corpo, req.headers.get("x-firma") ?? "", scuola.chiave)))
    return rifiuta("non_riconosciuta");

  if (destinatario !== server.idScuola) return rifiuta("altro_destinatario");
  const partita = typeof inviata === "string" ? Date.parse(inviata) : NaN;
  if (Number.isNaN(partita) || !eUuid(id) || typeof operazione !== "string") return rifiuta("non_valida");
  const eta = server.adesso().getTime() - partita;
  if (eta > VALIDITA_MS || eta < -ANTICIPO_MS) return rifiuta("scaduta");
  if (!Object.hasOwn(OPERAZIONI, operazione)) return rifiuta("operazione_sconosciuta");

  const nuova = await server.db.rpc("registra_richiesta", {
    p_mittente: mittente, p_id: id, p_scade: new Date(partita + VALIDITA_MS).toISOString(),
  });
  return nuova ? (r as Richiesta) : rifiuta("ripetuta");
}
