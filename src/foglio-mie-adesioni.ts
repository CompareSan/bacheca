// Il foglio "Le mie Adesioni" in altre Scuole.
import { $, adesioniAltrove, confermato, copie, esegui, ricarica, scuoleFederazione } from "./bacheca";
import { mostraNonLettiAltrove } from "./foglio-conversazione-altrove";
import { type MieAdesioni, mieAdesioniHTML } from "./mie-adesioni";
import { chiediAlServer } from "./server";
import { supabase } from "./supabase";

/** Ciò che hanno risposto le altre Scuole da quando il foglio è aperto. */
let mieRisposte: MieAdesioni | "attesa" | null = null;
export const mieAperte = () => $("#mieBg").classList.contains("open");
export function renderMie() {
  $("#mieList").innerHTML = mieAdesioniHTML(adesioniAltrove, copie, scuoleFederazione, mieRisposte);
  mostraNonLettiAltrove();
}
function chiudiMie() {
  if (!mieAperte()) return;
  $("#mieBg").classList.remove("open");
  // Tolta l'ultima Adesione, il pulsante non c'è più.
  ($("#mieBtn").hidden ? $("#altreBtn") : $("#mieBtn")).focus();
}
$("#mieBtn").addEventListener("click", async () => {
  mieRisposte = "attesa";
  renderMie();
  $("#mieBg").classList.add("open");
  $("#mieSheet").focus();
  const r = await chiediAlServer<MieAdesioni>("mie_adesioni_altrove");
  if (!mieAperte()) return;
  mieRisposte = r;
  await ricarica();
});
$("#mieBg").addEventListener("click", async (e) => {
  const t = e.target as HTMLElement;
  if (t.id === "mieBg" || t.closest("[data-mie='chiudi']")) { chiudiMie(); return; }
  const b = t.closest<HTMLButtonElement>("[data-mie]");
  if (!b) return;
  const id = Number(b.dataset.mie);
  const avviso = adesioniAltrove.find((a) => a.id === id)?.stato === "tolta";
  // Tolta una riga, la successiva prende il suo posto: senza conferma un doppio tocco toglierebbe anche quella.
  if (!avviso && !confermato(b)) return;
  b.disabled = true;
  await esegui(supabase.rpc("togli_adesione_altrove", { p_adesione: id }), avviso ? "Fatto" : "Adesione tolta");
  // Anche dopo un errore: di solito non c'era già più.
  await ricarica();
  if (mieAperte()) $("#mieSheet").focus();
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !mieAperte()) return;
  e.preventDefault();
  chiudiMie();
});
