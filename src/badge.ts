// I badge dei Messaggi non letti: quelli della propria Scuola e quelli delle altre.
import { esc } from "./html";

/** Quale Conversazione conta un badge della propria Scuola. */
export type DoveBadge = { annuncio: string } | { adesione: number };

/** Il badge ancora senza numero, da riempire con mostraBadge. */
export const badgeVuotoHTML = (dove: DoveBadge) =>
  `<span class="badge" ${"annuncio" in dove ? `data-nonletti-annuncio="${esc(dove.annuncio)}"` : `data-nonletti-adesione="${dove.adesione}"`} hidden></span>`;

export function mostraBadge(el: HTMLElement, n: number) {
  el.hidden = !n;
  el.textContent = n > 99 ? "99+" : String(n);
  el.title = n === 1 ? "1 Messaggio non letto" : `${n} Messaggi non letti`;
}
