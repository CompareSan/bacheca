// Aderire a un Annuncio di un'altra Scuola: l'avviso prima di confermare, l'esito e chi ha aderito.
// Chi può aderire lo decidono i server delle due Scuole.
import { type Tipo, NOME_TIPO } from "./annuncio";
import type { Copia } from "./altre-scuole";
import { type ScuolaFederazione, nomeScuola } from "./federazione";
import { esc, pulsanteHTML } from "./html";
import { type Membro, nomeAltraScuolaHTML, nomeCompleto, utenteDi } from "./membro";

export type EsitoAdesione =
  | "ok" | "chiuso" | "senza_referenti" | "sola_lettura" | "in_rimozione"
  | "non_raggiungibile" | "non_collegata" | "versione" | "rifiutata";

const NON_RIUSCITA = "L'Adesione non è riuscita";
const ESITI: Record<Exclude<EsitoAdesione, "ok">, string> = {
  chiuso: `${NON_RIUSCITA}: l'Annuncio non è più disponibile.`,
  senza_referenti: `${NON_RIUSCITA}: per ora quella Scuola non accetta Adesioni da altre Scuole.`,
  sola_lettura: `${NON_RIUSCITA}: la tua Scuola ora non ha Referenti, e la bacheca è in sola lettura.`,
  in_rimozione: `${NON_RIUSCITA}. Riprova tra qualche minuto.`,
  non_raggiungibile: `${NON_RIUSCITA}: l'altra Scuola non risponde. Non partirà più tardi da sola: se vuoi, riprova.`,
  non_collegata: `${NON_RIUSCITA}: le due Scuole ora non sono collegate.`,
  versione: `${NON_RIUSCITA}: le due Scuole ora non sono collegate.`,
  rifiutata: `${NON_RIUSCITA}: le due Scuole ora non sono collegate.`,
};

/** Cosa dire a chi ha provato; "" se è riuscita. null = non ha risposto il server della propria Scuola. */
export const messaggioEsito = (esito: EsitoAdesione | null): string =>
  esito === "ok" ? "" : (esito && ESITI[esito]) || `${NON_RIUSCITA}. Riprova più tardi.`;

const pulsante = (azione: string, testo: string, classe = "btn") =>
  pulsanteHTML(testo, classe, { alt: azione });

const foglio = (titolo: string, sub: string, corpo: string, azioni: string) => `<h3 id="altTitle">${titolo}</h3>
    <p class="sub">${sub}</p>
    <div class="condCorpo">${corpo}</div>
    <div class="row">${azioni}</div>`;

/** Chi potrà leggere ciò che si scrive, secondo le regole delle Conversazioni (GLOSSARY.md). */
function chiLegge(tipo: Tipo, collegata: boolean, scuola: string): string {
  const gruppo = `chi partecipa alla Proposta e i Referenti di ${scuola}`;
  if (tipo === "proposta") return `Ciò che scrivi nella Conversazione lo leggono ${gruppo}.`;
  const privata = `Ciò che scrivi nella Conversazione privata lo leggono l'Autore della Richiesta${collegata ? ", l'Autore della Proposta" : ""} e i Referenti di entrambe le Scuole.`;
  return tipo === "esperto" && collegata ? `${privata} Entri anche nella Conversazione di gruppo: lì leggono ${gruppo}.` : privata;
}

/** L'avviso, che compare a ogni Adesione. `esito` è quello dell'ultimo tentativo. */
export function confermaAdesioneHTML(c: Copia, scuola: string, io: Membro, esito: string): string {
  const s = `<b>${esc(scuola)}</b>`;
  const corpo = `<p>A ${s} arrivano il tuo nome e cognome, <b>${esc(nomeCompleto(io))}</b>, che sei ${io.personale ? "Personale" : "uno studente"} e un identificativo casuale. Non arrivano la tua email né altri dati.</p>
    <p>Il nome intero lo vedono solo i Referenti di ${s}. Gli altri vedono nome, iniziale del cognome e la tua Scuola.</p>
    <p>${chiLegge(c.tipo, !!c.proposta_id, s)}</p>
    ${esito ? `<p class="err" role="alert">${esc(esito)}</p>` : ""}`;
  return foglio(`Aderisci: ${esc(c.titolo)}`, `${NOME_TIPO[c.tipo]} di ${esc(scuola)}`, corpo,
    pulsante("chiudi", "Annulla", "btn ghost") + pulsante("conferma", esito ? "Riprova" : "Conferma e aderisci"));
}

/** Chi ha aderito, come lo dice la Scuola che ospita: i nomi arrivano già abbreviati. */
export interface Aderente {
  /** null = "Utente di" seguito dalla Scuola, o "Utente rimosso" se manca anche quella. */
  nome: string | null;
  scuola: string | null;
  personale: boolean;
  tu: boolean;
}
export type EsitoAderenti = { esito: "ok"; persone: Aderente[] } | { esito: "non_aderito" | "non_raggiungibile" };

/** "attesa" = si sta chiedendo; null = non ha risposto il server della propria Scuola. */
export function aderentiAltroveHTML(c: Copia, scuole: ScuolaFederazione[], r: EsitoAderenti | "attesa" | null): string {
  const nome = (p: Aderente) =>
    p.scuola === null ? "Utente rimosso"
    : p.nome === null ? esc(utenteDi(nomeScuola(scuole, p.scuola)))
    : `${p.tu ? "Tu" : nomeAltraScuolaHTML(p.nome, p.personale)} · ${esc(nomeScuola(scuole, p.scuola))}`;
  let corpo: string;
  if (r === "attesa") corpo = `<p class="hint" role="status">Carico…</p>`;
  else if (r?.esito === "ok")
    corpo = `<div class="list">${r.persone.map((p) => `
      <div class="li"><span class="grow">${nome(p)}</span></div>`).join("")}</div>`;
  else if (r?.esito === "non_aderito")
    corpo = `<p>Non risulti più tra chi ha aderito, oppure l'Annuncio non è più Condiviso.</p>`;
  else corpo = `<p>L'altra Scuola non risponde. Riprova più tardi.</p>`;
  return foglio("Chi ha aderito", `${esc(c.titolo)} · ${esc(nomeScuola(scuole, c.scuola_id))}`, corpo, pulsante("chiudi", "Chiudi"));
}
