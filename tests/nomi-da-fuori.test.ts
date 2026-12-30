// Quando il nome di chi viene da fuori lascia la Scuola che ospita (ADR 0004, "Dati personali"): chi toglie
// l'Adesione o elimina l'account diventa "Utente rimosso"; chi perde l'Adesione per altri motivi "Utente di"
// seguito dalla Scuola. Anche sui Messaggi che ha scritto.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Rete, type Scuola, creaRete } from "./rete";

let rete: Rete, volta: Scuola, galvani: Scuola;
let anna: string, bruno: string, gino: string;
// Anna è Referente del Volta, che ospita gli Annunci di Bruno; Gino è uno studente del Galvani.

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  rete = await creaRete("Volta", "Galvani");
  [volta, galvani] = rete.scuole;
  [anna, bruno, gino] = await Promise.all([
    volta.referente("Anna", "Verdi"), volta.utente("Bruno", "De Luca"), galvani.utente("Gino", "Bianchi"),
    galvani.referente("Gaia", "Neri"),
  ]);
});

const sql = (scuola: Scuola, chi: string, testo: string, ...args: unknown[]) => scuola.db.as(chi, (q) => q(testo, args));
async function condiviso(tipo = "proposta", proposta: string | null = null): Promise<string> {
  const [{ id }] = await sql(volta, bruno,
    "insert into annunci (tipo, titolo, autore_id, proposta_id) values ($1, 'Robotica', $2, $3) returning id", tipo, bruno, proposta);
  await sql(volta, bruno, "select chiedi_condivisione($1)", id);
  await sql(volta, anna, "select approva_condivisione(id) from condivisioni where annuncio_id = $1", id);
  await galvani.lavoro("federazione-copie");
  return id;
}
const aderisce = async (annuncio: string) =>
  expect((await galvani.chiede(gino, "aderisci_altrove", { scuola: volta.id, annuncio })).esito).toBe("ok");
const scrive = async (annuncio: string, testo: string) => expect((await galvani.chiede(gino, "scrivi_altrove",
  { scuola: volta.id, annuncio, gruppo: false, invio: crypto.randomUUID(), testo })).esito).toBe("ok");
/** Gino toglie le sue Adesioni, e il Galvani lo dice al Volta. */
async function toglie() {
  await sql(galvani, gino, "select togli_adesione_altrove(id) from adesioni_altrove");
  await galvani.lavoro("federazione-adesioni");
}
/** Come un Referente del Volta legge chi ha scritto i Messaggi venuti da fuori. */
const autori = async () => (await sql(volta, anna, `select m.persona_id, f.nome, f.scuola from messaggi m
    left join aderenti_da_fuori() f on f.id = m.persona_id where m.autore_id is null order by m.id`))
  .map((r) => (r.persona_id === null ? "Utente rimosso" : r.nome ?? `Utente di ${r.scuola}`));
/** Come lo vede nell'elenco di chi ha aderito. */
const aderenti = async (annuncio: string) => (await sql(volta, anna, `select ad.persona_id, f.nome, f.scuola from adesioni ad
    left join aderenti_da_fuori() f on f.id = ad.persona_id where ad.annuncio_id = $1 and ad.utente_id is null order by ad.id`, annuncio))
  .map((r) => (r.persona_id === null ? "Utente rimosso" : r.nome ?? `Utente di ${r.scuola}`));
/** Ciò che il Volta conserva di chi viene da fuori. */
const conservato = async () => (await volta.db.admin("select nome, cognome, identificativo from persone_altre_scuole"))
  .flatMap((p) => [p.nome, p.cognome, p.identificativo]).filter((x) => x !== null);
const scadenze = () => volta.lavoro("federazione-scadenze-adesioni");

describe("Su un Annuncio Aperto", () => {
  it("chi toglie l'Adesione diventa \"Utente rimosso\" anche sui Messaggi, e il nome se ne va", async () => {
    const p = await condiviso();
    await aderisce(p);
    await scrive(p, "Ciao");
    await toglie();
    expect(await aderenti(p)).toEqual([]);
    expect(await autori()).toEqual(["Utente rimosso"]);
    expect(await conservato()).toEqual([]);
  });

  it("quando si interrompe la condivisione chi ha scritto diventa \"Utente di\" seguito dalla Scuola", async () => {
    const p = await condiviso();
    await aderisce(p);
    await scrive(p, "Ciao");
    await sql(volta, bruno, "select interrompi_condivisione($1)", p);
    expect(await autori()).toEqual(["Utente di Galvani"]);
    expect(await conservato()).toEqual([]);
  });
});

describe("Su un Annuncio chiuso", () => {
  it("chi toglie l'Adesione resta nella storia come \"Utente rimosso\", anche sui Messaggi", async () => {
    const p = await condiviso();
    await aderisce(p);
    await scrive(p, "Ciao");
    await sql(volta, bruno, "select concludi_proposta($1, 'Fatto')", p);
    await toglie();
    expect(await aderenti(p)).toEqual(["Utente rimosso"]);
    expect(await autori()).toEqual(["Utente rimosso"]);
    expect(await conservato()).toEqual([]);
  });

  it("chi la Scuola dimentica dopo 30 giorni senza notizie diventa \"Utente di\", 30 giorni dopo la chiusura", async () => {
    const p = await condiviso();
    await aderisce(p);
    rete.spegni(volta);
    rete.avanza({ giorni: 20 });
    await sql(volta, bruno, "select concludi_proposta($1, 'Fatto')", p);
    rete.avanza({ giorni: 11 });
    await rete.leggiElenco(galvani);
    await galvani.lavoro("federazione-stato-adesioni");
    await galvani.lavoro("federazione-scadenze-adesioni");
    rete.accendi(volta);
    rete.avanza({ minuti: 10 });
    await rete.leggiElenco();
    await galvani.lavoro("federazione-adesioni");
    expect(await aderenti(p)).toEqual(["Gino Bianchi"]);
    rete.avanza({ giorni: 20 });
    await scadenze();
    expect(await aderenti(p)).toEqual(["Utente di Galvani"]);
  });
});

describe("Una Scuola che esce dall'elenco", () => {
  it("lascia la storia degli Annunci chiusi come \"Utente di\", e sparisce da quelli Aperti", async () => {
    const [chiuso, aperto] = await Promise.all([condiviso(), condiviso()]);
    await aderisce(chiuso);
    await aderisce(aperto);
    await scrive(chiuso, "Ciao");
    await sql(volta, bruno, "select concludi_proposta($1, 'Fatto')", chiuso);
    await rete.cambiaElenco(galvani, null);
    await rete.leggiElenco(volta);
    expect(await aderenti(chiuso)).toEqual(["Utente di Galvani"]);
    expect(await autori()).toEqual(["Utente di Galvani"]);
    expect(await aderenti(aperto)).toEqual([]);
    expect(await conservato()).toEqual([]);
  });
});
