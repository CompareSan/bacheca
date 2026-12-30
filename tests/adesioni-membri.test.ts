// I Referenti e le Adesioni dei propri Membri in altre Scuole.
// Che a una Copia Nascosta non si possa aderire lo prova già adesioni-altrove.test.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Rete, type Scuola, creaRete } from "./rete";

let rete: Rete, volta: Scuola, galvani: Scuola;
let anna: string, bruno: string, gaia: string, giulio: string, gino: string, sara: string, marco: string;
// Bruno pubblica al Volta, dove Anna è Referente. Al Galvani Gaia e Giulio sono Referenti, Gino e Sara
// studenti, Marco è Personale.

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  rete = await creaRete("Volta", "Galvani");
  [volta, galvani] = rete.scuole;
  [anna, bruno, gaia, giulio, gino, sara, marco] = await Promise.all([
    volta.referente("Anna", "Verdi"), volta.utente("Bruno", "De Luca"),
    galvani.referente("Gaia", "Neri"), galvani.referente("Giulio", "Neri"),
    galvani.utente("Gino", "Bianchi"), galvani.utente("Sara", "Gialli"), galvani.utente("Marco", "Blu"),
  ]);
  await sql(galvani, gaia, "select imposta_personale($1, true)", marco);
});

const sql = (scuola: Scuola, chi: string, testo: string, ...args: unknown[]) => scuola.db.as(chi, (q) => q(testo, args));
async function condiviso(titolo = "Robotica"): Promise<string> {
  const [{ id }] = await sql(volta, bruno,
    "insert into annunci (tipo, titolo, autore_id) values ('proposta', $1, $2) returning id", titolo, bruno);
  await sql(volta, bruno, "select chiedi_condivisione($1)", id);
  await sql(volta, anna, "select approva_condivisione(id) from condivisioni where annuncio_id = $1", id);
  await galvani.lavoro("federazione-copie");
  return id;
}
const aderisce = async (chi: string, annuncio: string): Promise<string> =>
  (await galvani.chiede(chi, "aderisci_altrove", { scuola: volta.id, annuncio })).esito;
/** Le Adesioni altrove che un Utente del Galvani legge, come le legge l'app. */
const legge = (chi: string) => sql(galvani, chi,
  "select id, utente_id, annuncio_id, stato, vista, tolta_da_referente from adesioni_altrove order by id");
const idDi = async (chi: string, annuncio: string): Promise<number> =>
  (await legge(gaia)).find((a) => a.utente_id === chi && a.annuncio_id === annuncio)!.id;
/** Chi ha aderito da fuori a un Annuncio, per Anna. */
const aderenti = async (annuncio: string): Promise<string[]> =>
  (await sql(volta, anna, `select p.nome from adesioni ad join aderenti_da_fuori() p on p.id = ad.persona_id
    where ad.annuncio_id = $1 order by ad.id`, annuncio)).map((r) => r.nome);

describe("Da vedere: le Adesioni dei Membri altrove", () => {
  it("i Referenti vedono quelle dei Membri, finché uno di loro non le segna come viste", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    await aderisce(sara, p);
    expect((await legge(gaia)).map((a) => [a.utente_id, a.vista])).toEqual([[gino, false], [sara, false]]);
    await sql(galvani, gaia, "select segna_adesione_vista($1)", await idDi(gino, p));
    // Il segno vale per tutti i Referenti.
    expect((await legge(giulio)).map((a) => [a.utente_id, a.vista])).toEqual([[gino, true], [sara, false]]);
  });

  it("uno studente, o il Personale, vede solo le proprie e non può segnarle", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    await aderisce(marco, p);
    expect((await legge(sara))).toEqual([]);
    expect((await legge(gino)).map((a) => a.utente_id)).toEqual([gino]);
    expect((await legge(marco)).map((a) => a.utente_id)).toEqual([marco]);
    const id = await idDi(gino, p);
    for (const chi of [gino, marco])
      await expect(sql(galvani, chi, "select segna_adesione_vista($1)", id)).rejects.toThrow("Solo un Referente");
    await expect(sql(galvani, gaia, "update adesioni_altrove set vista = true")).rejects.toThrow(/permission denied/);
  });
});

describe("Un Referente toglie l'Adesione di un Membro", () => {
  it("sparisce dall'altra Scuola, e il Membro sa che è stato un Referente della sua", async () => {
    const p = await condiviso(), altra = await condiviso("Orto");
    await aderisce(gino, p);
    await aderisce(gino, altra);
    await sql(galvani, giulio, "select togli_adesione_membro($1)", await idDi(gino, p));
    await galvani.svuotaCoda();
    expect(await aderenti(p)).toEqual([]);
    expect(await aderenti(altra)).toEqual(["Gino Bianchi"]);
    expect((await legge(gino)).map((a) => [a.annuncio_id, a.stato, a.tolta_da_referente]))
      .toEqual([[p, "tolta", true], [altra, "confermata", false]]);
    // Chiuso l'avviso non resta niente, e può aderire di nuovo.
    await sql(galvani, gino, "select togli_adesione_altrove($1)", (await legge(gino))[0].id);
    expect(await aderisce(gino, p)).toBe("ok");
    expect(await aderenti(p)).toEqual(["Gino Bianchi"]);
  });

  it("tolta dall'altra Scuola, il Membro sa che non è stato un Referente della sua", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    await sql(volta, anna, "select togli_adesione_da_fuori(id) from adesioni where persona_id is not null");
    await galvani.chiede(gino, "mie_adesioni_altrove");
    expect((await legge(gino)).map((a) => [a.stato, a.tolta_da_referente])).toEqual([["tolta", false]]);
  });

  it("con l'altra Scuola spenta si ripete finché torna", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    rete.spegni(volta);
    await sql(galvani, gaia, "select togli_adesione_membro($1)", await idDi(gino, p));
    await galvani.svuotaCoda();
    rete.accendi(volta);
    expect(await aderenti(p)).toEqual(["Gino Bianchi"]);
    rete.avanza({ minuti: 10 });
    await galvani.lavoro("federazione-adesioni");
    expect(await aderenti(p)).toEqual([]);
  });

  it("solo un Referente, e solo una volta", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    const id = await idDi(gino, p);
    for (const chi of [sara, gino, marco])
      await expect(sql(galvani, chi, "select togli_adesione_membro($1)", id)).rejects.toThrow("Solo un Referente");
    await sql(galvani, gaia, "select togli_adesione_membro($1)", id);
    await expect(sql(galvani, giulio, "select togli_adesione_membro($1)", id)).rejects.toThrow("non c'è più");
  });
});

describe("Nascondere una Copia a cui dei Membri hanno aderito", () => {
  const nascondi = (annuncio: string, togli?: boolean) => togli === undefined
    ? sql(galvani, gaia, "select nascondi_copia($1, $2, true)", volta.id, annuncio)
    : sql(galvani, gaia, "select nascondi_copia($1, $2, true, $3)", volta.id, annuncio, togli);

  it("senza scegliere di toglierle, le Adesioni restano", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    await nascondi(p);
    await nascondi(p, false);
    await galvani.svuotaCoda();
    expect(await aderenti(p)).toEqual(["Gino Bianchi"]);
    expect((await legge(gino)).map((a) => a.stato)).toEqual(["confermata"]);
  });

  it("scegliendo di toglierle, nello stesso passaggio, si tolgono solo quelle a quella Copia", async () => {
    const p = await condiviso(), altra = await condiviso("Orto");
    await aderisce(gino, p);
    await aderisce(sara, p);
    await aderisce(sara, altra);
    await nascondi(p, true);
    await galvani.svuotaCoda();
    expect(await aderenti(p)).toEqual([]);
    expect(await aderenti(altra)).toEqual(["Sara Gialli"]);
    expect((await legge(gino)).map((a) => [a.stato, a.tolta_da_referente])).toEqual([["tolta", true]]);
    expect(await sql(galvani, gino, "select titolo from copie")).toEqual([{ titolo: "Orto" }]);
  });

  it("se non riesce a Nascondere, non toglie niente", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    await expect(sql(galvani, gino, "select nascondi_copia($1, $2, true, true)", volta.id, p)).rejects.toThrow("Solo un Referente");
    expect((await legge(gino)).map((a) => a.stato)).toEqual(["confermata"]);
  });
});
