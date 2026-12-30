// Aderire a un Annuncio di un'altra Scuola (ADR 0004): cosa fa la Scuola di chi aderisce, e cosa fa
// quella che ospita l'Annuncio.
import { campi, eNomeAbbreviato } from "./controlli.ts";
import { ErroreUtente } from "./errore-utente.ts";
import { mandaInSospeso, perOgniScuola } from "./ogni-scuola.ts";
import { type ServerScuola, ErroreScuola, type Problema, chiamaScuola, eUuid } from "./richieste.ts";
import { ErroreServer, type Server } from "./server.ts";

// ─────────────────────────────────────────── La Scuola di chi aderisce

/**
 * Com'è andata, per chi ha provato ad aderire. "senza_referenti" è l'altra Scuola, "sola_lettura" la propria:
 * nessuna delle due ha Referenti.
 */
export type EsitoAdesione = "ok" | "chiuso" | "senza_referenti" | "sola_lettura" | "in_rimozione" | Problema;

/**
 * Aderisce per un proprio Membro. Se la risposta si perde, l'Adesione resta 'incerta': si può riprovare, e
 * altrimenti la toglie faiTogliere. Così lo studente non ne ha mai una che non sa di avere.
 */
export async function aderisciAltrove(utente: string, dati: unknown, server: ServerScuola): Promise<{ esito: EsitoAdesione }> {
  const { scuola, annuncio } = leggiDove(dati);
  const pronta = (await server.db.rpc("prepara_adesione_altrove", {
    p_utente: utente, p_scuola: scuola, p_annuncio: annuncio, p_adesso: server.adesso().toISOString(),
  })) as { esito: EsitoAdesione } | { id: number; contenuto: unknown } | null;
  if (!pronta) throw new ErroreUtente("non_permesso");
  if ("esito" in pronta) return pronta;

  let esito: EsitoAdesione;
  try {
    const risposta = (await chiamaScuola(server, scuola, "aderisci", pronta.contenuto)) as { esito?: unknown } | null;
    const ricevuto = risposta?.esito;
    esito = ricevuto === "ok" || ricevuto === "chiuso" || ricevuto === "senza_referenti" ? ricevuto : "non_raggiungibile";
  } catch (e) {
    if (!(e instanceof ErroreScuola)) throw e;
    esito = e.problema;
  }
  if (esito === "ok") {
    const confermata = await server.db.rpc("conferma_adesione_altrove", { p_adesione: pronta.id });
    return { esito: confermata ? "ok" : "in_rimozione" };
  }
  // In tutti gli altri casi l'altra Scuola non ha registrato niente; qui invece non si sa.
  if (esito !== "non_raggiungibile") await server.db.rpc("annulla_adesione_altrove", { p_adesione: pronta.id });
  return { esito };
}

/** Chi ha aderito, come lo dice la Scuola che ospita. */
export interface Aderente {
  /** Nome e iniziale del cognome; null = "Utente di" seguito dalla Scuola, o "Utente rimosso" se manca anche quella. */
  nome: string | null;
  scuola: string | null;
  personale: boolean;
  tu: boolean;
}
export type EsitoAderenti = { esito: "ok"; persone: Aderente[] } | { esito: "non_aderito" | "non_raggiungibile" };

/** I nomi passano e non si conservano. "non_aderito" anche se l'Adesione l'ha tolta l'altra Scuola. */
export async function chiHaAderitoAltrove(utente: string, dati: unknown, server: ServerScuola): Promise<EsitoAderenti> {
  const { scuola, annuncio } = leggiDove(dati);
  const mia = (await server.db.rpc("persona_altrove", {
    p_utente: utente, p_scuola: scuola, p_annuncio: annuncio,
  })) as { persona: string | null } | null;
  if (!mia) throw new ErroreUtente("non_permesso");
  if (!mia.persona) return { esito: "non_aderito" };
  try {
    const persone = await chiamaScuola(server, scuola, "chi_ha_aderito", { annuncio, persona: mia.persona });
    if (persone === null) return { esito: "non_aderito" };
    if (Array.isArray(persone) && persone.every(eAderente))
      return { esito: "ok", persone: persone.map(({ nome, scuola, personale, tu }) => ({ nome, scuola, personale, tu })) };
  } catch (e) {
    if (!(e instanceof ErroreScuola)) throw e;
  }
  return { esito: "non_raggiungibile" };
}

/** Chiede alle altre Scuole di togliere ciò che è in sospeso. */
export const faiTogliere = (server: ServerScuola): Promise<void> => mandaInSospeso(
  server, "Adesioni da togliere", { scuole: "scuole_con_rimozioni", prendi: "prendi_rimozione" }, "togli_adesione",
  ({ id }, _, partita) => server.db.rpc("rimozione_confermata", { p_rimozione: id, p_partita: partita }));

interface DaConfrontare {
  scuola: string;
  adesioni: { id: number; annuncio: string; persona: string }[];
}

/** Ogni ora: chiede alle altre Scuole se hanno tolto o chiuso le Adesioni dei propri Membri. */
export async function aggiornaStatoAdesioni(server: ServerScuola): Promise<void> {
  const daConfrontare = (await server.db.rpc("adesioni_da_confrontare", { p_utente: null })) as DaConfrontare[];
  const per = new Map(daConfrontare.map((d) => [d.scuola, d]));
  await perOgniScuola("Stato delle Adesioni", [...per.keys()], (scuola) => confronta(server, per.get(scuola)!));
}

/** Delle proprie Adesioni, ciò che si sa solo chiedendo: il resto l'app lo legge dal database. */
export interface MieAdesioni {
  /** Le Scuole che non rispondono. */
  spente: string[];
  /** Per id dell'Adesione. Passano e non si conservano; mancano quelli che non si possono più vedere. */
  titoli: Record<string, string>;
}

/** Intanto aggiorna lo stato delle Adesioni, così chi apre l'elenco non aspetta il giro di ogni ora. */
export async function mieAdesioniAltrove(utente: string, _: unknown, server: ServerScuola): Promise<MieAdesioni> {
  const daConfrontare = (await server.db.rpc("adesioni_da_confrontare", { p_utente: utente })) as DaConfrontare[] | null;
  if (!daConfrontare) throw new ErroreUtente("non_permesso");
  const mie: MieAdesioni = { spente: [], titoli: {} };
  await Promise.all(daConfrontare.map(async (d) => {
    try {
      for (const { id, titolo } of await confronta(server, d)) if (titolo) mie.titoli[id] = titolo;
    } catch (e) {
      if (!(e instanceof ErroreScuola)) throw e;
      mie.spente.push(d.scuola);
    }
  }));
  return mie;
}

/** Quante Adesioni stanno in una richiesta. */
const BLOCCO = 200;

async function confronta(server: ServerScuola, { scuola, adesioni }: DaConfrontare) {
  const tutte: { id: number; stato: string; titolo: string | null }[] = [];
  for (let i = 0; i < adesioni.length; i += BLOCCO) {
    const blocco = adesioni.slice(i, i + BLOCCO);
    const risposta = await chiamaScuola(server, scuola, "stato_adesioni", blocco.map(({ annuncio, persona }) => ({ annuncio, persona })));
    // Una risposta che non si capisce vale come nessuna risposta.
    if (!Array.isArray(risposta) || risposta.length !== blocco.length || !risposta.every(eStatoAdesione))
      throw new ErroreScuola("non_raggiungibile");
    tutte.push(...risposta.map(({ stato, titolo }, n) => ({ id: blocco[n].id, stato, titolo })));
  }
  await server.db.rpc("salva_stato_adesioni", {
    p_stati: tutte.map(({ id, stato }) => ({ id, stato })), p_adesso: server.adesso().toISOString(),
  });
  return tutte;
}

function eStatoAdesione(x: unknown): x is { stato: string; titolo: string | null } {
  const { stato, titolo } = campi(x);
  return (stato === "attiva" || stato === "chiusa" || stato === "tolta") && (titolo === null || typeof titolo === "string");
}

function leggiDove(dati: unknown): { scuola: string; annuncio: string } {
  const { scuola, annuncio } = campi(dati);
  if (!eUuid(scuola) || !eUuid(annuncio)) throw new ErroreUtente("non_valida");
  return { scuola, annuncio };
}

function eAderente(x: unknown): x is Aderente {
  const { nome, scuola, personale, tu } = campi(x);
  return (nome === null || eNomeAbbreviato(nome)) && (eUuid(scuola) || (scuola === null && nome === null))
    && typeof personale === "boolean" && typeof tu === "boolean";
}

// ─────────────────────────────────────────── La Scuola che ospita
// `mittente` è la Scuola che ha firmato: l'identificativo di una persona vale solo insieme a lei.

type ServerOspite = Pick<Server, "db" | "adesso">;

export async function riceviAdesione(mittente: string, contenuto: unknown, { db, adesso }: ServerOspite): Promise<{ esito: unknown }> {
  const { nome, cognome, personale } = campi(contenuto);
  const chi = leggiPersona(mittente, contenuto);
  if (!eNome(nome) || !eNome(cognome) || typeof personale !== "boolean") throw new ErroreServer("Adesione non valida");
  return { esito: await db.rpc("registra_adesione_da_fuori", {
    ...chi, p_nome: nome, p_cognome: cognome, p_personale: personale, p_adesso: adesso().toISOString(),
  }) };
}

/**
 * Annuncio null = da tutti: la persona non è più un Membro di quella Scuola. `senza_notizie`: non la toglie
 * chi aveva aderito, ma la sua Scuola che non ne ha notizie da 30 giorni.
 */
export async function togliAdesione(mittente: string, contenuto: unknown, { db }: ServerOspite): Promise<void> {
  const { annuncio, persona, senza_notizie = false } = campi(contenuto);
  if ((annuncio !== null && !eUuid(annuncio)) || !eUuid(persona) || typeof senza_notizie !== "boolean")
    throw new ErroreServer("Adesione non valida");
  await db.rpc("togli_adesione_altrui", {
    p_scuola: mittente, p_annuncio: annuncio, p_persona: persona, p_senza_notizie: senza_notizie,
  });
}

export async function statoAdesioni(mittente: string, contenuto: unknown, { db }: ServerOspite): Promise<unknown> {
  if (!Array.isArray(contenuto)) throw new ErroreServer("Adesioni non valide");
  const adesioni = contenuto.map((x) => {
    const { p_annuncio: annuncio, p_persona: persona } = leggiPersona(mittente, x);
    return { annuncio, persona };
  });
  return db.rpc("stato_adesioni_altrui", { p_scuola: mittente, p_adesioni: adesioni });
}

export const chiHaAderito = (mittente: string, contenuto: unknown, { db }: ServerOspite): Promise<unknown> =>
  db.rpc("aderenti_per", leggiPersona(mittente, contenuto));

function leggiPersona(mittente: string, contenuto: unknown) {
  const { annuncio, persona } = campi(contenuto);
  if (!eUuid(annuncio) || !eUuid(persona)) throw new ErroreServer("Adesione non valida");
  return { p_scuola: mittente, p_annuncio: annuncio, p_persona: persona };
}

/** Le regole di profili. Le parentesi sono vietate perché imiterebbero l'etichetta "(personale)". */
function eNome(x: unknown): x is string {
  if (typeof x !== "string" || /[()（）\0]/.test(x)) return false;
  const lunghezza = [...x.replace(/^ +| +$/g, "")].length;
  return lunghezza >= 1 && lunghezza <= 60;
}
