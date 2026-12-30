// La vista "Altre scuole": le Copie degli Annunci Condivisi dalle altre Scuole della Federazione.
// I testi arrivano da fuori: tutto passa da esc.
import { type Tipo, NOME_TIPO } from "./annuncio";
import { pulsantiConversazioneHTML } from "./conversazione-altrove";
import { type ScuolaFederazione, type StatoScambi, nomeScuola, scambiFermi } from "./federazione";
import { esc, pulsanteHTML } from "./html";
import { nomeAltraScuolaHTML } from "./membro";
import { pulsanteSegnalaHTML } from "./segnalazioni";

export interface Copia {
  scuola_id: string;
  /** Unico solo insieme a scuola_id. */
  id: string;
  tipo: Tipo;
  titolo: string;
  testo: string;
  luogo: string | null;
  quando: string | null;
  /** Nome e iniziale del cognome. */
  autore: string;
  personale: boolean;
  adesioni: number;
  proposta_id: string | null;
  /** Nascosta in questa Scuola: arriva solo ai Referenti. */
  nascosta: boolean;
}

const PULSANTI: Record<Tipo, { aderisci: string; aderito: string }> = {
  proposta: { aderisci: "Partecipo!", aderito: "Ci sei ✓" },
  esperto: { aderisci: "Posso aiutare", aderito: "Aiuti tu ✓" },
  materiale: { aderisci: "Ce l'ho io", aderito: "Lo porti tu ✓" },
};

/** L'Adesione di un Membro a un Annuncio di un'altra Scuola: di solito la propria, per i Referenti anche degli altri. */
export interface AdesioneAltrove {
  id: number;
  utente_id: string;
  scuola_id: string;
  annuncio_id: string;
  tipo: Tipo;
  /** La Proposta a cui è collegato l'Annuncio, se è una Richiesta: c'è anche senza la Copia. */
  proposta_id: string | null;
  /**
   * Finché è "incerta" non vale. "chiusa" = l'Annuncio non è più Aperto o Condiviso; "tolta" = l'altra
   * Scuola ha tolto o chiuso l'Adesione, e chi aveva aderito non ha ancora chiuso l'avviso.
   */
  stato: "incerta" | "confermata" | "chiusa" | "tolta";
  aderito_il: string;
  /** Tolta da un Referente della propria Scuola, non dall'altra. */
  tolta_da_referente: boolean;
  /** Un Referente l'ha vista in "Da vedere". */
  vista: boolean;
}

/** A chi aveva aderito: chi ha tolto l'Adesione. */
export const notaTolta = (a: AdesioneAltrove) => a.tolta_da_referente
  ? "La tua Adesione non c'è più. L'ha tolta un Referente della tua Scuola."
  : "La tua Adesione non c'è più: l'altra Scuola l'ha tolta o chiusa.";

/** Fuori dalla Federazione, o Sospesa, una Scuola non può chiedere di condividere né approvare. */
export const nellaFederazione = (scuole: ScuolaFederazione[]) => scuole.some((s) => s.questa && s.stato === "ammessa");

export function altreScuoleHTML(
  copie: Copia[], scuole: ScuolaFederazione[], cerca: string, stato: StatoScambi, adesioni: AdesioneAltrove[], referente = false,
  /** Per i Referenti: altro da mostrare su ogni Copia. */
  perReferenti: (c: Copia) => string = () => "",
  /** La propria Scuola non ha Referenti: non si aderisce. */
  solaLettura = false,
): string {
  const fermi = scambiFermi(stato);
  if (fermi) return `<div class="empty" style="grid-column:1/-1"><b>${fermi[0]}</b>${fermi[1]}</div>`;
  const scuolaDi = (c: Copia) => nomeScuola(scuole, c.scuola_id);
  const q = cerca.toLowerCase();
  const trovate = copie.filter((c) => `${c.titolo} ${c.testo} ${scuolaDi(c)}`.toLowerCase().includes(q));
  if (!trovate.length)
    return `<div class="empty" style="grid-column:1/-1">${q
      ? "<b>Niente trovato</b>Prova con un'altra parola."
      : "<b>Ancora niente</b>Qui trovi gli Annunci che le altre Scuole condividono."}</div>`;
  return trovate.map((c) => {
    const proposta = c.proposta_id && copie.find((p) => p.scuola_id === c.scuola_id && p.id === c.proposta_id);
    return copiaHTML(c, scuolaDi(c), proposta ? proposta.titolo : null,
      adesioni.find((a) => a.scuola_id === c.scuola_id && a.annuncio_id === c.id), referente ? perReferenti(c) : null, solaLettura);
  }).join("");
}

/** `referente` = ciò che in più vede un Referente; null per gli altri. */
const copiaHTML = (c: Copia, scuola: string, proposta: string | null, mia: AdesioneAltrove | undefined, referente: string | null, solaLettura: boolean) => `<article class="card ${esc(c.tipo)}">
    <span class="tag">${NOME_TIPO[c.tipo]}</span><span class="tag ex">🏫 ${esc(scuola)}</span>${c.nascosta ? `<span class="tag hid">Nascosta</span>` : ""}
    <h4>${esc(c.titolo)}</h4>
    ${c.testo ? `<p>${esc(c.testo)}</p>` : ""}
    ${proposta ? `<div class="for">per 💡 <b>${esc(proposta)}</b></div>` : ""}
    ${c.luogo ? `<div class="for">📍 Luogo: ${esc(c.luogo)}</div>` : ""}
    ${c.quando ? `<div class="for">🗓 Quando: ${esc(c.quando)}</div>` : ""}
    <div class="people">${c.adesioni ? `${c.adesioni} ${c.adesioni === 1 ? "Adesione" : "Adesioni"}` : "Ancora nessuna Adesione"}</div>
    <div class="by">di ${nomeAltraScuolaHTML(c.autore, c.personale)} · ${esc(scuola)}</div>
    ${azioniHTML(c, mia, referente, solaLettura)}
  </article>`;

function azioniHTML(c: Copia, mia: AdesioneAltrove | undefined, referente: string | null, solaLettura: boolean): string {
  const { aderisci, aderito } = PULSANTI[c.tipo];
  const pulsante = (azione: string, testo: string, classe: string) =>
    pulsanteHTML(testo, classe, { altrove: azione, scuola: c.scuola_id, annuncio: c.id }, true);
  let nota = "", azioni = "";
  if (mia?.stato === "confermata")
    azioni = `<span class="btn on">${aderito}</span>${pulsante("nomi", "Chi ha aderito ›", "mini")}${pulsantiConversazioneHTML(c.scuola_id, c.id, c)}`;
  else if (mia?.stato === "chiusa")
    nota = "Hai aderito, ma l'Annuncio non è più Aperto o Condiviso.";
  else {
    const incerta = mia?.stato === "incerta";
    if (incerta) nota = "La tua Adesione non è riuscita: l'altra Scuola non ha risposto.";
    else if (mia) nota = notaTolta(mia);
    // A una Copia Nascosta non si aderisce (la regola vera è in prepara_adesione_altrove).
    if (!c.nascosta && !solaLettura) azioni = pulsante("aderisci", incerta ? "Riprova" : aderisci, "btn");
  }
  azioni += pulsanteSegnalaHTML("copia", c.id, c.scuola_id);
  if (referente !== null) azioni += nascondiHTML(c) + referente;
  return `${nota && `<p class="hint">${nota}</p>`}${azioni && `<div class="actions">${azioni}</div>`}`;
}

// Nasconde la Copia solo sulla bacheca di questa Scuola (la regola vera è in nascondi_copia).
const nascondiHTML = (c: Copia) =>
  pulsanteHTML(c.nascosta ? "Mostra a tutti" : "Nascondi", "mini", { "nascondi-copia": !c.nascosta, scuola: c.scuola_id, id: c.id });
