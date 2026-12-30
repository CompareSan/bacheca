// Un Referente Nasconde una Copia a cui dei Membri hanno già aderito: vede chi sono e sceglie se togliere
// le loro Adesioni nello stesso passaggio (la regola vera è in nascondi_copia).
import type { AdesioneAltrove, Copia } from "./altre-scuole";
import { esc } from "./html";
import { type Membro, nomeHTML } from "./membro";

/** Le Adesioni dei Membri, compresa la propria, che si toglierebbero insieme alla Copia. */
export const aderentiDellaCopia = (c: Copia, adesioni: AdesioneAltrove[]) =>
  adesioni.filter((a) => a.scuola_id === c.scuola_id && a.annuncio_id === c.id && a.stato !== "tolta");

export const nascondiCopiaHTML = (c: Copia, aderenti: AdesioneAltrove[], membri: Membro[], me: string) => `
  <h3 id="ncTitle">Nascondere “${esc(c.titolo)}”?</h3>
  <p class="sub">${aderenti.length === 1 ? "Un Membro della tua Scuola ha già aderito" : `${aderenti.length} Membri della tua Scuola hanno già aderito`}.
    Se togli le Adesioni lo sapranno dalla loro bacheca; altrimenti restano.</p>
  <ul class="list">${aderenti.map((a) => `<li class="li">${nomeHTML(a.utente_id, membri, me)}</li>`).join("")}</ul>
  <div class="row">
    <button type="button" class="btn ghost" data-nc="chiudi">Annulla</button>
    <button type="button" class="btn ghost" data-nc="lascia">Nascondi, le Adesioni restano</button>
    <button type="button" class="btn" data-nc="togli">Nascondi e togli le Adesioni</button>
  </div>`;
