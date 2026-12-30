// Una Conversazione di un'altra Scuola, dalla propria bacheca. I Messaggi stanno solo nella Scuola che
// ospita: l'app li chiede al server della propria ogni 5 secondi mentre la Conversazione è aperta e la
// pagina si vede, e solo quelli dopo l'ultimo già arrivato. Chi legge e chi scrive lo decide l'altra Scuola.
import { orarioMessaggio } from "./conversazione";
import { type ScuolaFederazione, nomeScuola } from "./federazione";
import { esc, pulsanteHTML } from "./html";
import { nomeAltraScuolaHTML } from "./membro";
import { pulsanteSegnalaHTML } from "./segnalazioni";

/** Quale: l'Annuncio a cui si è aderito; `gruppo` = quella di gruppo della Proposta di una Richiesta collegata. */
export interface DoveConversazione { scuola: string; annuncio: string; gruppo: boolean }
/** Per un Referente: la Conversazione privata dell'Adesione di un Membro, solo da leggere. */
export interface ConversazioneMembro { adesione: number }

export interface MessaggioAltrove {
  id: number;
  /** Nome e iniziale del cognome; null = "Utente di" seguito dalla Scuola, o "Utente rimosso" senza Scuola. */
  nome: string | null;
  scuola: string | null;
  personale: boolean;
  tu: boolean;
  testo: string;
  /** Lo vede ancora solo chi l'ha scritto. */
  nascosto: boolean;
  created_at: string;
}

export type EsitoConversazione =
  | { esito: "ok"; scrivere: boolean; messaggi: MessaggioAltrove[]; nascosti: number[]; altri: boolean }
  | { esito: "non_disponibile" | "non_raggiungibile" };

export type EsitoScrittura =
  | { esito: "ok"; id: number }
  | { esito: "sola_lettura" | "non_disponibile" | "non_valido" | "non_raggiungibile" };

export const OGNI_MS = 5_000;

/** Lo stato da mostrare. `esito` null = si sta ancora caricando. */
export interface StatoConversazione {
  esito: "ok" | "non_disponibile" | "non_raggiungibile" | null;
  scrivere: boolean;
  messaggi: MessaggioAltrove[];
}

/**
 * Aggiunge i Messaggi nuovi. Quelli Nascosti nel frattempo spariscono, tranne i propri, che restano con
 * l'etichetta come nella propria Scuola.
 */
export function unisciLettura(elenco: MessaggioAltrove[], nuovi: MessaggioAltrove[], nascosti: number[]): MessaggioAltrove[] {
  const via = new Set(nascosti);
  const restano = elenco
    .filter((m) => m.tu || !via.has(m.id))
    .map((m) => (via.has(m.id) ? { ...m, nascosto: true } : m));
  const perId = new Map([...restano, ...nuovi].map((m) => [m.id, m]));
  return [...perId.values()].sort((a, b) => a.id - b.id);
}

export interface Dipendenze {
  /** Il server della propria Scuola; null se non risponde. */
  chiedi: <T>(operazione: string, dati: unknown) => Promise<T | null>;
  /** La pagina si vede: con la bacheca in secondo piano non parte niente. */
  visibile: () => boolean;
  aggiorna: (stato: StatoConversazione) => void;
}

/** Legge e scrive in una Conversazione di un'altra Scuola finché non la si chiude. */
export function apriConversazioneAltrove(dove: DoveConversazione | ConversazioneMembro, d: Dipendenze) {
  const [operazione, dati] = "adesione" in dove
    ? ["conversazione_membro_altrove", { adesione: dove.adesione }] : ["conversazione_altrove", dove];
  const stato: StatoConversazione = { esito: null, scrivere: false, messaggi: [] };
  let ultimo = 0, inVolo = false, ripeti = false, chiusa = false;
  // Il Messaggio non ancora partito: riprovando lo stesso testo, l'altra Scuola lo riconosce.
  let inAttesa: { testo: string; invio: string } | null = null;

  async function leggi(): Promise<void> {
    if (chiusa) return;
    // Una lettura già partita può non vedere ciò che è appena stato scritto: se ne fa un'altra dopo.
    if (inVolo) { ripeti = true; return; }
    inVolo = true;
    try {
      for (let ancora = true; ancora && !chiusa; ) {
        const r = await d.chiedi<EsitoConversazione>(operazione, { ...dati, dopo: ultimo });
        if (chiusa) return;
        ancora = false;
        if (!r || r.esito !== "ok") {
          stato.esito = r?.esito ?? "non_raggiungibile";
          // Chi non può più leggere non vede più niente; se è solo la rete, resta ciò che c'era.
          if (stato.esito === "non_disponibile") stato.messaggi = [];
          stato.scrivere = false;
        } else {
          stato.esito = "ok";
          stato.scrivere = r.scrivere;
          stato.messaggi = unisciLettura(stato.messaggi, r.messaggi, r.nascosti);
          ultimo = Math.max(ultimo, ...r.messaggi.map((m) => m.id));
          ancora = r.altri;
        }
        d.aggiorna({ ...stato });
      }
    } finally {
      inVolo = false;
    }
    if (ripeti) {
      ripeti = false;
      await leggi();
    }
  }

  const timer = setInterval(() => { if (d.visibile()) void leggi(); }, OGNI_MS);
  void leggi();

  return {
    /** La pagina è tornata visibile. */
    riprendi: () => void leggi(),
    chiudi() {
      chiusa = true;
      clearInterval(timer);
    },
    /** Se non riesce, il testo resta a chi chiama: riprovando non si raddoppia. */
    async invia(testo: string): Promise<EsitoScrittura["esito"] | null> {
      if ("adesione" in dove) return "sola_lettura";
      if (inAttesa?.testo !== testo) inAttesa = { testo, invio: crypto.randomUUID() };
      const r = await d.chiedi<EsitoScrittura>("scrivi_altrove", { ...dove, invio: inAttesa.invio, testo });
      if (r?.esito === "ok") {
        inAttesa = null;
        await leggi();
      }
      return r?.esito ?? null;
    },
  };
}

export type ConversazioneAltrove = ReturnType<typeof apriConversazioneAltrove>;

/** Cosa dire quando un Messaggio non parte; "" se è partito. */
export function esitoInvio(esito: EsitoScrittura["esito"] | null): string {
  switch (esito) {
    case "ok": return "";
    case "sola_lettura": return "La Conversazione ora è di sola lettura: il Messaggio non è partito.";
    case "non_disponibile": return "Non partecipi più a questa Conversazione: il Messaggio non è partito.";
    case "non_valido": return "Il Messaggio è vuoto o troppo lungo (massimo 2000 caratteri).";
    default: return "Il Messaggio non è partito: l'altra Scuola non risponde. È ancora nel campo, puoi riprovare.";
  }
}

/** Sotto il campo: perché non si scrive; "" se si può. `senzaReferenti` = la propria Scuola è in sola lettura. */
export function notaConversazione(s: StatoConversazione, senzaReferenti = false): string {
  if (s.esito === null || (s.esito === "ok" && s.scrivere)) return "";
  if (s.esito === "ok" && senzaReferenti) return "La tua Scuola ora non ha Referenti: per ora si legge soltanto.";
  // L'altra Scuola non dice quale dei due motivi è.
  if (s.esito === "ok") return "L'Annuncio non è più Aperto, e si rilegge per 30 giorni, oppure quella Scuola ora non ha Referenti: per ora non si scrive.";
  if (s.esito === "non_disponibile") return "";
  return "L'altra Scuola non risponde: riprovo tra poco.";
}

/** Chi ha scritto: accanto a chi è di un'altra Scuola, rispetto a chi legge, c'è sempre la sua Scuola. */
function autoreHTML(m: MessaggioAltrove, scuole: ScuolaFederazione[], questa: string | undefined): string {
  if (m.tu) return "Tu";
  const sua = esc(nomeScuola(scuole, m.scuola));
  if (m.nome === null) return m.scuola === null ? "Utente rimosso" : `Utente di ${sua}`;
  const scuola = m.scuola !== questa ? ` · ${sua}` : "";
  return nomeAltraScuolaHTML(m.nome, m.personale) + scuola;
}

export function messaggiAltroveHTML(s: StatoConversazione, scuole: ScuolaFederazione[]): string {
  if (s.esito === null) return `<div class="vuoto">Carico…</div>`;
  if (s.esito === "non_disponibile")
    return `<div class="vuoto">La Conversazione non è più disponibile: l'Adesione non c'è più, o l'Annuncio è chiuso da più di 30 giorni.</div>`;
  if (!s.messaggi.length)
    return s.esito === "ok" ? `<div class="vuoto">Ancora nessun Messaggio: rompi il ghiaccio!</div>`
      : `<div class="vuoto">Conversazione non raggiungibile, riprova più tardi.</div>`;
  const questa = scuole.find((x) => x.questa)?.id;
  return s.messaggi.map((m) => `
      <div class="msg ${m.tu ? "mio" : ""} ${m.nascosto ? "nascosto" : ""}">
        <div class="msgHead"><b>${autoreHTML(m, scuole, questa)}</b><time datetime="${esc(m.created_at)}">${esc(orarioMessaggio(m.created_at))}</time>
          ${m.nascosto ? `<span class="tag hid" title="Lo vedono solo chi l'ha scritto e i Referenti">Nascosto</span>` : ""}
          ${m.tu ? "" : pulsanteSegnalaHTML("messaggio_altrove", m.id)}</div>
        <p>${esc(m.testo)}</p>
      </div>`).join("");
}

/**
 * I pulsanti per aprire le Conversazioni di un'Adesione: la sua (di gruppo per una Proposta, privata per una
 * Richiesta) e, per chi si offre come esperto per una Proposta, anche quella di gruppo. `copia` è la
 * Copia o, quando non c'è più, l'Adesione: tutte e due dicono il tipo.
 */
export function pulsantiConversazioneHTML(scuola: string, annuncio: string, copia?: { tipo: string; proposta_id: string | null }): string {
  const pulsante = (gruppo: boolean, testo: string) =>
    pulsanteHTML(`${testo}<span class="badge" hidden></span>`, "mini", { conversazione: gruppo, scuola, annuncio }, true);
  if (copia?.tipo === "proposta") return pulsante(false, "💬 Conversazione ›");
  const privata = pulsante(false, copia ? "💬 Conversazione privata ›" : "💬 Conversazione ›");
  return copia?.tipo === "esperto" && copia.proposta_id ? privata + pulsante(true, "💬 Conversazione di gruppo ›") : privata;
}
