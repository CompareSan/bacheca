// Le Segnalazioni tra Scuole (ADR 0004). La Scuola di chi segnala ne conserva una e ne manda una all'altra,
// finché questa non risponde. Il nome di chi segnala non esce: nel contenuto non c'è.
import { campi, eNomeAbbreviato } from "./controlli.ts";
import { mandaInSospeso } from "./ogni-scuola.ts";
import { type ServerScuola, ErroreScuola, eUuid } from "./richieste.ts";
import type { Server } from "./server.ts";

/** Un Messaggio segnalato, come lo manda la Scuola che lo ospita. */
export interface MessaggioSegnalato {
  /** Nome e iniziale; null = "Utente di" seguito dalla Scuola, o "Utente rimosso" senza Scuola. */
  nome: string | null;
  scuola: string | null;
  personale: boolean;
  testo: string;
  created_at: string;
  /** L'identificativo di chi l'ha scritto, solo se è un Membro della Scuola a cui lo si manda. */
  persona?: string | null;
}

/** Gli stessi limiti del database: un motivo e un Messaggio più lunghi qui non entrano. */
const MASSIMO_MOTIVO = 500;
const MASSIMO_TESTO = 2000;

// ─────────────────────────────────────────── La Scuola di chi segnala

/** Manda alle altre Scuole le Segnalazioni in sospeso. */
export const mandaSegnalazioni = (server: ServerScuola): Promise<void> => mandaInSospeso<{ oggetto: string }>(
  server, "Segnalazioni da mandare", { scuole: "scuole_con_segnalazioni", prendi: "prendi_segnalazione" }, "segnalazione",
  ({ id, contenuto }, r) => {
    const { esito, messaggio } = leggiRisposta(contenuto.oggetto, r);
    return server.db.rpc("segnalazione_mandata", { p_segnalazione: id, p_esito: esito, p_messaggio: messaggio });
  });

/** Una risposta che non si capisce vale come nessuna risposta: si riprova. */
function leggiRisposta(oggetto: string, r: unknown): { esito: "ok" | "rifiutata"; messaggio: MessaggioSegnalato | null } {
  const { esito, messaggio } = campi(r);
  if (esito === "rifiutata") return { esito, messaggio: null };
  if (esito === "ok" && oggetto !== "messaggio") return { esito, messaggio: null };
  if (esito === "ok" && eMessaggio(messaggio, true)) {
    const { nome, scuola, personale, testo, created_at, persona = null } = messaggio;
    return { esito, messaggio: { nome, scuola, personale, testo, created_at, persona } };
  }
  throw new ErroreScuola("non_raggiungibile");
}

// ─────────────────────────────────────────── La Scuola che la riceve
// `mittente` è la Scuola che ha firmato. Il contenuto arriva da fuori: si controlla tutto.

export async function riceviSegnalazione(
  mittente: string, contenuto: unknown, { db, adesso }: Pick<Server, "db" | "adesso">,
): Promise<unknown> {
  const { invio, oggetto, annuncio, motivo, gruppo, messaggio } = campi(contenuto);
  // Rifiutata, e non un errore: chi la manda smette di ripeterla.
  const rifiutata = { esito: "rifiutata" };
  if (!eUuid(invio) || !eUuid(annuncio) || !eTesto(motivo, MASSIMO_MOTIVO)) return rifiutata;
  const comune = { p_scuola: mittente, p_invio: invio, p_annuncio: annuncio, p_motivo: motivo, p_adesso: adesso().toISOString() };
  switch (oggetto) {
    case "annuncio":
      return { esito: await db.rpc("ricevi_segnalazione_annuncio", comune) };
    case "messaggio":
      if (typeof gruppo !== "boolean" || !Number.isSafeInteger(messaggio)) return rifiutata;
      return db.rpc("ricevi_segnalazione_messaggio", { ...comune, p_gruppo: gruppo, p_messaggio: messaggio });
    case "messaggio_tuo": {
      // L'ha scritto un Membro di questa Scuola: la sua Scuola non serve dirla.
      if (!eMessaggio(messaggio, false)) return rifiutata;
      const { nome, personale, testo, created_at, persona = null } = messaggio;
      return { esito: await db.rpc("ricevi_segnalazione_tua", { ...comune, p_messaggio: { nome, personale, testo, created_at, persona } }) };
    }
  }
  return rifiutata;
}

function eMessaggio(x: unknown, conScuola: boolean): x is MessaggioSegnalato {
  const { nome, scuola, personale, testo, created_at, persona } = campi(x);
  return (nome === null || eNomeAbbreviato(nome)) && (!conScuola || scuola === null || eUuid(scuola))
    && (persona === undefined || persona === null || eUuid(persona))
    && typeof personale === "boolean" && eTesto(testo, MASSIMO_TESTO)
    && typeof created_at === "string" && !Number.isNaN(Date.parse(created_at));
}

/** Da 1 al massimo di caratteri senza gli spazi ai bordi, come li conta Postgres; niente carattere nullo. */
const eTesto = (x: unknown, massimo: number): x is string => {
  if (typeof x !== "string" || x.includes("\0")) return false;
  const lunghezza = [...x.replace(/^ +| +$/g, "")].length;
  return lunghezza >= 1 && lunghezza <= massimo;
};
