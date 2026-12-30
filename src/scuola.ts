// Il foglio della Scuola: i Membri, per i Referenti la Federazione, e il proprio account.
import type { ChiLegge } from "./bacheca";
import { esc } from "./html";
import { avatarHTML, nomeElencoMembri } from "./membro";

/** Accanto al proprio nome, per chi è Referente. L'ultimo non può lasciare: lo decide il database. */
const incaricoHTML = (altri: boolean) => altri
  ? `<button type="button" class="mini" data-c="lascia">Lascia l'incarico</button>` : "";

/** `federazione`: l'elenco delle Scuole già in HTML; lo vedono solo i Referenti. */
export function scuolaHTML(nomeScuola: string, { membri, me, referente }: ChiLegge, federazione: string): string {
  const altriReferenti = membri.some((m) => m.referente && m.id !== me);
  const ultimo = referente && !altriReferenti;
  return `
    <h3>${esc(nomeScuola)}</h3>
    <h4>Membri (${membri.length})</h4>
    <div class="list">${membri.map((m) => `
      <div class="li">${avatarHTML(m.id, membri, me)}<span class="grow">${nomeElencoMembri(m, me)}</span>
        ${m.referente ? `<span class="tag" style="background:var(--yellow)">Referente</span>` : ""}
        ${referente && !m.referente ? (m.personale
          ? `<button type="button" class="mini" data-c="promote" data-id="${esc(m.id)}">Rendi Referente</button><button type="button" class="mini" data-c="studente" data-id="${esc(m.id)}">Togli Personale</button>`
          : `<button type="button" class="mini" data-c="personale" data-id="${esc(m.id)}">Segna Personale</button>`) : ""}
        ${referente && m.id === me ? incaricoHTML(altriReferenti) : ""}
        ${referente && m.id !== me ? `<button type="button" class="mini danger" data-c="remove" data-id="${esc(m.id)}">Rimuovi</button>` : ""}
      </div>`).join("")}</div>
    ${ultimo ? `<p class="hint">Sei l'unico Referente. Per lasciare l'incarico devi prima nominarne un altro.</p>` : ""}
    ${referente ? `<button type="button" class="btn ghost" data-c="persone">Persone e password</button>` : ""}
    <div id="scuoleFederazione">${referente ? federazione : ""}</div>
    <h4>Il tuo account</h4>
    <div class="row" style="margin-top:0">
      <button type="button" class="btn ghost" data-c="password">Cambia password</button>
      <button type="button" class="btn ghost" data-c="logout">Esci</button>
    </div>
    ${ultimo ? `<p class="note"><b>Sei l'unico Referente.</b> Se elimini l'account la bacheca diventa in sola lettura per tutti, finché il dirigente non ne fa nominare un altro.</p>` : ""}
    <button type="button" class="mini danger" data-c="delete">Elimina il mio account</button>
    <div class="row"><button type="button" class="btn" data-c="close">Chiudi</button></div>`;
}
