// Logica pura del pannello Conversazione nei Dettagli di una Proposta (GLOSSARY.md, "Conversazioni").
// Chi può leggere e scrivere lo decide il database: qui solo come mostrarlo.
import type { Stato, Tipo } from "./annuncio";

export interface Messaggio {
  id: number;
  autore_id: string | null;
  /** Chi l'ha scritto da un'altra Scuola (aderenti_da_fuori); di nessuno dei due = "Utente rimosso". */
  persona_id: number | null;
  testo: string;
  /** Tolto dalla vista da un Referente: lo vedono solo il suo autore e i Referenti. */
  nascosto: boolean;
  created_at: string;
}

const MESI = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
const due = (n: number) => String(n).padStart(2, "0");
const stessoGiorno = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "09:05" oggi, "ieri 23:59", "28 nov, 14:00", "28 dic 2025, 14:00" (ora locale). */
export function orarioMessaggio(iso: string, adesso = new Date()): string {
  const d = new Date(iso);
  const ora = `${due(d.getHours())}:${due(d.getMinutes())}`;
  if (stessoGiorno(d, adesso)) return ora;
  const ieri = new Date(adesso.getFullYear(), adesso.getMonth(), adesso.getDate() - 1);
  if (stessoGiorno(d, ieri)) return `ieri ${ora}`;
  const anno = d.getFullYear() === adesso.getFullYear() ? "" : ` ${d.getFullYear()}`;
  return `${d.getDate()} ${MESI[d.getMonth()]}${anno}, ${ora}`;
}

const CHIUSO: Record<Exclude<Stato, "aperto">, string> = {
  concluso: "è Conclusa: la Conversazione resta da rileggere, ma non si scrive più.",
  soddisfatta: "è Soddisfatta: la Conversazione resta da rileggere, ma non si scrive più.",
  ritirato: "è stata Ritirata: la Conversazione è di sola lettura.",
};

/**
 * null se si può scrivere; altrimenti la spiegazione da mostrare sotto il campo disabilitato.
 * `annuncio` è quello d'ancora: la Proposta (gruppo) o la Richiesta (privata).
 */
export function motivoSolaLettura(
  annuncio: { tipo: Tipo; stato: Stato; nascosto: boolean },
  puoScrivere: boolean,
  senzaReferenti = false,
): string | null {
  if (puoScrivere) return null;
  const proposta = annuncio.tipo === "proposta";
  const nome = proposta ? "La Proposta" : "La Richiesta";
  if (annuncio.stato !== "aperto") return `${nome} ${CHIUSO[annuncio.stato]}`;
  if (annuncio.nascosto) return `${nome} è Nascosta: per ora la Conversazione è di sola lettura.`;
  if (senzaReferenti) return "La Scuola ora non ha Referenti: per ora la Conversazione è di sola lettura.";
  return proposta ? "Scrive solo chi partecipa alla Proposta." : "Scrivono solo chi si è offerto e gli Autori.";
}

/**
 * Le Adesioni di una Richiesta di cui l'utente può aprire la Conversazione privata:
 * tutte per l'Autore della Richiesta, (se collegata) l'Autore della Proposta e i Referenti;
 * la propria per chi si è offerto.
 * È solo per mostrare i pulsanti: chi legge cosa lo decide il database.
 */
export function conversazioniPrivate<A extends { utente_id: string | null }>(
  richiesta: { autore_id: string | null; adesioni: A[] },
  proposta: { autore_id: string | null } | undefined,
  me: string,
  referente = false,
): A[] {
  if (referente || richiesta.autore_id === me || proposta?.autore_id === me) return richiesta.adesioni;
  return richiesta.adesioni.filter((a) => a.utente_id === me);
}

/** Aggiunge i Messaggi arrivati (anche in realtime) all'elenco, in ordine e senza doppioni. */
export function unisciMessaggi<M extends Messaggio>(elenco: M[], nuovi: M[]): M[] {
  const perId = new Map(elenco.map((m) => [m.id, m]));
  for (const m of nuovi) perId.set(m.id, m);
  return [...perId.values()].sort((a, b) => a.id - b.id);
}
