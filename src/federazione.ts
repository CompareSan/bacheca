// Le Scuole della Federazione, come le vedono i Referenti.
import { esc } from "./html";

export interface ScuolaFederazione {
  id: string;
  nome: string;
  stato: "ammessa" | "sospesa";
  /** È la propria. */
  questa: boolean;
}

/** Il nome di una Scuola, anche di una che non è più nell'elenco. Non ancora passato da esc. */
export const nomeScuola = (scuole: ScuolaFederazione[], id: string | null) =>
  scuole.find((s) => s.id === id)?.nome ?? "Altra Scuola";

/** Com'è andata la prova di collegamento con una Scuola (scuole_raggiungibili). */
export interface EsitoScuola {
  id: string;
  esito: "raggiungibile" | "non_raggiungibile" | "non_collegata" | "versione" | "rifiutata";
}

/** Il controllo delle altre Scuole: in corso, non riuscito, o gli esiti. */
export type ControlloScuole = "in_corso" | "non_riuscito" | EsitoScuola[];

/** Risposta di stato_scambi(): se gli scambi con le altre Scuole sono fermi, solo i Referenti sanno perché. */
export type StatoScambi = "fuori" | "attivi" | "fermi" | "sospesa" | "elenco_vecchio";

const SCAMBI_FERMI: Record<Exclude<StatoScambi, "fuori" | "attivi">, [titolo: string, testo: string]> = {
  fermi: ["Scambi in pausa", "Per ora non puoi vedere gli Annunci delle altre Scuole. La bacheca della tua Scuola funziona come sempre. Per saperne di più chiedi a un Referente."],
  sospesa: ["La tua Scuola è Sospesa", "L'associazione l'ha esclusa dagli scambi della Federazione: non vedete gli Annunci delle altre Scuole e loro non vedono i vostri. La bacheca interna funziona come sempre. Per essere riammessi rivolgetevi all'associazione."],
  elenco_vecchio: ["Scambi in pausa", "Da almeno 24 ore la tua Scuola non riesce a leggere l'elenco delle Scuole ammesse, quindi non scambia Annunci con le altre. La bacheca interna funziona come sempre. Gli scambi riprendono da soli appena la lettura riesce: se la pausa dura, avvisa chi gestisce la bacheca."],
};

/** Titolo e spiegazione da mostrare al posto delle Copie; null = non c'è niente da spiegare. */
export const scambiFermi = (stato: StatoScambi) =>
  stato === "fuori" || stato === "attivi" ? null : SCAMBI_FERMI[stato];

const ETICHETTE: Record<EsitoScuola["esito"], string> = {
  raggiungibile: "Raggiungibile",
  non_raggiungibile: "Non raggiungibile",
  non_collegata: "Non raggiungibile",
  versione: "Versione diversa",
  rifiutata: "Non ci riconosce",
};

/** Vuoto se questa Scuola non ha mai letto un elenco, quindi anche se è fuori dalla Federazione. */
export function scuoleFederazioneHTML(scuole: ScuolaFederazione[], controllo: ControlloScuole, stato: StatoScambi): string {
  if (!scuole.length) return "";
  const esiti = new Map(Array.isArray(controllo) ? controllo.map((e) => [e.id, e.esito]) : []);
  const etichetta = (s: ScuolaFederazione) => {
    if (s.stato === "sospesa") return tag("Sospesa", true);
    if (s.questa) return tag("La tua Scuola");
    const esito = esiti.get(s.id);
    return esito ? tag(ETICHETTE[esito], esito !== "raggiungibile") : "";
  };
  const avviso = controllo === "in_corso" ? "Controllo se le altre Scuole sono raggiungibili…"
    : controllo === "non_riuscito" ? "Non riesco a controllare se le altre Scuole sono raggiungibili. Riprova più tardi." : "";
  const fermi = scambiFermi(stato);
  const versione = Array.isArray(controllo) && controllo.some((e) => e.esito === "versione");
  return `<h4>Scuole della Federazione (${scuole.length})</h4>
    ${fermi ? `<p class="note"><b>${fermi[0]}.</b> ${fermi[1]}</p>` : ""}
    <div class="list">${scuole.map((s) => `
      <div class="li"><span class="grow">${esc(s.nome)}</span>${etichetta(s)}</div>`).join("")}</div>
    ${versione ? `<p class="note"><b>Versione diversa.</b> Con queste Scuole non ci si può scambiare niente finché una delle due non aggiorna la bacheca. Se succede con tutte, è la tua da aggiornare: avvisa chi la gestisce.</p>` : ""}
    ${avviso && `<p class="hint" role="status">${avviso}</p>`}`;
}

const tag = (testo: string, evidenzia = false) =>
  `<span class="tag"${evidenzia ? ` style="background:var(--yellow)"` : ""}>${testo}</span>`;
