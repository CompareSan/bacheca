// Il foglio per segnalare una Copia, un Annuncio Condiviso o un Messaggio tra Scuole.
import { $, esegui } from "./bacheca";
import type { apriConversazioneAltrove } from "./conversazione-altrove";
import { ca } from "./foglio-conversazione-altrove";
import { type OggettoSegnalazione, segnalaHTML } from "./segnalazioni";
import { supabase } from "./supabase";

/** Se nei Dettagli è aperta una Conversazione privata. La imposta main.ts. */
let privataNeiDettagli = () => false;
export const impostaPrivataNeiDettagli = (f: () => boolean) => { privataNeiDettagli = f; };

// Chi può segnalare cosa lo decide il database (segnala_*); il foglio sta sopra gli altri.

let sg: {
  oggetto: OggettoSegnalazione; id: string; scuola?: string; dove?: Parameters<typeof apriConversazioneAltrove>[0]; da: HTMLElement;
} | null = null;

function apriSegnala(b: HTMLElement) {
  const oggetto = b.dataset.segnala as OggettoSegnalazione;
  // Un Messaggio letto da fuori si segnala con l'indirizzo della Conversazione aperta, o con l'Adesione del Membro.
  const dove = oggetto === "messaggio_altrove" ? ca?.dove : undefined;
  if (oggetto === "messaggio_altrove" && !dove) return;
  sg = { oggetto, id: b.dataset.id!, scuola: b.dataset.scuola, dove, da: b };
  // In una Conversazione privata chi ha scritto può capire chi ha segnalato.
  const privata = oggetto === "messaggio_altrove" ? !!ca?.privata : oggetto === "messaggio" && privataNeiDettagli();
  $("#sgSheet").innerHTML = segnalaHTML(oggetto, privata);
  $("#sgBg").classList.add("open");
  $("#sgMotivo").focus();
}
function chiudiSegnala() {
  if (!sg) return;
  const { da } = sg;
  sg = null;
  $("#sgBg").classList.remove("open");
  if (da.isConnected) da.focus();
}
function segnala(s: NonNullable<typeof sg>, motivo: string) {
  switch (s.oggetto) {
    case "annuncio": return supabase.rpc("segnala_annuncio", { p_annuncio: s.id, p_motivo: motivo });
    case "copia": return supabase.rpc("segnala_copia", { p_scuola: s.scuola!, p_copia: s.id, p_motivo: motivo });
    case "messaggio": return supabase.rpc("segnala_messaggio", { p_messaggio: Number(s.id), p_motivo: motivo });
    case "messaggio_altrove": {
      const dove = s.dove!;
      return "adesione" in dove
        ? supabase.rpc("segnala_messaggio_membro", { p_adesione: dove.adesione, p_messaggio: Number(s.id), p_motivo: motivo })
        : supabase.rpc("segnala_messaggio_altrove", {
          p_scuola: dove.scuola, p_annuncio: dove.annuncio, p_gruppo: dove.gruppo, p_messaggio: Number(s.id), p_motivo: motivo,
        });
    }
  }
}
document.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-segnala]");
  if (b) { e.stopPropagation(); apriSegnala(b); }
}, true);
$("#sgBg").addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  if (t.id === "sgBg" || t.closest("[data-sg='chiudi']")) chiudiSegnala();
});
$("#sgBg").addEventListener("submit", async (e) => {
  e.preventDefault();
  const s = sg;
  if (!s) return;
  const btn = (e.target as HTMLFormElement).querySelector<HTMLButtonElement>("button:not([type=button])")!;
  btn.disabled = true;
  const ok = await esegui(segnala(s, $<HTMLTextAreaElement>("#sgMotivo").value), "Segnalazione inviata ai Referenti");
  btn.disabled = false;
  if (ok && sg === s) chiudiSegnala();
});
// Prima di tutti gli altri fogli: si chiude solo questo, che sta sopra.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !sg) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  chiudiSegnala();
}, true);
