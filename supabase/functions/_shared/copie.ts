// Le Copie degli Annunci Condivisi delle altre Scuole: come si scaricano e cosa se ne accetta (ADR 0004).
import { eNomeAbbreviato, eTesto } from "./controlli.ts";
import { perOgniScuola } from "./ogni-scuola.ts";
import { type ServerScuola, chiamaScuola, eUuid } from "./richieste.ts";
import { ErroreServer } from "./server.ts";

/** Ciò che una Scuola offre di un Annuncio Condiviso: lo scrive la RPC annunci_condivisi. */
interface AnnuncioCondiviso {
  id: string;
  tipo: "proposta" | "esperto" | "materiale";
  titolo: string;
  testo: string;
  luogo: string | null;
  quando: string | null;
  /** Nome e iniziale del cognome. */
  autore: string;
  personale: boolean;
  adesioni: number;
  /** Solo sulle Richieste: la Proposta a cui sono collegate. */
  proposta: string | null;
}

/** Ogni ora: scarica gli elenchi di tutte le altre Scuole. */
export async function aggiornaCopie(server: ServerScuola): Promise<void> {
  const scuole = (await server.db.rpc("scuole_collegate", { p_adesso: server.adesso().toISOString() })) as string[];
  await perOgniScuola("Copie", scuole, (scuola) => aggiornaCopieDi(server, scuola));
}

/** Scarica solo gli elenchi delle Scuole che hanno mandato un segnale. */
export async function aggiornaCopieSegnalate(server: ServerScuola): Promise<void> {
  const scuole = (await server.db.rpc("prendi_segnali_ricevuti", { p_adesso: server.adesso().toISOString() })) as string[];
  await perOgniScuola("Copie", scuole, (scuola) => aggiornaCopieDi(server, scuola));
}

/**
 * Se i Condivisi di questa Scuola sono cambiati, lo dice a tutte le altre. Il segnale non ha contenuto e
 * non si ripete: se si perde, rimedia l'aggiornamento di ogni ora.
 */
export async function mandaSegnale(server: ServerScuola): Promise<void> {
  if (!(await server.db.rpc("prendi_cambiamenti", { p_adesso: server.adesso().toISOString() }))) return;
  const scuole = (await server.db.rpc("scuole_collegate", { p_adesso: server.adesso().toISOString() })) as string[];
  await perOgniScuola("Segnale", scuole, (scuola) => chiamaScuola(server, scuola, "segnale"));
}

/** Se qualcosa non va lancia un errore, e le Copie di quella Scuola restano com'erano. */
async function aggiornaCopieDi(server: ServerScuola, scuola: string): Promise<void> {
  const chiestoIl = server.adesso().toISOString();
  const annunci = leggiCondivisi(await chiamaScuola(server, scuola, "annunci_condivisi"));
  await server.db.rpc("sostituisci_copie", { p_scuola: scuola, p_annunci: annunci, p_chiesto_il: chiestoIl });
}

/**
 * Controlla un elenco scritto da un'altra Scuola. Basta un Annuncio non valido per rifiutarlo tutto:
 * altrimenti un errore farebbe sparire una Copia. I campi che non conosciamo si ignorano.
 */
function leggiCondivisi(elenco: unknown): AnnuncioCondiviso[] {
  const annunci = Array.isArray(elenco) ? elenco.map(leggiCondiviso) : [null];
  if (annunci.includes(null) || new Set(annunci.map((a) => a!.id)).size < annunci.length)
    throw new ErroreServer("Elenco dei Condivisi non valido");
  return annunci as AnnuncioCondiviso[];
}

function leggiCondiviso(x: unknown): AnnuncioCondiviso | null {
  if (typeof x !== "object" || x === null) return null;
  const { id, tipo, titolo, testo, luogo, quando, autore, personale, adesioni, proposta } = x as Record<string, unknown>;
  if (!eUuid(id) || (tipo !== "proposta" && tipo !== "esperto" && tipo !== "materiale")) return null;
  if (!eTesto(titolo, 1, 80) || !eTesto(testo, 0, 600)) return null;
  if (luogo !== null && !(eTesto(luogo, 1, 80) && tipo === "proposta")) return null;
  if (quando !== null && !(eTesto(quando, 1, 80) && tipo === "proposta")) return null;
  if (!eNomeAbbreviato(autore) || typeof personale !== "boolean") return null;
  if (!Number.isInteger(adesioni) || (adesioni as number) < 0 || (adesioni as number) > 1_000_000) return null;
  if (proposta !== null && !(eUuid(proposta) && tipo !== "proposta")) return null;
  return { id, tipo, titolo, testo, luogo, quando, autore, personale, adesioni: adesioni as number, proposta };
}
