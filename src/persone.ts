// Il foglio con cui i Referenti aggiungono persone alla Scuola e danno password nuove.
import { esc } from "./html";

export interface Persona { nome: string; cognome: string; email: string }
/** Ciò che il server mostra una volta sola. `nome` e `cognome` mancano per una password rifatta. */
export interface PasswordProvvisoria { nome?: string; cognome?: string; email: string; password: string }
/** Da account_della_scuola. `entrato`: ha completato il profilo, quindi è Membro. */
export interface AccountScuola extends Persona { id: string; entrato: boolean }

/** Una persona per riga: nome, cognome, email. Va bene anche ciò che si copia da un foglio di calcolo. */
export function leggiPersone(testo: string): { persone: Persona[] } | { errore: string } {
  const persone: Persona[] = [];
  for (const [i, riga] of testo.split(/\r?\n/).entries()) {
    if (!riga.trim()) continue;
    const campi = riga.split(/[\t;,]/).map((c) => c.trim());
    if (campi.length !== 3 || campi.some((c) => !c))
      return { errore: `Riga ${i + 1}: scrivi nome, cognome ed email separati da virgole.` };
    const [nome, cognome, email] = campi;
    persone.push({ nome, cognome, email });
  }
  return persone.length ? { persone } : { errore: "Scrivi almeno una persona." };
}

/** Da incollare in un foglio di calcolo o in un messaggio. */
export const passwordTesto = (nuove: PasswordProvvisoria[]) =>
  nuove.map((p) => [p.nome, p.cognome, p.email, p.password].filter(Boolean).join("\t")).join("\n");

const nuoveHTML = (nuove: PasswordProvvisoria[]) => `
    <h3 id="peTitle">${nuove.length > 1 ? "Password provvisorie" : "Password provvisoria"}</h3>
    <p class="note"><b>Le vedi solo adesso.</b> Consegna a ognuno la sua, di persona. Al primo accesso ne sceglierà una propria; dopo 30 giorni non vale più.</p>
    <div class="list">${nuove.map((p) => `
      <div class="li"><span class="grow">${esc([p.nome, p.cognome].filter(Boolean).join(" ") || p.email)}${p.nome ? `<br><small>${esc(p.email)}</small>` : ""}</span>
        <code class="provvisoria">${esc(p.password)}</code></div>`).join("")}</div>
    <div class="row">
      <button type="button" class="btn ghost" data-pe="copia">Copia</button>
      <button type="button" class="btn" data-pe="viste">Fatto</button>
    </div>`;

const accountHTML = (a: AccountScuola, referente: boolean) => `
      <div class="li"><span class="grow">${esc(`${a.nome} ${a.cognome}`.trim() || "Senza nome")}<br><small>${esc(a.email)}</small></span>
        ${referente ? `<span class="tag" style="background:var(--yellow)">Referente</span>`
          : `<button type="button" class="mini" data-pe="password" data-id="${esc(a.id)}">Nuova password</button>`}
        ${a.entrato ? "" : `<button type="button" class="mini danger" data-pe="togli" data-id="${esc(a.id)}">Togli</button>`}
      </div>`;

/** `nuove`: le password appena create, che coprono il resto finché non sono state lette. */
export function personeHTML(account: AccountScuola[], referenti: Set<string>, nuove: PasswordProvvisoria[] | null): string {
  if (nuove) return nuoveHTML(nuove);
  const elenco = (di: AccountScuola[]) => `<div class="list">${di.map((a) => accountHTML(a, referenti.has(a.id))).join("")}</div>`;
  const [attesi, entrati] = [account.filter((a) => !a.entrato), account.filter((a) => a.entrato)];
  return `
    <h3 id="peTitle">Persone e password</h3>
    <form id="peForm">
      <label for="peTesto">Aggiungi persone</label>
      <textarea class="field" id="peTesto" placeholder="Anna, Verdi, anna.verdi@scuola.it" required></textarea>
      <p class="hint">Una per riga: nome, cognome, email. Puoi incollarle da un foglio di calcolo, fino a 200 alla volta. Aggiungi solo chi è della Scuola.</p>
      <div class="err" id="peErr" role="alert"></div>
      <button class="btn">Aggiungi</button>
    </form>
    ${attesi.length ? `<h4>Non ancora entrati (${attesi.length})</h4>${elenco(attesi)}` : ""}
    <h4>Membri (${entrati.length})</h4>
    <p class="hint">Chi ha dimenticato la password ne riceve una provvisoria. A un Referente la dà chi gestisce il server.</p>
    ${elenco(entrati)}
    <div class="row"><button type="button" class="btn ghost" data-pe="chiudi">Chiudi</button></div>`;
}
