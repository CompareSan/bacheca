// Ciò che i fogli della bacheca hanno in comune: i dati letti dal database e gli strumenti della pagina.
// Li scrive solo main.ts (aggiornaDati); i fogli li leggono.
import type { User } from "@supabase/supabase-js";
import { type AdesioneAltrove, type Copia, nellaFederazione } from "./altre-scuole";
import type { Stato, Tipo } from "./annuncio";
import type { Condivisione } from "./condivisione";
import type { ScuolaFederazione, StatoScambi } from "./federazione";
import type { DiChi, Membro, PersonaDaFuori } from "./membro";
import type { Segnalazione } from "./segnalazioni";

export interface Annuncio {
  id: string;
  tipo: Tipo;
  titolo: string;
  testo: string;
  autore_id: string | null;
  proposta_id: string | null;
  stato: Stato;
  racconto: string | null;
  /** Solo sulle Proposte (vincolo nel DB); null = "Da definire". */
  luogo: string | null;
  quando: string | null;
  nascosto: boolean;
  created_at: string;
  chiuso_il: string | null;
  adesioni: (DiChi & { id: number })[];
  condivisioni: Condivisione[];
}

export const KINDS = {
  proposta: { label: "Proposte", sub: "Idee, club e progetti a cui partecipare", tag: "Proposta", join: "Partecipo!", joined: "Ci sei ✓", who: "partecipanti", ph: "Es. Club del libro", empty: "Nessuna proposta ancora.", invito: " Lancia tu la prima idea!", done: "" },
  esperto: { label: "Aiuto degli esperti", sub: "Chi può darci una mano?", tag: "Cerco esperto", join: "Posso aiutare", joined: "Aiuti tu ✓", who: "si offrono", ph: "Es. Cerchiamo un agronomo", empty: "Nessuna richiesta di esperti, per ora.", invito: "", done: "Trovato!" },
  materiale: { label: "Richiesta di materiali", sub: "Cosa serve per far partire i progetti", tag: "Materiale", join: "Ce l'ho io", joined: "Lo porti tu ✓", who: "lo offrono", ph: "Es. Attrezzi per l'orto", empty: "Nessun materiale richiesto, per ora.", invito: "", done: "Arrivato!" },
} as const;

/** Il testo di una lista vuota. In sola lettura non invita a pubblicare: non si può. */
export const vuoto = (k: { empty: string; invito: string }, solaLettura: boolean) => k.empty + (solaLettura ? "" : k.invito);

/** Chi sta guardando, con i nomi che gli servono. */
export interface ChiLegge {
  membri: Membro[];
  esterni: PersonaDaFuori[];
  me: string;
  referente: boolean;
}

/** La Proposta a cui è collegata una Richiesta. */
export const propostaDi = (r: Annuncio, tutti: Annuncio[]) =>
  r.proposta_id ? tutti.find((x) => x.id === r.proposta_id) : undefined;

// ───────────────────────────── Dati

export let user: User | null = null;
export let membri: Membro[] = [];
export let annunci: Annuncio[] = [];
/** Le Scuole della Federazione, compresa questa. Quelle Sospese le vedono solo i Referenti. */
export let scuoleFederazione: ScuolaFederazione[] = [];
export let copie: Copia[] = [];
/** Le proprie Adesioni agli Annunci delle altre Scuole. */
export let adesioniAltrove: AdesioneAltrove[] = [];
/** Quelle degli altri Membri: le leggono solo i Referenti. */
export let adesioniMembri: AdesioneAltrove[] = [];
/** Le legge solo chi è Referente. */
export let segnalazioni: Segnalazione[] = [];
/** Chi ha aderito agli Annunci di questa Scuola da un'altra. */
export let esterni: PersonaDaFuori[] = [];
export let statoScambi: StatoScambi = "fuori";

export const impostaUtente = (u: User | null) => { user = u; };

export function aggiornaDati(d: {
  membri?: Membro[]; annunci?: Annuncio[]; scuoleFederazione?: ScuolaFederazione[]; copie?: Copia[];
  adesioni?: AdesioneAltrove[]; segnalazioni?: Segnalazione[]; esterni?: PersonaDaFuori[]; statoScambi?: StatoScambi;
}) {
  if (d.membri) membri = d.membri;
  if (d.annunci) annunci = d.annunci;
  if (d.scuoleFederazione) scuoleFederazione = d.scuoleFederazione;
  if (d.copie) copie = d.copie;
  if (d.adesioni) {
    adesioniAltrove = d.adesioni.filter((a) => a.utente_id === me());
    adesioniMembri = d.adesioni.filter((a) => a.utente_id !== me());
  }
  if (d.segnalazioni) segnalazioni = d.segnalazioni;
  if (d.esterni) esterni = d.esterni;
  if (d.statoScambi) statoScambi = d.statoScambi;
}

/** Rilegge tutto e ridisegna; true se la Bacheca ora è aggiornata. La imposta main.ts. */
export let ricarica: () => Promise<boolean> = async () => false;
export const impostaRicarica = (f: () => Promise<boolean>) => { ricarica = f; };

// ───────────────────────────── Strumenti

export const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
export const me = () => user?.id ?? "";
export const inFederazione = () => nellaFederazione(scuoleFederazione);
export const sonoReferente = () => membri.some((m) => m.id === me() && m.referente);
/** Per chi si disegna: da qui passano le funzioni pure che restituiscono HTML. */
export const chiLegge = (): ChiLegge => ({ membri, esterni, me: me(), referente: sonoReferente() });

export function toast(msg: string) {
  const t = $("#toast") as HTMLElement & { _h?: number };
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._h);
  t._h = window.setTimeout(() => t.classList.remove("show"), 2400);
}

export function messaggioErrore(e: { message?: string } | null | undefined) {
  const m = e?.message ?? "";
  if (/row-level security|permission denied/i.test(m)) return "Non hai i permessi per farlo.";
  if (/violates|constraint|invalid input/i.test(m) || !m) return "Qualcosa è andato storto, riprova.";
  return m; // i messaggi delle RPC sono già scritti per le persone
}
export async function esegui(op: PromiseLike<{ error: { message?: string } | null }>, ok?: string) {
  const { error } = await op;
  if (error) { toast(messaggioErrore(error)); return false; }
  if (ok) toast(ok);
  return true;
}

/** Pulsante distruttivo: il primo tocco chiede conferma, il secondo esegue. Il pulsante non cambia
 * larghezza: con un testo più lungo la riga andrebbe a capo, e il secondo tocco cadrebbe su un altro
 * pulsante (è successo: "Rimuovi" è diventato "Segna Personale"). */
export function confermato(b: HTMLElement, avvisa: (testo: string) => void = toast) {
  if (b.dataset.sure) return true;
  const label = b.textContent ?? "";
  const { width, whiteSpace } = b.style;
  b.style.width = `${b.offsetWidth}px`;
  b.style.whiteSpace = "nowrap";
  b.dataset.sure = "1";
  b.textContent = "Sicuro?";
  b.setAttribute("aria-label", `Sicuro? Tocca ancora "${label.trim()}" per confermare`);
  avvisa(`Tocca ancora "${label.trim()}" per confermare`);
  setTimeout(() => {
    if (!b.isConnected) return;
    delete b.dataset.sure;
    b.textContent = label;
    b.removeAttribute("aria-label");
    Object.assign(b.style, { width, whiteSpace });
  }, 3000);
  return false;
}
