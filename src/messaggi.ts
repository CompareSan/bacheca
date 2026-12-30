// I Messaggi di una Conversazione di questa Scuola. Quelli di un'altra sono in conversazione-altrove.ts.
import type { ChiLegge } from "./bacheca";
import { type Messaggio, orarioMessaggio } from "./conversazione";
import { esc } from "./html";
import { avatarAdesioneHTML, nomeAdesioneHTML } from "./membro";
import { pulsanteSegnalaHTML } from "./segnalazioni";

export function messaggiHTML(messaggi: Messaggio[], { membri, esterni, me, referente }: ChiLegge): string {
  if (!messaggi.length) return `<div class="vuoto">Ancora nessun Messaggio: rompi il ghiaccio!</div>`;
  return messaggi.map((m) => {
    const autore = { utente_id: m.autore_id, persona_id: m.persona_id };
    // Nascondi/Mostra solo per i Referenti (la regola vera è in nascondi_messaggio).
    return `
      <div class="msg ${m.autore_id === me ? "mio" : ""} ${m.nascosto ? "nascosto" : ""}">
        <div class="msgHead">${avatarAdesioneHTML(autore, membri, esterni, me)}<b>${nomeAdesioneHTML(autore, membri, esterni, me)}</b><time datetime="${esc(m.created_at)}">${esc(orarioMessaggio(m.created_at))}</time>
          ${m.nascosto ? `<span class="tag hid" title="Lo vedono solo l'autore e i Referenti">Nascosto</span>` : ""}
          ${referente ? `<button type="button" class="mini" data-msg="${m.id}" data-nascondi="${!m.nascosto}">${m.nascosto ? "Mostra" : "Nascondi"}</button>` : ""}
          ${m.persona_id !== null ? pulsanteSegnalaHTML("messaggio", m.id) : ""}</div>
        <p>${esc(m.testo)}</p>
      </div>`;
  }).join("");
}
