/** Testo scritto dalle persone, reso innocuo dentro l'HTML. */
export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Un pulsante. `dati` sono i suoi data-*, passati da esc; `foglio`: apre un foglio. `contenuto` è già HTML. */
export const pulsanteHTML = (
  contenuto: string, classe: string, dati: Record<string, string | number | boolean | undefined>, foglio = false,
) => `<button type="button" class="${classe}"${Object.entries(dati)
  .map(([k, v]) => (v === undefined ? "" : ` data-${k}="${esc(v)}"`)).join("")}${foglio ? ' aria-haspopup="dialog"' : ""}>${contenuto}</button>`;
