// Il foglio per condividere un Annuncio con le altre Scuole.
import { $, annunci, confermato, esegui, inFederazione, me, membri, propostaDi, ricarica, sonoReferente } from "./bacheca";
import { condivisioneHTML, eCondiviso, etichettaCondivisione } from "./condivisione";
import { supabase } from "./supabase";

export let condTarget: string | null = null;
/** Le Adesioni da altre Scuole che l'interruzione chiuderà, lette dal database a ogni aggiornamento. */
let condDaChiudere: number | null = null;

export function apriCondivisione(id: string) {
  condTarget = id;
  condDaChiudere = null;
  aggiornaCondivisione();
  $("#condBg").classList.add("open");
  $("#condSheet").focus();
}
/** Il foglio aperto segue la Bacheca; si chiude se sull'Annuncio non c'è più niente da fare. */
export function aggiornaCondivisione() {
  if (!condTarget) return;
  const p = annunci.find((x) => x.id === condTarget);
  if (!p || !etichettaCondivisione(p, me(), sonoReferente(), inFederazione())) { chiudiCondivisione(); return; }
  $("#condSheet").innerHTML = condivisioneHTML(p, propostaDi(p, annunci), membri, me(), inFederazione(), condDaChiudere);
  if (eCondiviso(p)) void leggiDaChiudere(p.id);
}
async function leggiDaChiudere(id: string) {
  const { data } = await supabase.rpc("adesioni_da_chiudere", { p_annuncio: id });
  const p = annunci.find((x) => x.id === id);
  if (condTarget !== id || typeof data !== "number" || data === condDaChiudere || !p) return;
  condDaChiudere = data;
  $("#condSheet").innerHTML = condivisioneHTML(p, propostaDi(p, annunci), membri, me(), inFederazione(), condDaChiudere);
}
export function chiudiCondivisione() {
  const id = condTarget;
  condTarget = null;
  $("#condBg").classList.remove("open");
  if (id) document.querySelector<HTMLElement>(`[data-act="condivisione"][data-id="${id}"]`)?.focus();
}
const CONDIVISIONE = {
  chiedi: ["chiedi_condivisione", "Domanda inviata ai Referenti"],
  annulla: ["annulla_condivisione", "Domanda annullata"],
  interrompi: ["interrompi_condivisione", "Condivisione interrotta"],
} as const;
$("#condBg").addEventListener("click", async (e) => {
  const t = e.target as HTMLElement;
  if (t.id === "condBg") { chiudiCondivisione(); return; }
  const b = t.closest<HTMLButtonElement>("[data-cond]");
  if (!b || !condTarget) return;
  if (b.dataset.cond === "chiudi") { chiudiCondivisione(); return; }
  if (b.dataset.cond === "interrompi" && !confermato(b)) return;
  const [rpc, fatto] = CONDIVISIONE[b.dataset.cond as keyof typeof CONDIVISIONE];
  b.disabled = true;
  await esegui(supabase.rpc(rpc, { p_annuncio: condTarget }), fatto);
  b.disabled = false;
  // Anche dopo un errore: di solito nel frattempo qualcuno ha risposto o interrotto.
  await ricarica();
  if (condTarget) $("#condSheet").focus();
});
