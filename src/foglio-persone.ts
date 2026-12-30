// Il foglio con cui i Referenti aggiungono persone e danno password nuove. Chi può farlo lo decide il database.
import { $, confermato, esegui, membri, messaggioErrore, toast } from "./bacheca";
import { type AccountScuola, type PasswordProvvisoria, leggiPersone, passwordTesto, personeHTML } from "./persone";
import { supabase } from "./supabase";

let aperto = false;
let account: AccountScuola[] = [];
let nuove: PasswordProvvisoria[] | null = null;

const disegna = () => void ($("#peSheet").innerHTML =
  personeHTML(account, new Set(membri.filter((m) => m.referente).map((m) => m.id)), nuove));

/** Rilegge gli account. Ciò che si sta scrivendo resta. */
async function aggiorna() {
  const { data, error } = await supabase.rpc("account_della_scuola");
  if (!aperto) return;
  if (error) { toast(messaggioErrore(error)); return; }
  account = data as AccountScuola[];
  if (nuove) return;
  const scritto = document.querySelector<HTMLTextAreaElement>("#peTesto")?.value ?? "";
  disegna();
  $<HTMLTextAreaElement>("#peTesto").value = scritto;
}

export async function apriPersone() {
  aperto = true;
  account = [];
  nuove = null;
  disegna();
  $("#peBg").classList.add("open");
  $("#peSheet").focus();
  await aggiorna();
}
export function chiudiPersone() {
  aperto = false;
  nuove = null;
  $("#peBg").classList.remove("open");
  $("#peSheet").innerHTML = "";
}
/** Le password si vedono una volta sola: con un tocco fuori dal foglio, o con Esc, non si perdono. */
const chiudiSePuoi = () => { if (nuove) toast("Prima consegna o copia le password, poi tocca Fatto"); else chiudiPersone(); };

function mostraNuove(p: PasswordProvvisoria[]) {
  nuove = p;
  disegna();
  $("#peSheet").scrollTop = 0;
  $("#peSheet").focus();
}

$("#peBg").addEventListener("submit", async (e) => {
  e.preventDefault();
  const letto = leggiPersone($<HTMLTextAreaElement>("#peTesto").value);
  if ("errore" in letto) { $("#peErr").textContent = letto.errore; return; }
  const btn = (e.target as HTMLFormElement).querySelector<HTMLButtonElement>("button")!;
  btn.disabled = true;
  $("#peErr").textContent = "";
  const { data, error } = await supabase.rpc("aggiungi_persone", { p_persone: letto.persone });
  btn.disabled = false;
  if (error) { $("#peErr").textContent = messaggioErrore(error); return; }
  mostraNuove(data as PasswordProvvisoria[]);
  void aggiorna();
});

$("#peBg").addEventListener("click", async (e) => {
  const t = e.target as HTMLElement;
  if (t.id === "peBg") { chiudiSePuoi(); return; }
  const b = t.closest<HTMLButtonElement>("[data-pe]");
  if (!b) return;
  const id = b.dataset.id!;
  switch (b.dataset.pe) {
    case "chiudi":
      chiudiPersone();
      break;
    case "viste":
      nuove = null;
      disegna();
      break;
    case "copia":
      try {
        await navigator.clipboard.writeText(passwordTesto(nuove ?? []));
        toast("Copiate");
      } catch {
        toast("Non riesco a copiare: selezionale a mano");
      }
      break;
    case "password": {
      if (!confermato(b)) return;
      b.disabled = true;
      const { data, error } = await supabase.rpc("nuova_password", { p_utente: id });
      b.disabled = false;
      if (error) { toast(messaggioErrore(error)); return; }
      mostraNuove(data as PasswordProvvisoria[]);
      break;
    }
    case "togli":
      if (!confermato(b)) return;
      if (await esegui(supabase.rpc("rimuovi_membro", { p_utente: id }), "Tolto dalla Scuola")) await aggiorna();
      break;
  }
});
// Prima del foglio della Scuola, su cui si apre.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !aperto) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  chiudiSePuoi();
}, true);
