// Quando gli scambi tra Scuole si fermano, e quando riprendono.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Rete, type Scuola, creaRete } from "./rete";

let rete: Rete, volta: Scuola, galvani: Scuola;
let anna: string, bruno: string, gino: string, gaia: string;
// Anna è Referente del Volta e Bruno uno studente; Gaia è Referente del Galvani e Gino uno studente.
// Anna ha Condiviso "Robotica", Gaia "Orto", e le due Copie sono già arrivate.

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  rete = await creaRete("Volta", "Galvani");
  // Anche il now() dei database (PGlite) segue l'orologio della rete.
  [volta, galvani] = rete.scuole;
  [anna, bruno, gaia, gino] = await Promise.all([
    volta.referente("Anna"), volta.utente("Bruno"), galvani.referente("Gaia"), galvani.utente("Gino"),
  ]);
  await Promise.all([condividi(volta, anna, "Robotica"), condividi(galvani, gaia, "Orto")]);
  await aggiorna();
  // Anche i segnali delle condivisioni arrivano adesso, non durante i test.
  for (const s of [volta, galvani, volta, galvani]) await s.svuotaCoda();
  expect([await titoli(volta, bruno), await titoli(galvani, gino)]).toEqual([["Orto"], ["Robotica"]]);
});

const condividi = (scuola: Scuola, referente: string, titolo: string) => scuola.db.as(referente, async (q) => {
  const [a] = await q("insert into annunci (tipo, titolo, autore_id) values ('proposta', $1, $2) returning id", [titolo, referente]);
  await q("select chiedi_condivisione($1)", [a.id]);
  await q("select approva_condivisione(id) from condivisioni where annuncio_id = $1", [a.id]);
});
const aggiorna = (...quali: Scuola[]) =>
  Promise.all((quali.length ? quali : [volta, galvani]).map((s) => s.lavoro("federazione-copie")));
/** Le Copie che un Membro vede. */
const titoli = async (scuola: Scuola, chi: string) =>
  (await scuola.db.as(chi, (q) => q("select titolo from copie order by titolo"))).map((c) => c.titolo);
/** Le Copie che la Scuola conserva, anche se non si vedono. */
const conservate = async (scuola: Scuola) => (await scuola.db.admin("select titolo from copie")).map((c) => c.titolo);
const stato = async (scuola: Scuola, chi: string) =>
  (await scuola.db.as(chi, (q) => q("select stato_scambi() as s")))[0].s;
const esito = async (scuola: Scuola, referente: string) =>
  (await scuola.chiede<{ esito: string }[]>(referente, "scuole_raggiungibili")).map((e) => e.esito);
const pubblicaInterno = (scuola: Scuola, chi: string) => scuola.db.as(chi, (q) =>
  q("insert into annunci (tipo, titolo, autore_id) values ('proposta', 'Interno', $1) returning titolo", [chi]));

describe("Una Scuola Sospesa", () => {
  it("entro 10 minuti le sue Copie spariscono dalle altre, che rifiutano le sue richieste", async () => {
    await rete.sospendi(volta);
    rete.avanza({ minuti: 10 });
    await rete.leggiElenco(galvani);
    expect(await titoli(galvani, gino)).toEqual([]);
    expect(await conservate(galvani)).toEqual([]);
    expect(await stato(galvani, gino)).toBe("attivi");
    // Il Volta non ha ancora letto l'elenco: ci prova, ma è rifiutato.
    expect(await esito(volta, anna)).toEqual(["rifiutata"]);
  });

  it("non vede e non conserva più Copie, i Referenti sanno perché e la bacheca interna funziona", async () => {
    await rete.sospendi(volta);
    await rete.leggiElenco();
    await aggiorna();
    expect(await titoli(volta, bruno)).toEqual([]);
    expect(await conservate(volta)).toEqual([]);
    expect(await stato(volta, anna)).toBe("sospesa");
    expect(await stato(volta, bruno)).toBe("fermi");
    expect(await pubblicaInterno(volta, bruno)).toEqual([{ titolo: "Interno" }]);
  });

  it("con la riammissione gli scambi riprendono, al primo aggiornamento", async () => {
    await rete.sospendi(volta);
    await rete.leggiElenco();
    await rete.riammetti(volta);
    await rete.leggiElenco();
    expect([await titoli(volta, bruno), await titoli(galvani, gino)]).toEqual([[], []]);
    await aggiorna();
    expect([await titoli(volta, bruno), await titoli(galvani, gino)]).toEqual([["Orto"], ["Robotica"]]);
    expect(await stato(volta, bruno)).toBe("attivi");
    expect(await esito(volta, anna)).toEqual(["raggiungibile"]);
  });
});

describe("Una sospensione finita prima che qualcuno leggesse l'elenco", () => {
  beforeEach(async () => {
    await rete.sospendi(volta);
    await rete.riammetti(volta);
  });

  it("la scoprono le altre Scuole: ciò che chiude non resta", async () => {
    await rete.leggiElenco(galvani);
    expect(await conservate(galvani)).toEqual([]);
    expect(await stato(galvani, gino)).toBe("attivi");
  });

  it("la scopre anche chi è stato Sospeso", async () => {
    await rete.leggiElenco(volta);
    expect(await conservate(volta)).toEqual([]);
    expect(await stato(volta, bruno)).toBe("attivi");
  });

  it("vale una volta sola, finché non ce n'è un'altra", async () => {
    await rete.leggiElenco();
    await aggiorna();
    await rete.cambiaElenco(volta, { nome: "Liceo Volta" });
    await rete.leggiElenco();
    await rete.leggiElenco();
    expect([await conservate(volta), await conservate(galvani)]).toEqual([["Orto"], ["Robotica"]]);
    await rete.sospendi(volta);
    await rete.riammetti(volta);
    await rete.leggiElenco();
    expect([await conservate(volta), await conservate(galvani)]).toEqual([[], []]);
  });

  it("riguarda solo la Scuola Sospesa: le Copie delle altre restano", async () => {
    const tre = await creaRete("Volta", "Galvani", "Curie");
    const [a, b, c] = tre.scuole;
    const [chiA, chiB] = await Promise.all([a.referente("Ada"), b.referente("Bea")]);
    await Promise.all([condividi(a, chiA, "Coro"), condividi(b, chiB, "Scacchi")]);
    await aggiorna(c);
    expect((await conservate(c)).sort()).toEqual(["Coro", "Scacchi"]);
    await tre.sospendi(a);
    await tre.riammetti(a);
    await tre.leggiElenco(c);
    expect(await conservate(c)).toEqual(["Scacchi"]);
  });
});

describe("Senza un elenco valido da 24 ore", () => {
  it("le Copie non si vedono più, senza che nessun server chiami, e tornano appena l'elenco si legge", async () => {
    const pubblicato = rete.elencoPubblicato;
    rete.elencoPubblicato = null;
    rete.avanza({ ore: 23, minuti: 59 });
    expect(await titoli(galvani, gino)).toEqual(["Robotica"]);
    expect(await stato(galvani, gino)).toBe("attivi");
    rete.avanza({ minuti: 1 });
    expect(await titoli(galvani, gino)).toEqual([]);
    expect(await stato(galvani, gino)).toBe("fermi");
    expect(await stato(galvani, gaia)).toBe("elenco_vecchio");
    expect(await conservate(galvani)).toEqual(["Robotica"]);
    expect(await pubblicaInterno(galvani, gino)).toEqual([{ titolo: "Interno" }]);

    // Un elenco che c'è ma non è valido non basta.
    rete.elencoPubblicato = pubblicato!.replace('"firma": "', '"firma": "A');
    await rete.leggiElenco(galvani);
    expect(await titoli(galvani, gino)).toEqual([]);
    rete.elencoPubblicato = pubblicato;
    await rete.leggiElenco(galvani);
    expect(await titoli(galvani, gino)).toEqual(["Robotica"]);
    expect(await stato(galvani, gaia)).toBe("attivi");
  });

  it("la Scuola non chiama le altre e rifiuta le loro richieste, poi riprende da sola", async () => {
    const url = galvani.server.urlElenco;
    galvani.server.urlElenco = "https://sbagliato.test/elenco.json";
    rete.avanza({ ore: 24 });
    await rete.leggiElenco();
    rete.traffico.length = 0;
    await aggiorna(galvani);
    expect(await esito(galvani, gaia)).toEqual([]);
    expect(rete.traffico).toEqual([]);
    expect(await esito(volta, anna)).toEqual(["rifiutata"]);
    galvani.server.urlElenco = url;
    await rete.leggiElenco(galvani);
    expect(await esito(galvani, gaia)).toEqual(["raggiungibile"]);
    expect(await esito(volta, anna)).toEqual(["raggiungibile"]);
  });
});

describe("Una Scuola senza Referenti", () => {
  it("non offre Condivisi ma vede quelli delle altre; alla nomina i suoi tornano con il primo aggiornamento", async () => {
    // Solo l'Annuncio di un altro Autore sopravvive all'uscita di Anna.
    const [a] = await volta.db.as(bruno, (q) =>
      q("insert into annunci (tipo, titolo, autore_id) values ('proposta', 'Scacchi', $1) returning id", [bruno]));
    await volta.db.as(bruno, (q) => q("select chiedi_condivisione($1)", [a.id]));
    await volta.db.as(anna, (q) => q("select approva_condivisione(id) from condivisioni where annuncio_id = $1", [a.id]));
    await volta.db.as(anna, (q) => q("select elimina_account()"));
    await aggiorna();
    expect(await conservate(galvani)).toEqual([]);
    expect(await titoli(volta, bruno)).toEqual(["Orto"]);

    await volta.referente("Aldo");
    await aggiorna();
    expect(await titoli(galvani, gino)).toEqual(["Scacchi"]);
  });
});

it("chi è fuori dalla Federazione non ha scambi da spiegare", async () => {
  await rete.cambiaElenco(galvani, null);
  await rete.leggiElenco();
  expect(await stato(galvani, gaia)).toBe("fuori");
  expect(await stato(galvani, gino)).toBe("fuori");
});

it("nessun client decide da sé se gli scambi sono attivi, né li chiude", async () => {
  for (const f of ["scambi_attivi(now())", "nella_federazione()", "chiudi_scambi(null)"])
    await expect(galvani.db.as(gaia, (q) => q(`select ${f}`)), f).rejects.toThrow(/permission denied/);
});
