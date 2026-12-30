// Le Conversazioni private tra Scuole diverse le leggono i Referenti di entrambe (ADR 0004), e chi scrive lo
// sa. Quelle di gruppo ospitate altrove i Referenti della Scuola di chi ha aderito non le leggono.
import type { AdesioneAltrove, Copia } from "./altre-scuole";
import type { Tipo } from "./annuncio";
import { type ScuolaFederazione, nomeScuola } from "./federazione";
import { esc } from "./html";
import { type Membro, nomeHTML } from "./membro";

export const AVVISO_REFERENTI =
  "🔒 Questa Conversazione privata è tra due Scuole: la possono leggere anche i Referenti di entrambe le Scuole.";

/** La Conversazione dell'Adesione a una Richiesta è privata; quella di una Proposta, o `gruppo`, no. */
export const privataTraScuole = (tipo: Tipo, gruppo: boolean) => !gruppo && tipo !== "proposta";

/** Un Referente può leggerla: privata, e l'Adesione vale ancora (la regola vera è nel server). */
const leggibile = (a: AdesioneAltrove) => privataTraScuole(a.tipo, false) && (a.stato === "confermata" || a.stato === "chiusa");

/** Il pulsante per la Conversazione privata di un Membro; "" se non c'è. */
export const conversazioneMembroHTML = (a: AdesioneAltrove, membri: Membro[], me: string) => leggibile(a)
  ? `<button type="button" class="mini" data-conversazione-membro="${a.id}" aria-haspopup="dialog">💬 Conversazione privata di ${nomeHTML(a.utente_id, membri, me)} ›</button>`
  : "";

/** Sulla Copia, per un Referente: le Conversazioni private degli altri Membri che si sono offerti. */
export const conversazioniMembriHTML = (c: Copia, adesioni: AdesioneAltrove[], membri: Membro[], me: string) => adesioni
  .filter((a) => a.scuola_id === c.scuola_id && a.annuncio_id === c.id && a.utente_id !== me)
  .map((a) => conversazioneMembroHTML(a, membri, me)).join("");

/**
 * In fondo ad "Altre scuole", per un Referente: le Conversazioni private dei Membri il cui Annuncio non ha più
 * una Copia, quindi nessun altro pulsante. "" se non ce ne sono.
 */
export function conversazioniSenzaCopiaHTML(
  adesioni: AdesioneAltrove[], copie: Copia[], scuole: ScuolaFederazione[], membri: Membro[], me: string,
): string {
  const senza = adesioni.filter((a) => a.utente_id !== me && leggibile(a)
    && !copie.some((c) => c.scuola_id === a.scuola_id && c.id === a.annuncio_id));
  if (!senza.length) return "";
  return `<article class="li dv" style="grid-column:1/-1">
      <h4>Conversazioni private dei Membri</h4>
      <p class="hint">Annunci che non si vedono più su questa bacheca.</p>
      ${senza.map((a) => `<p>${esc(nomeScuola(scuole, a.scuola_id))} · ${conversazioneMembroHTML(a, membri, me)}</p>`).join("")}
    </article>`;
}
