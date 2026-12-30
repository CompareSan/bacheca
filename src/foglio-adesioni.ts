// Il foglio con chi ha un'Adesione: tutti i nomi, per ogni Membro che vede l'Annuncio.
import { $, KINDS, annunci, confermato, esegui, esterni, me, membri, ricarica, sonoReferente } from "./bacheca";
import { elencoHTML } from "./membro";
import { supabase } from "./supabase";

let adTarget: string | null = null;

export function apriAdesioni(id: string) {
  adTarget = id;
  aggiornaAdesioni();
  $("#adBg").classList.add("open");
  $("#adSheet").focus();
}
/** L'elenco aperto segue la Bacheca; si chiude se l'Annuncio non c'è più. */
export function aggiornaAdesioni() {
  if (!adTarget) return;
  const p = annunci.find((x) => x.id === adTarget);
  if (!p) { chiudiAdesioni(); return; }
  $("#adTitle").textContent = p.titolo;
  $("#adSub").textContent = `${p.adesioni.length} ${p.stato === "concluso" ? "hanno partecipato" : KINDS[p.tipo].who}`;
  $("#adList").innerHTML = elencoHTML(p.adesioni, membri, esterni, me(), sonoReferente() && p.stato === "aperto");
}
export function chiudiAdesioni() {
  const id = adTarget;
  adTarget = null;
  $("#adBg").classList.remove("open");
  // Chi usa la tastiera torna da dove era partito (la scheda può essere stata ridisegnata).
  if (id) document.querySelector<HTMLElement>(`[data-act="adesioni"][data-id="${id}"]`)?.focus();
}
$("#adClose").addEventListener("click", chiudiAdesioni);
// Un Referente toglie chi ha aderito da un'altra Scuola.
$("#adList").addEventListener("click", async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-togli]");
  if (!b || !confermato(b)) return;
  b.disabled = true;
  await esegui(supabase.rpc("togli_adesione_da_fuori", { p_adesione: Number(b.dataset.togli) }), "Adesione tolta");
  b.disabled = false;
  // Anche dopo un errore: di solito nel frattempo l'ha tolta qualcun altro.
  await ricarica();
  if (adTarget) $("#adSheet").focus();
});
$("#adBg").addEventListener("click", (e) => { if ((e.target as HTMLElement).id === "adBg") chiudiAdesioni(); });
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !adTarget) return;
  e.preventDefault();
  chiudiAdesioni();
});
