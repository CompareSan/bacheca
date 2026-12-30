// Le Segnalazioni: il foglio per segnalare e come le leggono i Referenti in "Da vedere". Contenuti e nomi
// possono arrivare da un'altra Scuola: tutto passa da esc.
import { orarioMessaggio } from "./conversazione";
import { type ScuolaFederazione, nomeScuola } from "./federazione";
import { esc, pulsanteHTML } from "./html";
import { type Membro, nomeAltraScuolaHTML, nomeHTML, utenteDi } from "./membro";

/**
 * 'annuncio': un Annuncio di questa Scuola; 'copia': di un'altra; 'messaggio': un Messaggio che sta qui;
 * 'messaggio_altrove': uno che sta nell'altra Scuola.
 */
export type OggettoSegnalazione = "annuncio" | "copia" | "messaggio" | "messaggio_altrove";

/** Una riga di segnalazioni, come la leggono i Referenti. */
export interface Segnalazione {
  id: number;
  /** La Scuola che l'ha mandata; null = l'ha fatta un Membro di questa. */
  ricevuta_da: string | null;
  segnalante: string | null;
  oggetto: OggettoSegnalazione;
  titolo: string | null;
  /** null = un Messaggio che l'altra Scuola non ha ancora mandato. */
  testo: string | null;
  /** Un Membro di questa Scuola; altrimenti nome e iniziale con la Scuola. */
  autore_id: string | null;
  autore: string | null;
  autore_scuola: string | null;
  personale: boolean | null;
  /** Quando è stato scritto il Messaggio. */
  scritto_il: string | null;
  /** A chi va mandata; null = a nessuno. */
  altra_scuola: string | null;
  /** "annullata" = l'altra Scuola è stata Sospesa o è uscita dall'elenco prima di riceverla. */
  invio_stato: "da_mandare" | "mandata" | "rifiutata" | "annullata" | null;
  motivo: string;
  creata_il: string;
  gestita_il: string | null;
}

export const COLONNE_SEGNALAZIONI = "id, ricevuta_da, segnalante, oggetto, titolo, testo, autore_id, autore, autore_scuola, "
  + "personale, scritto_il, altra_scuola, invio_stato, motivo, creata_il, gestita_il";

/** Le Segnalazioni che nessun Referente ha ancora gestito, dalla più vecchia. */
export const segnalazioniDaVedere = (segnalazioni: Segnalazione[]) => segnalazioni
  .filter((s) => !s.gestita_il)
  .sort((a, b) => a.creata_il.localeCompare(b.creata_il) || a.id - b.id);

/** Il pulsante su una Copia, un Annuncio o un Messaggio. `scuola` solo per una Copia. */
export const pulsanteSegnalaHTML = (oggetto: OggettoSegnalazione, id: string | number, scuola?: string) =>
  pulsanteHTML("Segnala", "mini", { segnala: oggetto, id, scuola }, true);

const COSA: Record<OggettoSegnalazione, string> = {
  annuncio: "Segnala questo Annuncio Condiviso",
  copia: "Segnala questo Annuncio di un'altra Scuola",
  messaggio: "Segnala questo Messaggio",
  messaggio_altrove: "Segnala questo Messaggio",
};

/** Il contenuto del foglio #sgSheet. `privata`: un Messaggio di una Conversazione privata tra due Scuole. */
export function segnalaHTML(oggetto: OggettoSegnalazione, privata = false): string {
  const chi = oggetto === "annuncio"
    ? "La leggono i Referenti della tua Scuola."
    : "La leggono i Referenti della tua Scuola e dell'altra, con il contenuto e il motivo.";
  // In due, chi ha scritto sa con chi stava parlando.
  const anonimo = privata
    ? " È una Conversazione privata: l'altra Scuola può capire che sei stato tu."
    : "";
  return `
    <h3 id="sgTitle">⚑ ${COSA[oggetto]}</h3>
    <form id="sgForm">
      <label for="sgMotivo">Motivo</label>
      <textarea class="field" id="sgMotivo" maxlength="500" required></textarea>
      <p class="hint">${chi} Il tuo nome lo sanno solo i Referenti della tua Scuola.${anonimo}</p>
      <div class="row"><button type="button" class="btn ghost" data-sg="chiudi">Annulla</button><button class="btn">Segnala</button></div>
    </form>`;
}

/** Una Segnalazione in "Da vedere". */
export function segnalazioneHTML(s: Segnalazione, scuole: ScuolaFederazione[], membri: Membro[], me: string): string {
  const altra = s.ricevuta_da ?? s.altra_scuola;
  const di = s.autore_id ? nomeHTML(s.autore_id, membri, me)
    : s.autore ? `${nomeAltraScuolaHTML(s.autore, !!s.personale)} · ${esc(nomeScuola(scuole, s.autore_scuola))}`
    : s.autore_scuola ? esc(utenteDi(nomeScuola(scuole, s.autore_scuola))) : "Utente rimosso";
  const chi = s.ricevuta_da ? `un Utente di ${esc(nomeScuola(scuole, s.ricevuta_da))}` : nomeHTML(s.segnalante, membri, me);
  let contenuto = s.testo ? `<p>${esc(s.testo)}</p>` : "";
  if (s.testo === null && s.invio_stato === "rifiutata")
    contenuto = `<p class="hint">${esc(nomeScuola(scuole, altra))} non l'ha accettata: chi ha segnalato non poteva leggere questo Messaggio.</p>`;
  else if (s.testo === null && s.invio_stato !== "annullata") contenuto = `<p class="hint">Il Messaggio arriva appena ${esc(nomeScuola(scuole, altra))} risponde.</p>`;
  const invio = s.invio_stato === "da_mandare" && s.testo !== null
    ? `<p class="hint">Non è ancora arrivata a ${esc(nomeScuola(scuole, altra))}: riprovo da solo.</p>`
    : s.invio_stato === "annullata"
      ? `<p class="hint">Non arriverà a ${esc(nomeScuola(scuole, altra))}: è stata Sospesa o è uscita dall'elenco.</p>` : "";
  return `
    <article class="li dv">
      <span class="tag">⚑ Segnalazione</span>${altra ? `<span class="tag ex">🏫 ${esc(nomeScuola(scuole, altra))}</span>` : ""}
      <h4>${s.titolo !== null ? esc(s.titolo) : "Messaggio"}</h4>
      ${contenuto}
      ${s.testo !== null || s.autore_id ? `<p class="hint">di ${di}${s.titolo === null && s.testo !== null ? ` · ${esc(orarioMessaggio(s.scritto_il ?? s.creata_il))}` : ""}</p>` : ""}
      <p><b>Motivo:</b> ${esc(s.motivo)}</p>
      <p class="hint">Segnalata da ${chi} · ${esc(orarioMessaggio(s.creata_il))}</p>
      ${invio}
      <div class="row"><button type="button" class="btn" data-dv="gestita" data-id="${s.id}">Gestita</button></div>
    </article>`;
}
