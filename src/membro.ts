// Come si mostra il nome di un Utente. Accanto al nome di chi è Personale si legge sempre
// "personale" (GLOSSARY.md): ogni nome sulla bacheca passa da qui.
import { esc } from "./html";

/** Senza Referenti la bacheca è in sola lettura: lo decide il database, qui serve a dirlo e a non proporre azioni. */
export const senzaReferenti = (membri: Membro[]) => !membri.some((m) => m.referente);
export const AVVISO_SOLA_LETTURA =
  "<b>Bacheca in sola lettura.</b> La Scuola ora non ha Referenti: finché non ne viene nominato uno puoi leggere, ma non pubblicare, aderire o scrivere.";

/** Chi ha un profilo è Membro della Scuola. */
export interface Membro {
  id: string;
  nome: string;
  cognome: string;
  /** Lavora nella Scuola; chi non è Personale è uno studente. Un Referente è sempre Personale. */
  personale: boolean;
  referente: boolean;
}

/** Chi ha aderito da un'altra Scuola (aderenti_da_fuori): non è un Membro e non ha un profilo qui. */
export interface PersonaDaFuori {
  id: number;
  /** Intero solo per i Referenti; per gli altri nome e iniziale del cognome. null = "Utente di" seguito dalla Scuola. */
  nome: string | null;
  scuola: string;
  personale: boolean;
}

/** Di un Utente o di una persona di un'altra Scuola; di nessuno dei due = "Utente rimosso". */
export interface DiChi {
  utente_id: string | null;
  persona_id: number | null;
}

const COLORI = ["#d9462b", "#353a8c", "#5aa63c", "#3a9cc0", "#b8a91c", "#7b3a82", "#d3335e"];

const trova = (id: string | null, membri: Membro[]) => membri.find((m) => m.id === id);

/** Ha lasciato la Scuola o eliminato l'account. Lo dice l'elenco dei Membri, mai il nome mostrato. */
export const utenteRimosso = (id: string | null, membri: Membro[]) => !trova(id, membri);

/** Nome e cognome interi, come escono dalla Scuola quando si aderisce altrove. Non ancora passati da esc. */
export const nomeCompleto = (m: Pick<Membro, "nome" | "cognome">) => `${m.nome} ${m.cognome}`;

/** Solo nome e cognome, senza etichetta. */
function nomeSolo(id: string | null, membri: Membro[], me: string): string {
  if (id && id === me) return "Tu";
  const m = trova(id, membri);
  return m ? nomeCompleto(m) : "Utente rimosso";
}

/** L'etichetta da mettere dopo il nome: vuota per gli studenti. */
const etichettaPersonale = (m: Pick<Membro, "personale"> | undefined) =>
  m?.personale ? ' <span class="personale">personale</span>' : "";

/** Nome ed etichetta, per la pagina. */
export const nomeHTML = (id: string | null, membri: Membro[], me: string) =>
  esc(nomeSolo(id, membri, me)) + etichettaPersonale(trova(id, membri));

/** Chi è di un'altra Scuola non è un Membro: il nome arriva già abbreviato. */
export const nomeAltraScuolaHTML = (nome: string, personale: boolean) => esc(nome) + etichettaPersonale({ personale });

/** Nome ed etichetta dove l'HTML non si può usare (title). */
export const nomeTesto = (id: string | null, membri: Membro[], me: string) =>
  nomeSolo(id, membri, me) + (trova(id, membri)?.personale ? " (personale)" : "");

/** Nell'elenco dei Membri si legge anche il proprio nome: "Anna Verdi (tu)". */
export const nomeElencoMembri = (m: Membro, me: string) =>
  esc(m.id === me ? `${nomeCompleto(m)} (tu)` : nomeCompleto(m)) + etichettaPersonale(m);

function colore(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0;
  return COLORI[Math.abs(h) % COLORI.length];
}
const sigla = (m: Membro) => (m.nome.trim()[0] + m.cognome.trim()[0]).toUpperCase();

/** Le iniziali in un cerchio; "?" per chi è stato rimosso. */
export function avatarHTML(id: string | null, membri: Membro[], me: string) {
  const rimosso = utenteRimosso(id, membri);
  return `<span class="av ${rimosso ? "gone" : ""}" style="background:${colore(id ?? "x")}" title="${esc(nomeTesto(id, membri, me))}">${rimosso ? "?" : esc(sigla(trova(id, membri)!))}</span>`;
}

const daFuori = (a: DiChi, esterni: PersonaDaFuori[]) => esterni.find((p) => p.id === a.persona_id);

/** Il nome di chi ha un'Adesione; chi viene da fuori ha sempre accanto la sua Scuola. */
export function nomeAdesioneHTML(a: DiChi, membri: Membro[], esterni: PersonaDaFuori[], me: string): string {
  if (a.persona_id === null) return nomeHTML(a.utente_id, membri, me);
  const p = daFuori(a, esterni);
  if (!p) return "Persona di un'altra Scuola";
  return p.nome === null ? esc(utenteDi(p.scuola)) : `${nomeAltraScuolaHTML(p.nome, p.personale)} · ${esc(p.scuola)}`;
}

/** Chi veniva da un'altra Scuola, 30 giorni dopo la chiusura dell'Annuncio. */
export const utenteDi = (scuola: string) => `Utente di ${scuola}`;

export function avatarAdesioneHTML(a: DiChi, membri: Membro[], esterni: PersonaDaFuori[], me: string): string {
  if (a.persona_id === null) return avatarHTML(a.utente_id, membri, me);
  const p = daFuori(a, esterni);
  const titolo = !p ? "Persona di un'altra Scuola"
    : p.nome === null ? utenteDi(p.scuola) : `${p.nome}${p.personale ? " (personale)" : ""} · ${p.scuola}`;
  return `<span class="av" style="background:${colore(String(a.persona_id))}" title="${esc(titolo)}">${esc([...(p?.nome ?? "?").trim()][0].toUpperCase())}</span>`;
}

/** Tutti i nomi di chi ha un'Adesione, uno per riga. `puoTogliere`: chi viene da fuori ha accanto "Togli". */
export const elencoHTML = (
  adesioni: (DiChi & { id: number })[], membri: Membro[], esterni: PersonaDaFuori[], me: string, puoTogliere: boolean,
) => adesioni.map((a) => `<div class="li">${avatarAdesioneHTML(a, membri, esterni, me)}<span class="grow">${nomeAdesioneHTML(a, membri, esterni, me)}</span>${
  puoTogliere && a.persona_id !== null ? `<button type="button" class="mini danger" data-togli="${a.id}">Togli</button>` : ""}</div>`).join("");

export const quantiPersonale = (adesioni: DiChi[], membri: Membro[], esterni: PersonaDaFuori[]) =>
  adesioni.filter((a) => (trova(a.utente_id, membri) ?? daFuori(a, esterni))?.personale).length;
