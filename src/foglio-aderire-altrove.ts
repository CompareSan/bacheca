// Il foglio per aderire a un Annuncio di un'altra Scuola, o vedere chi ha aderito.
import { type EsitoAderenti, type EsitoAdesione, aderentiAltroveHTML, confermaAdesioneHTML, messaggioEsito } from "./aderire-altrove";
import type { Copia } from "./altre-scuole";
import { $, copie, me, membri, ricarica, scuoleFederazione, toast } from "./bacheca";
import { nomeScuola } from "./federazione";
import { chiediAlServer } from "./server";

/** La Copia del foglio aperto. L'id da solo non basta: lo sceglie l'altra Scuola. */
let altTarget: { scuola: string; annuncio: string } | null = null;
const copiaAperta = () => copie.find((c) => c.scuola_id === altTarget?.scuola && c.id === altTarget.annuncio);

function mostraConferma(c: Copia, esito = "") {
  $("#altSheet").innerHTML = confermaAdesioneHTML(c, nomeScuola(scuoleFederazione, c.scuola_id), membri.find((m) => m.id === me())!, esito);
}
export async function apriAltrove(b: HTMLElement) {
  const aperto = { scuola: b.dataset.scuola!, annuncio: b.dataset.annuncio! };
  altTarget = aperto;
  const c = copiaAperta();
  if (!c) { altTarget = null; return; }
  const nomi = b.dataset.altrove === "nomi";
  if (nomi) $("#altSheet").innerHTML = aderentiAltroveHTML(c, scuoleFederazione, "attesa");
  else mostraConferma(c);
  $("#altBg").classList.add("open");
  $("#altSheet").focus();
  if (!nomi) return;
  const r = await chiediAlServer<EsitoAderenti>("chi_ha_aderito_altrove", aperto);
  if (altTarget === aperto) $("#altSheet").innerHTML = aderentiAltroveHTML(c, scuoleFederazione, r);
}
export function chiudiAltrove() {
  const t = altTarget;
  altTarget = null;
  $("#altBg").classList.remove("open");
  if (t) document.querySelector<HTMLElement>(`[data-altrove][data-scuola="${t.scuola}"][data-annuncio="${t.annuncio}"]`)?.focus();
}
$("#altBg").addEventListener("click", async (e) => {
  const t = e.target as HTMLElement;
  if (t.id === "altBg") { chiudiAltrove(); return; }
  const b = t.closest<HTMLButtonElement>("[data-alt]");
  if (!b) return;
  if (b.dataset.alt === "chiudi") { chiudiAltrove(); return; }
  const aperto = altTarget;
  if (!aperto) return;
  b.disabled = true;
  b.textContent = "Invio…";
  const r = await chiediAlServer<{ esito: EsitoAdesione }>("aderisci_altrove", aperto);
  const problema = messaggioEsito(r?.esito ?? null);
  await ricarica();
  // Chi ha chiuso il foglio mentre si aspettava deve sapere lo stesso com'è andata.
  const c = altTarget === aperto ? copiaAperta() : undefined;
  if (problema && c) { mostraConferma(c, problema); $("#altSheet").focus(); return; }
  toast(problema || "Ci sei! 🎉");
  if (altTarget === aperto) chiudiAltrove();
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !altTarget) return;
  e.preventDefault();
  chiudiAltrove();
});

/** Il foglio aperto si chiude se la Copia non c'è più. */
export function aggiornaAltrove() {
  if (altTarget && !copiaAperta()) chiudiAltrove();
}
