// Il foglio con cui un Referente Nasconde una Copia, e il pulsante che lo apre.
import { $, adesioniAltrove, adesioniMembri, copie, esegui, me, membri, ricarica } from "./bacheca";
import { aderentiDellaCopia, nascondiCopiaHTML } from "./nascondere-copia";
import { supabase } from "./supabase";

// Un Referente Nasconde una Copia sulla bacheca di questa Scuola, o la mostra di nuovo. Se dei Membri
// hanno aderito, prima li vede e sceglie se togliere le loro Adesioni.
const nascondiCopia = (scuola: string, id: string, nascosta: boolean, togli = false) =>
  esegui(supabase.rpc("nascondi_copia", { p_scuola: scuola, p_copia: id, p_nascosta: nascosta, p_togli_adesioni: togli }),
    !nascosta ? "Di nuovo visibile" : togli ? "Nascosta, e Adesioni tolte" : "Nascosta ai Membri della tua Scuola");
$("#list").addEventListener("click", async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-nascondi-copia]");
  if (!b) return;
  const nascosta = b.dataset.nascondiCopia === "true";
  const [scuola, id] = [b.dataset.scuola!, b.dataset.id!];
  const copia = copie.find((c) => c.scuola_id === scuola && c.id === id);
  if (nascosta && copia && aderentiDellaCopia(copia, [...adesioniAltrove, ...adesioniMembri]).length) {
    ncTarget = { scuola, id };
    aggiornaNascondiCopia();
    $("#ncBg").classList.add("open");
    $("#ncSheet").focus();
    return;
  }
  b.disabled = true;
  if (await nascondiCopia(scuola, id, nascosta)) await ricarica();
  else b.disabled = false;
});

let ncTarget: { scuola: string; id: string } | null = null;
/** Il foglio segue la Bacheca: si chiude se la Copia non c'è più o è già Nascosta. */
export function aggiornaNascondiCopia() {
  if (!ncTarget) return;
  const { scuola, id } = ncTarget;
  const copia = copie.find((c) => c.scuola_id === scuola && c.id === id);
  if (!copia || copia.nascosta) { chiudiNascondiCopia(); return; }
  $("#ncSheet").innerHTML = nascondiCopiaHTML(copia, aderentiDellaCopia(copia, [...adesioniAltrove, ...adesioniMembri]), membri, me());
}
function chiudiNascondiCopia() {
  const t = ncTarget;
  ncTarget = null;
  $("#ncBg").classList.remove("open");
  if (t) document.querySelector<HTMLElement>(`[data-nascondi-copia][data-scuola="${t.scuola}"][data-id="${t.id}"]`)?.focus();
}
$("#ncBg").addEventListener("click", async (e) => {
  const t = e.target as HTMLElement;
  if (t.id === "ncBg" || t.closest("[data-nc='chiudi']")) { chiudiNascondiCopia(); return; }
  const b = t.closest<HTMLButtonElement>("[data-nc]");
  if (!b || !ncTarget) return;
  b.disabled = true;
  const ok = await nascondiCopia(ncTarget.scuola, ncTarget.id, true, b.dataset.nc === "togli");
  b.disabled = false;
  if (ok) chiudiNascondiCopia();
  await ricarica();
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !ncTarget) return;
  e.preventDefault();
  chiudiNascondiCopia();
});
