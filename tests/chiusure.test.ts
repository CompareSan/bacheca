// Le Adesioni tra Scuole si chiudono da sole quando la condivisione finisce o una Scuola è Sospesa.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Rete, type Scuola, creaRete } from "./rete";

let rete: Rete, volta: Scuola, galvani: Scuola;
let anna: string, bruno: string, carla: string, gino: string, gaia: string;
// Anna è Referente del Volta, che ospita gli Annunci di Bruno; Carla è un'altra studentessa del Volta.
// Gino è uno studente del Galvani e Gaia una sua Referente.

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  rete = await creaRete("Volta", "Galvani");
  [volta, galvani] = rete.scuole;
  [anna, bruno, carla, gino, gaia] = await Promise.all([
    volta.referente("Anna", "Verdi"), volta.utente("Bruno", "De Luca"), volta.utente("Carla", "Neri"),
    galvani.utente("Gino", "Bianchi"), galvani.referente("Gaia", "Neri"),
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
const aderisce = async (chi: string, annuncio: string) =>
  expect((await galvani.chiede(chi, "aderisci_altrove", { scuola: volta.id, annuncio })).esito).toBe("ok");
/** Chi ha aderito da fuori, per un Referente del Volta. */
const daFuori = async (annuncio: string) =>
  (await sql(volta, anna, `select p.nome from adesioni ad join aderenti_da_fuori() p on p.id = ad.persona_id
    where ad.annuncio_id = $1 order by ad.id`, annuncio)).map((r) => r.nome);
const quanti = (chi: string, annuncio: string) =>
  sql(volta, chi, "select adesioni_da_chiudere($1) as n", annuncio).then(([r]) => r.n);
/** Le Adesioni di Gino altrove, come le vede lui dopo il controllo di ogni ora. */
async function stati(): Promise<string[]> {
  await galvani.lavoro("federazione-stato-adesioni");
  return (await sql(galvani, gino, "select stato from adesioni_altrove order by id")).map((a) => a.stato);
}

describe("Interrompere la condivisione", () => {
  it("l'Autore e i Referenti leggono prima quante Adesioni da altre Scuole si chiuderanno", async () => {
    const p = await condiviso(), r = await condiviso("esperto", p);
    await aderisce(gino, p);
    await aderisce(gino, r);
    await aderisce(gaia, p);
    await sql(volta, carla, "insert into adesioni (annuncio_id, utente_id) values ($1, $2)", p, carla);
    expect(await quanti(bruno, p)).toBe(3);
    expect(await quanti(anna, r)).toBe(1);
    await expect(quanti(carla, p)).rejects.toThrow("Solo l'Autore o un Referente");
  });

  it("chiude subito le Adesioni da fuori, anche delle Richieste collegate; quelle interne restano", async () => {
    const p = await condiviso(), r = await condiviso("esperto", p);
    await aderisce(gino, p);
    await aderisce(gino, r);
    await sql(volta, carla, "insert into adesioni (annuncio_id, utente_id) values ($1, $2)", p, carla);
    await sql(volta, bruno, "select interrompi_condivisione($1)", p);
    expect([await daFuori(p), await daFuori(r)]).toEqual([[], []]);
    expect(await volta.db.admin("select count(*)::int as n from persone_altre_scuole")).toEqual([{ n: 0 }]);
    expect(await volta.db.admin("select count(*)::int as n from adesioni where annuncio_id = $1", [p])).toEqual([{ n: 2 }]);
    expect(await quanti(bruno, p)).toBe(0);
    // Lo studente lo sa dalla sua bacheca.
    expect(await stati()).toEqual(["tolta", "tolta"]);
  });

  it("anche Nascondere un Annuncio Aperto le chiude", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    await sql(volta, anna, "select nascondi_annuncio($1, true)", p);
    expect(await daFuori(p)).toEqual([]);
    expect(await stati()).toEqual(["tolta"]);
  });

  it("se invece l'Annuncio si chiude restano, anche sulle Richieste della Proposta", async () => {
    const p = await condiviso(), r = await condiviso("esperto", p);
    await aderisce(gino, p);
    await aderisce(gino, r);
    await sql(volta, bruno, "select concludi_proposta($1, 'Fatto')", p);
    expect([await daFuori(p), await daFuori(r)]).toEqual([["Gino Bianchi"], ["Gino Bianchi"]]);
    expect(await stati()).toEqual(["chiusa", "chiusa"]);
  });
});

describe("Una Scuola Sospesa", () => {
  /** Un Annuncio del Galvani, Condiviso, a cui aderisce Carla del Volta. */
  async function carlaAlGalvani(): Promise<string> {
    const [{ id }] = await sql(galvani, gaia,
      "insert into annunci (tipo, titolo, autore_id) values ('proposta', 'Orto', $1) returning id", gaia);
    await sql(galvani, gaia, "select chiedi_condivisione($1)", id);
    await sql(galvani, gaia, "select approva_condivisione(id) from condivisioni where annuncio_id = $1", id);
    await volta.lavoro("federazione-copie");
    expect((await volta.chiede(carla, "aderisci_altrove", { scuola: galvani.id, annuncio: id })).esito).toBe("ok");
    return id;
  }
  const alGalvani = async (annuncio: string) =>
    (await sql(galvani, gaia, `select p.nome from adesioni ad join aderenti_da_fuori() p on p.id = ad.persona_id
      where ad.annuncio_id = $1`, annuncio)).map((r) => r.nome);
  const statiCarla = async () =>
    (await sql(volta, carla, "select stato from adesioni_altrove")).map((a) => a.stato);

  it.each([["il Volta", () => volta], ["il Galvani", () => galvani]])(
    "se è Sospeso %s si chiudono le Adesioni in entrambe le direzioni, e non tornano con la riammissione", async (_, sospesa) => {
      const p = await condiviso(), orto = await carlaAlGalvani();
      await aderisce(gino, p);
      await rete.sospendi(sospesa());
      await rete.leggiElenco();
      expect([await daFuori(p), await alGalvani(orto)]).toEqual([[], []]);
      expect(await statiCarla()).toEqual(["tolta"]);
      expect((await sql(galvani, gino, "select stato from adesioni_altrove")).map((a) => a.stato)).toEqual(["tolta"]);

      await rete.riammetti(sospesa());
      await rete.leggiElenco();
      rete.avanza({ minuti: 10 });
      await Promise.all([volta.lavoro("federazione-adesioni"), galvani.lavoro("federazione-adesioni")]);
      expect([await daFuori(p), await alGalvani(orto)]).toEqual([[], []]);
      expect(await stati()).toEqual(["tolta"]);
    });

  it("anche se sospensione e riammissione sono finite prima che si leggesse l'elenco", async () => {
    const p = await condiviso(), orto = await carlaAlGalvani();
    await aderisce(gino, p);
    await rete.sospendi(galvani);
    await rete.riammetti(galvani);
    await rete.leggiElenco();
    expect([await daFuori(p), await alGalvani(orto)]).toEqual([[], []]);
    expect(await statiCarla()).toEqual(["tolta"]);
  });

  it("su un Annuncio già chiuso il nome diventa subito \"Utente di\" seguito dalla Scuola", async () => {
    const p = await condiviso(), aperta = await condiviso();
    await aderisce(gino, p);
    await aderisce(gino, aperta);
    await sql(volta, bruno, "select concludi_proposta($1, 'Fatto')", p);
    await rete.sospendi(galvani);
    await rete.leggiElenco();
    expect([await daFuori(p), await daFuori(aperta)]).toEqual([[null], []]);
    expect(await sql(volta, anna, "select nome, scuola from aderenti_da_fuori()")).toEqual([{ nome: null, scuola: "Galvani" }]);
    expect(await volta.db.admin("select cognome, identificativo from persone_altre_scuole"))
      .toEqual([{ cognome: null, identificativo: null }]);
  });
});
