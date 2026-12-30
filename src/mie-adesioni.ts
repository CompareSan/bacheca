// "Le mie Adesioni": a cosa ha aderito nelle altre Scuole chi usa l'app. Qui si conservano solo quale
// Annuncio e quando; il titolo viene dalla Copia o, se non c'è più, lo dice l'altra Scuola ogni volta.
import { type AdesioneAltrove, type Copia, notaTolta } from "./altre-scuole";
import { orarioMessaggio } from "./conversazione";
import { pulsantiConversazioneHTML } from "./conversazione-altrove";
import { type ScuolaFederazione, nomeScuola } from "./federazione";
import { esc } from "./html";

/** Ciò che le altre Scuole rispondono quando si apre l'elenco. */
export interface MieAdesioni {
  /** Le Scuole che non rispondono. */
  spente: string[];
  /** Per id dell'Adesione. */
  titoli: Record<string, string>;
}

/** Quelle da elencare, dalla più recente. Una mai confermata non è riuscita: lo dice la Copia. */
export const daElencare = (adesioni: AdesioneAltrove[]) =>
  adesioni.filter((a) => a.stato !== "incerta").sort((a, b) => b.aderito_il.localeCompare(a.aderito_il));

/** Avviso accanto ad "Altre scuole"; "" se non c'è niente da sapere. */
export function avvisoTolte(adesioni: AdesioneAltrove[]): string {
  const n = adesioni.filter((a) => a.stato === "tolta").length;
  return n ? `${n} ${n === 1 ? "Adesione tolta" : "Adesioni tolte"}` : "";
}

/** "attesa" = si sta chiedendo alle altre Scuole; null = non ha risposto il server della propria. */
export function mieAdesioniHTML(
  adesioni: AdesioneAltrove[], copie: Copia[], scuole: ScuolaFederazione[], r: MieAdesioni | "attesa" | null,
): string {
  const elenco = daElencare(adesioni);
  if (!elenco.length) return `<div class="empty"><b>Nessuna Adesione</b>Qui trovi gli Annunci delle altre Scuole a cui aderisci.</div>`;
  const risposte = r === "attesa" ? null : r;
  const avviso = r === "attesa" ? "Controllo con le altre Scuole…"
    : r === null ? "Non riesco a controllare con le altre Scuole: l'elenco potrebbe non essere aggiornato." : "";
  return `${avviso && `<p class="hint" role="status">${avviso}</p>`}<div class="list">${elenco.map((a) => {
    const copia = copie.find((c) => c.scuola_id === a.scuola_id && c.id === a.annuncio_id);
    const titolo = risposte?.titoli[a.id] ?? copia?.titolo;
    const tolta = a.stato === "tolta";
    const stato = tolta ? notaTolta(a)
      : risposte?.spente.includes(a.scuola_id) ? "Scuola non raggiungibile. Puoi togliere l'Adesione lo stesso: sparirà anche da lì appena la Scuola risponde."
      : a.stato === "chiusa" ? "L'Annuncio non è più Aperto o Condiviso." : "";
    return `
    <article class="li dv">
      <h4>${titolo ? esc(titolo) : "Un Annuncio che non si vede più"}</h4>
      <p class="hint">${esc(nomeScuola(scuole, a.scuola_id))} · hai aderito: ${esc(orarioMessaggio(a.aderito_il))}</p>
      ${stato && `<p class="hint">${stato}</p>`}
      <div class="row">${a.stato === "confermata" || a.stato === "chiusa" ? pulsantiConversazioneHTML(a.scuola_id, a.annuncio_id, copia ?? a) : ""}<button type="button" class="btn ghost" data-mie="${a.id}">${tolta ? "Ho capito" : "Togli l'Adesione"}</button></div>
    </article>`;
  }).join("")}</div>`;
}
