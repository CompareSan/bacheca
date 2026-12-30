// "Da vedere": ciò che aspetta una risposta dei Referenti.
import type { AdesioneAltrove, Copia } from "./altre-scuole";
import { NOME_TIPO } from "./annuncio";
import { type Condivisibile, type Condivisione, ultimaDomanda } from "./condivisione";
import { orarioMessaggio } from "./conversazione";
import { type ScuolaFederazione, nomeScuola } from "./federazione";
import { esc } from "./html";
import { type Membro, nomeHTML } from "./membro";
import { conversazioneMembroHTML } from "./referenti-conversazioni";
import { type Segnalazione, segnalazioneHTML } from "./segnalazioni";

interface AnnuncioDaVedere extends Condivisibile {
  testo: string;
  luogo: string | null;
  quando: string | null;
}
export interface DomandaInAttesa<A extends AnnuncioDaVedere = AnnuncioDaVedere> {
  annuncio: A;
  condivisione: Condivisione;
}

/** Le domande di condivisione senza risposta, dalla più vecchia. */
export const domandeInAttesa = <A extends AnnuncioDaVedere>(annunci: A[]): DomandaInAttesa<A>[] =>
  annunci
    .flatMap((annuncio) => {
      const condivisione = ultimaDomanda(annuncio);
      return condivisione?.stato === "in_attesa" ? [{ annuncio, condivisione }] : [];
    })
    .sort((a, b) => a.condivisione.id - b.condivisione.id);

/**
 * Le Adesioni dei Membri in altre Scuole che nessun Referente ha ancora visto, dalla più vecchia. Non le
 * proprie, né quelle mai riuscite o già tolte.
 */
export const adesioniDaVedere = (adesioni: AdesioneAltrove[], me: string) => adesioni
  .filter((a) => a.utente_id !== me && !a.vista && (a.stato === "confermata" || a.stato === "chiusa"))
  .sort((a, b) => a.aderito_il.localeCompare(b.aderito_il));

/** `rifiuto` è la domanda di cui si sta scrivendo il motivo del rifiuto. */
export function daVedereHTML(
  domande: DomandaInAttesa[], adesioni: AdesioneAltrove[], copie: Copia[], scuole: ScuolaFederazione[],
  membri: Membro[], me: string, rifiuto: number | null, segnalazioni: Segnalazione[] = [],
): string {
  if (!domande.length && !adesioni.length && !segnalazioni.length)
    return `<div class="empty"><b>Niente da vedere</b>Qui trovi le domande di condividere un Annuncio, le Adesioni dei Membri in altre Scuole e le Segnalazioni.</div>`;
  return `<div class="list">${domande.map(({ annuncio: a, condivisione: c }) => `
    <article class="li dv">
      <span class="tag">${NOME_TIPO[a.tipo]}</span>
      <h4>${esc(a.titolo)}</h4>
      ${a.testo ? `<p>${esc(a.testo)}</p>` : ""}
      ${a.luogo ? `<p>📍 Luogo: ${esc(a.luogo)}</p>` : ""}
      ${a.quando ? `<p>🗓 Quando: ${esc(a.quando)}</p>` : ""}
      <p class="hint">${nomeHTML(a.autore_id, membri, me)} · domanda di condivisione · ${esc(orarioMessaggio(c.chiesta_il))}</p>
      ${c.id === rifiuto
        ? `<form data-rifiuta="${c.id}">
            <label for="dvMotivo">Motivo del rifiuto (lo legge l'Autore)</label>
            <textarea class="field" id="dvMotivo" maxlength="300" required></textarea>
            <div class="row"><button type="button" class="btn ghost" data-dv="lascia">Annulla</button><button class="btn">Rifiuta</button></div>
          </form>`
        : `<div class="row"><button type="button" class="btn ghost" data-dv="rifiuta" data-id="${c.id}">Rifiuta…</button><button type="button" class="btn" data-dv="approva" data-id="${c.id}">Approva</button></div>`}
    </article>`).join("")}${segnalazioni.map((s) => segnalazioneHTML(s, scuole, membri, me)).join("")}${adesioni.map((a) => adesioneHTML(a, copie, scuole, membri, me)).join("")}</div>`;
}

function adesioneHTML(a: AdesioneAltrove, copie: Copia[], scuole: ScuolaFederazione[], membri: Membro[], me: string): string {
  const copia = copie.find((c) => c.scuola_id === a.scuola_id && c.id === a.annuncio_id);
  const scuola = nomeScuola(scuole, a.scuola_id);
  return `
    <article class="li dv">
      ${copia ? `<span class="tag">${NOME_TIPO[copia.tipo]}</span>` : ""}<span class="tag ex">🏫 ${esc(scuola)}</span>
      <h4>${copia ? esc(copia.titolo) : "Un Annuncio che non si vede più"}</h4>
      <p class="hint">${nomeHTML(a.utente_id, membri, me)} · ${esc(scuola)} · Adesione in un'altra Scuola · ${esc(orarioMessaggio(a.aderito_il))}</p>
      ${a.stato === "chiusa" ? `<p class="hint">L'Annuncio non è più Aperto o Condiviso.</p>` : ""}
      ${conversazioneMembroHTML(a, membri, me)}
      <div class="row"><button type="button" class="btn ghost" data-dv="togli" data-id="${a.id}">Togli l'Adesione</button><button type="button" class="btn" data-dv="vista" data-id="${a.id}">Vista</button></div>
    </article>`;
}
