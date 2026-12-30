// Il foglio "Da vedere": ciò che aspetta i Referenti.
import {
  $, adesioniMembri, annunci, confermato, copie, esegui, inFederazione, me, membri, ricarica, scuoleFederazione, segnalazioni, sonoReferente,
} from "./bacheca";
import { adesioniDaVedere, daVedereHTML, domandeInAttesa } from "./da-vedere";
import { chiudiCondivisione, condTarget } from "./foglio-condivisione";
import { segnalazioniDaVedere } from "./segnalazioni";
import { supabase } from "./supabase";

/** La domanda di cui si sta scrivendo il motivo del rifiuto. */
let dvRifiuto: number | null = null;
const daVedereAperto = () => $("#dvBg").classList.contains("open");

export function aggiornaDaVedere() {
  const domande = domandeInAttesa(annunci);
  const quanti = domande.length + adesioniDaVedere(adesioniMembri, me()).length + segnalazioniDaVedere(segnalazioni).length;
  $("#dvBtn").hidden = !sonoReferente() || !inFederazione();
  if ($("#dvBtn").hidden) chiudiDaVedere();
  $("#dvConta").textContent = String(quanti);
  $("#dvConta").hidden = !quanti;
  // Chi sta scrivendo un motivo non deve perderlo se intanto la Bacheca cambia.
  const scrive = $("#dvList").querySelector(`[data-rifiuta="${dvRifiuto}"]`) && domande.some((d) => d.condivisione.id === dvRifiuto);
  if (daVedereAperto() && !scrive) renderDaVedere();
}
function renderDaVedere() {
  $("#dvList").innerHTML = daVedereHTML(
    domandeInAttesa(annunci), adesioniDaVedere(adesioniMembri, me()), copie, scuoleFederazione, membri, me(), dvRifiuto,
    segnalazioniDaVedere(segnalazioni));
}
export function chiudiDaVedere() {
  if (!daVedereAperto()) return;
  dvRifiuto = null;
  $("#dvBg").classList.remove("open");
  $("#dvBtn").focus();
}
/** Dopo una risposta la domanda sparisce dall'elenco: chi usa la tastiera resta nel foglio. */
async function dopoRisposta() {
  dvRifiuto = null;
  await ricarica();
  if (daVedereAperto()) $("#dvSheet").focus();
}
$("#dvBtn").addEventListener("click", () => {
  renderDaVedere();
  $("#dvBg").classList.add("open");
  $("#dvSheet").focus();
});
$("#dvBg").addEventListener("click", async (e) => {
  const t = e.target as HTMLElement;
  if (t.id === "dvBg") { chiudiDaVedere(); return; }
  const b = t.closest<HTMLButtonElement>("[data-dv]");
  if (!b) return;
  const id = Number(b.dataset.id);
  switch (b.dataset.dv) {
    case "chiudi":
      chiudiDaVedere();
      break;
    case "rifiuta":
      dvRifiuto = id;
      renderDaVedere();
      $("#dvMotivo").focus();
      break;
    case "lascia": {
      const lasciata = dvRifiuto;
      dvRifiuto = null;
      renderDaVedere();
      document.querySelector<HTMLElement>(`[data-dv="rifiuta"][data-id="${lasciata}"]`)?.focus();
      break;
    }
    case "approva":
      b.disabled = true;
      await esegui(supabase.rpc("approva_condivisione", { p_condivisione: id }), "Approvata: ora è Condiviso");
      await dopoRisposta();
      break;
    case "togli":
      if (!confermato(b)) break;
      b.disabled = true;
      await esegui(supabase.rpc("togli_adesione_membro", { p_adesione: id }), "Adesione tolta: il Membro lo vedrà");
      await dopoRisposta();
      break;
    case "vista":
      b.disabled = true;
      await esegui(supabase.rpc("segna_adesione_vista", { p_adesione: id }), "Segnata come vista");
      await dopoRisposta();
      break;
    case "gestita":
      b.disabled = true;
      await esegui(supabase.rpc("segna_segnalazione_gestita", { p_segnalazione: id }), "Segnalazione gestita");
      await dopoRisposta();
      break;
  }
});
$("#dvBg").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target as HTMLFormElement;
  const btn = f.querySelector<HTMLButtonElement>("button:not([type=button])")!;
  btn.disabled = true;
  const ok = await esegui(supabase.rpc("rifiuta_condivisione", {
    p_condivisione: Number(f.dataset.rifiuta), p_motivo: $<HTMLTextAreaElement>("#dvMotivo").value,
  }), "Rifiutata");
  btn.disabled = false;
  // Dopo un errore il motivo resta scritto; ricarica lo toglie solo se la domanda non c'è più.
  if (ok) await dopoRisposta(); else await ricarica();
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (condTarget) { e.preventDefault(); chiudiCondivisione(); }
  else if (daVedereAperto()) { e.preventDefault(); chiudiDaVedere(); }
});
