// Cambiare la propria password: dal foglio della Scuola, o subito dopo essere entrati con una provvisoria.
import { campiPasswordHTML } from "./accesso";
import { $, messaggioErrore, toast, user } from "./bacheca";
import { supabase } from "./supabase";

/** Legge i campi di campiPasswordHTML e cambia la password. Se non riesce lo scrive sotto i campi. */
export async function cambiaPassword(f: HTMLFormElement): Promise<boolean> {
  const campo = (id: string) => f.querySelector<HTMLInputElement>(id)!.value;
  const dillo = (testo: string) => { f.querySelector("#pErr")!.textContent = testo; return false; };
  if (campo("#pNuova") !== campo("#pRipeti")) return dillo("Le due password nuove non sono uguali.");
  const { data, error } = await supabase.rpc("cambia_password", { p_attuale: campo("#pAttuale"), p_nuova: campo("#pNuova") });
  if (error) return dillo(messaggioErrore(error));
  if (!data) return dillo("La password di adesso è sbagliata. Dopo molti tentativi bisogna aspettare un'ora.");
  return true;
}

export function apriPassword() {
  $("#pwSheet").innerHTML = `
    <h3 id="pwTitle">Cambia password</h3>
    <form>
      ${campiPasswordHTML(user?.email ?? "", "Password di adesso")}
      <div class="row">
        <button type="button" class="btn ghost" data-pw="chiudi">Annulla</button>
        <button class="btn">Cambia</button>
      </div>
    </form>`;
  $("#pwBg").classList.add("open");
  $("#pAttuale").focus();
}
export function chiudiPassword() {
  $("#pwBg").classList.remove("open");
  $("#pwSheet").innerHTML = "";
}
$("#pwBg").addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  if (t.id === "pwBg" || t.closest("[data-pw='chiudi']")) chiudiPassword();
});
$("#pwBg").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target as HTMLFormElement;
  const btn = f.querySelector<HTMLButtonElement>("button:not([type=button])")!;
  btn.disabled = true;
  const ok = await cambiaPassword(f);
  btn.disabled = false;
  if (ok) { chiudiPassword(); toast("Password cambiata"); }
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !$("#pwBg").classList.contains("open")) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  chiudiPassword();
}, true);
