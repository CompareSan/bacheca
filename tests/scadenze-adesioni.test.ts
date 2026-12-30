// Ciò che si cancella da solo dopo 30 giorni, nella Scuola che ospita e in quella di chi aderisce.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Rete, type Scuola, creaRete } from "./rete";

let rete: Rete, volta: Scuola, galvani: Scuola;
let anna: string, bruno: string, gino: string, gaia: string;
// Anna è Referente del Volta, che ospita gli Annunci di Bruno; Gino è uno studente del Galvani e Gaia una sua Referente.

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  rete = await creaRete("Volta", "Galvani");
  [volta, galvani] = rete.scuole;
  [anna, bruno, gino, gaia] = await Promise.all([
    volta.referente("Anna", "Verdi"), volta.utente("Bruno", "De Luca"),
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
/** Come un Referente del Volta vede chi ha aderito da fuori: null = "Utente di" seguito dalla Scuola. */
const daFuori = async (annuncio: string) =>
  (await sql(volta, anna, `select p.nome, p.scuola from adesioni ad join aderenti_da_fuori() p on p.id = ad.persona_id
    where ad.annuncio_id = $1 order by ad.id`, annuncio)).map((r) => r.nome ?? `Utente di ${r.scuola}`);
const conservato = () => volta.db.admin("select nome, cognome, identificativo is not null as id from persone_altre_scuole order by id");
const scadenze = (scuola: Scuola) => scuola.lavoro("federazione-scadenze-adesioni");
const mie = async () => (await sql(galvani, gino, "select stato from adesioni_altrove order by id")).map((a) => a.stato);

describe("Il nome di chi viene da fuori", () => {
  it("30 giorni dopo la chiusura dell'Annuncio diventa \"Utente di\" seguito dalla Scuola", async () => {
    const p = await condiviso(), aperta = await condiviso();
    await aderisce(gino, p);
    await aderisce(gaia, aperta);
    await sql(volta, bruno, "select concludi_proposta($1, 'Fatto')", p);
    rete.avanza({ giorni: 29 });
    await scadenze(volta);
    expect(await daFuori(p)).toEqual(["Gino Bianchi"]);
    rete.avanza({ giorni: 2 });
    await scadenze(volta);
    expect(await daFuori(p)).toEqual(["Utente di Galvani"]);
    expect(await daFuori(aperta)).toEqual(["Gaia Neri"]);
    expect(await conservato()).toEqual([
      { nome: null, cognome: null, id: false }, { nome: "Gaia", cognome: "Neri", id: true },
    ]);
    // Ripetere non cambia niente.
    await scadenze(volta);
    expect(await daFuori(p)).toEqual(["Utente di Galvani"]);
  });

  it("conta dall'ultimo Annuncio chiuso della stessa persona", async () => {
    const p = await condiviso(), r = await condiviso("esperto", p);
    await aderisce(gino, p);
    await aderisce(gino, r);
    await sql(volta, bruno, "select segna_soddisfatta($1)", r);
    rete.avanza({ giorni: 20 });
    await sql(volta, bruno, "select concludi_proposta($1, 'Fatto')", p);
    rete.avanza({ giorni: 20 });
    await scadenze(volta);
    expect([await daFuori(r), await daFuori(p)]).toEqual([["Gino Bianchi"], ["Gino Bianchi"]]);
    rete.avanza({ giorni: 11 });
    await scadenze(volta);
    expect([await daFuori(r), await daFuori(p)]).toEqual([["Utente di Galvani"], ["Utente di Galvani"]]);
  });

  it("chi ha aderito ancora lo legge come \"Utente di\"; chi ha eliminato l'account resta \"Utente rimosso\"", async () => {
    const p = await condiviso(), r = await condiviso("esperto", p);
    await aderisce(gaia, p);
    await aderisce(gaia, r);
    await aderisce(gino, r);
    const altro = await galvani.utente("Ugo", "Riva");
    await aderisce(altro, r);
    await sql(volta, bruno, "select segna_soddisfatta($1)", r);
    await sql(galvani, altro, "select elimina_account()");
    rete.avanza({ minuti: 10 });
    await galvani.lavoro("federazione-adesioni");
    rete.avanza({ giorni: 31 });
    await scadenze(volta);
    // Gaia è ancora nella Proposta Aperta, quindi la conosce con lo stesso identificativo.
    const [{ persona }] = rete.traffico.filter((t) => t.operazione === "aderisci" && t.stato === null)
      .map((t) => t.contenuto as { persona: string });
    const [{ r: aderenti }] = await volta.db.admin("select aderenti_per($1, $2, $3) as r", [galvani.id, r, persona]);
    expect(aderenti.map((a: { nome: string | null; scuola: string | null }) => [a.nome, a.scuola])).toEqual([
      ["Gaia N.", galvani.id], [null, galvani.id], [null, null],
    ]);
  });
});

describe("La Scuola di chi aderisce", () => {
  it("l'avviso di un'Adesione tolta da un Referente resta 30 giorni da quando l'ha tolta", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    rete.avanza({ giorni: 20 });
    await rete.leggiElenco();
    await sql(galvani, gaia, "select togli_adesione_membro(id) from adesioni_altrove");
    rete.avanza({ giorni: 29 });
    await rete.leggiElenco();
    await scadenze(galvani);
    expect(await mie()).toEqual(["tolta"]);
    rete.avanza({ giorni: 2 });
    await scadenze(galvani);
    expect(await mie()).toEqual([]);
  });

  it("quando il nome è diventato \"Utente di\" dimentica l'Adesione chiusa, senza avvisi", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    await sql(volta, bruno, "select concludi_proposta($1, 'Fatto')", p);
    await galvani.lavoro("federazione-stato-adesioni");
    expect(await mie()).toEqual(["chiusa"]);
    rete.avanza({ giorni: 31 });
    await rete.leggiElenco();
    await scadenze(volta);
    await galvani.lavoro("federazione-stato-adesioni");
    expect(await mie()).toEqual([]);
  });

  it("dopo 30 giorni senza raggiungere l'altra Scuola cancella la propria traccia, e lo dice quando torna", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    rete.spegni(volta);
    rete.avanza({ giorni: 29 });
    await rete.leggiElenco(galvani);
    await galvani.lavoro("federazione-stato-adesioni");
    await scadenze(galvani);
    expect(await mie()).toEqual(["confermata"]);
    rete.avanza({ giorni: 2 });
    await rete.leggiElenco(galvani);
    await galvani.lavoro("federazione-stato-adesioni");
    await scadenze(galvani);
    expect(await mie()).toEqual([]);
    expect(await daFuori(p)).toEqual(["Gino Bianchi"]);
    rete.accendi(volta);
    rete.avanza({ minuti: 10 });
    await rete.leggiElenco();
    await galvani.lavoro("federazione-adesioni");
    expect(await daFuori(p)).toEqual([]);
  });

  it("finché la raggiunge non cancella niente, anche dopo mesi", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    for (let i = 0; i < 4; i++) {
      rete.avanza({ giorni: 20 });
      await rete.leggiElenco();
      await galvani.lavoro("federazione-stato-adesioni");
      await scadenze(galvani);
    }
    expect(await mie()).toEqual(["confermata"]);
    expect(await daFuori(p)).toEqual(["Gino Bianchi"]);
  });
});
