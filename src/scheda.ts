// La scheda di un Annuncio nella bacheca.
import { type Annuncio, type ChiLegge, KINDS, propostaDi } from "./bacheca";
import { badgeVuotoHTML } from "./badge";
import { eCondiviso, etichettaCondivisione } from "./condivisione";
import { conversazioniPrivate } from "./conversazione";
import { esc } from "./html";
import { avatarAdesioneHTML, nomeHTML, quantiPersonale, senzaReferenti } from "./membro";
import { pulsanteSegnalaHTML } from "./segnalazioni";

/** Le Conversazioni private di una Richiesta che chi legge può aprire. */
export const privateDi = (r: Annuncio, annunci: Annuncio[], l: ChiLegge) =>
  conversazioniPrivate(r, propostaDi(r, annunci), l.me, l.referente);
export const haDettagli = (p: Annuncio, annunci: Annuncio[], l: ChiLegge) =>
  p.tipo === "proposta" || privateDi(p, annunci, l).length > 0;

/** La scheda di un Annuncio. `imgs`: gli indirizzi delle foto del Racconto. */
export function schedaHTML(p: Annuncio, annunci: Annuncio[], l: ChiLegge, inFederazione: boolean, imgs: string[]): string {
  const { membri, esterni, me, referente: isRef } = l;
  const concluso = p.stato === "concluso";
  const K = KINDS[p.tipo];
  const parts = p.adesioni;
  const mine = parts.some((a) => a.utente_id === me);
  const isAutore = p.autore_id === me;
  const proposta = propostaDi(p, annunci);
  const respProposta = proposta?.autore_id === me;
  const total = parts.length;
  // Sulla scheda si vedono solo le prime iniziali: i nomi sono nell'elenco che si apre toccandole.
  const pers = quantiPersonale(parts, membri, esterni);
  const id = esc(p.id);
  // In sola lettura si può solo togliere: la propria Adesione, o i propri Annunci.
  const attiva = !senzaReferenti(membri);

  let actions = "";
  if (!concluso) {
    if (p.tipo === "proposta" && isAutore) actions += `<span class="btn on" title="Sei l'Autore">${K.joined}</span>`;
    else if (!(p.tipo !== "proposta" && isAutore) && !p.nascosto && (attiva || mine))
      actions += `<button class="btn ${mine ? "on" : ""}" data-act="join" data-id="${id}">${mine ? K.joined : K.join}</button>`;
    if (attiva && p.tipo === "proposta" && isAutore) actions += `<button class="btn ghost" data-act="done" data-id="${id}">🏁 Concludi</button>`;
    if (attiva && p.tipo !== "proposta" && (isAutore || respProposta)) actions += `<button class="btn ghost" data-act="ok" data-id="${id}">✓ ${K.done}</button>`;
    if (isAutore || isRef) actions += `<button class="mini" data-act="ritira" data-id="${id}">Ritira</button>`;
  }
  const condivisione = etichettaCondivisione(p, me, isRef, inFederazione);
  if (condivisione) actions += `<button class="mini" data-act="condivisione" data-id="${id}" aria-haspopup="dialog">${condivisione} ›</button>`;
  const apribile = haDettagli(p, annunci, l);
  if (apribile) actions += `<button class="mini" data-act="dettagli" data-id="${id}">${p.tipo === "proposta" ? "Dettagli ›" : "💬 Conversazione ›"}${badgeVuotoHTML({ annuncio: p.id })}</button>`;
  if (isRef) actions += `<button class="mini" data-act="hide" data-id="${id}">${p.nascosto ? "Mostra a tutti" : "Nascondi"}</button>`;
  if (inFederazione && eCondiviso(p)) actions += pulsanteSegnalaHTML("annuncio", p.id);

  let legame = "";
  if (proposta) legame = `<div class="for">per 💡 <b>${esc(proposta.titolo)}</b></div>`;
  if (p.tipo === "proposta" && !concluso) {
    const coll = annunci.filter((r) => r.proposta_id === p.id && r.stato === "aperto");
    const e = coll.filter((r) => r.tipo === "esperto").length, m = coll.filter((r) => r.tipo === "materiale").length;
    if (e || m) legame = `<div class="for">Cerca ${[e && `🧑‍🔬 ${e} espert${e > 1 ? "i" : "o"}`, m && `🧰 ${m} material${m > 1 ? "i" : "e"}`].filter(Boolean).join(" · ")}</div>`;
  }

  return `<article class="card ${concluso ? "finito" : p.tipo}${apribile ? " apribile" : ""}"${apribile ? ` data-dettagli="${id}"` : ""}>
    <span class="tag">${concluso ? "🏁 Concluso" : K.tag}</span>${p.nascosto ? `<span class="tag hid">Nascosto</span>` : ""}${inFederazione && eCondiviso(p) ? `<span class="tag ex">Condiviso</span>` : ""}
    <h4>${esc(p.titolo)}</h4>
    ${p.testo ? `<p>${esc(p.testo)}</p>` : ""}
    ${concluso && p.racconto ? `<p style="margin-top:8px"><b>Com'è andata:</b> ${esc(p.racconto)}</p>` : ""}
    ${imgs.length ? `<div class="photos">${imgs.map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="" loading="lazy"></a>`).join("")}</div>` : ""}
    ${legame}
    ${total
      ? `<button type="button" class="people" data-act="adesioni" data-id="${id}" aria-haspopup="dialog"><span class="avs" aria-hidden="true">${parts.slice(0, 6).map((a) => avatarAdesioneHTML(a, membri, esterni, me)).join("")}</span><span class="quanti">${total} ${concluso ? "hanno partecipato" : K.who}${pers ? ` (${pers} del personale)` : ""}<span class="sr">: vedi i nomi</span><span aria-hidden="true"> ›</span></span></button>`
      : `<div class="people">${attiva ? "Ancora nessuno: sii il primo!" : "Ancora nessuno"}</div>`}
    <div class="by">di ${nomeHTML(p.autore_id, membri, me)}</div>
    ${actions ? `<div class="actions">${actions}</div>` : ""}
  </article>`;
}
