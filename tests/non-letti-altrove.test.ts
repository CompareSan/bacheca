// Messaggi non letti nelle Conversazioni di altre Scuole. Il segno "letto fino a" sta nella Scuola
// che ospita, insieme ai Messaggi: quella di chi ha aderito chiede solo i numeri.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Rete, type Scuola, creaRete } from "./rete";

let rete: Rete, volta: Scuola, galvani: Scuola, fermi: Scuola;
let anna: string, bruno: string, gino: string, gaia: string, franco: string, fabio: string;
// Bruno pubblica nel Volta (Referente Anna), Fabio nel Fermi (Referente Franco). Gino e Gaia sono del Galvani.

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  rete = await creaRete("Volta", "Galvani", "Fermi");
  [volta, galvani, fermi] = rete.scuole;
  [anna, bruno, gino, gaia, franco, fabio] = await Promise.all([
    volta.referente("Anna", "Verdi"), volta.utente("Bruno", "De Luca"),
    galvani.utente("Gino", "Bianchi"), galvani.referente("Gaia", "Neri"),
    fermi.referente("Franco", "Gialli"), fermi.utente("Fabio", "Blu"),
  ]);
});

const sql = (scuola: Scuola, chi: string, testo: string, ...args: unknown[]) => scuola.db.as(chi, (q) => q(testo, args));
async function condiviso(
  { dove = volta, autore = bruno, referente = anna, tipo = "proposta", proposta = null as string | null } = {},
): Promise<string> {
  const [{ id }] = await sql(dove, autore,
    "insert into annunci (tipo, titolo, autore_id, proposta_id) values ($1, 'Robotica', $2, $3) returning id", tipo, autore, proposta);
  await sql(dove, autore, "select chiedi_condivisione($1)", id);
  await sql(dove, referente, "select approva_condivisione(id) from condivisioni where annuncio_id = $1", id);
  await galvani.lavoro("federazione-copie");
  return id;
}
async function aderisce(annuncio: string, { chi = gino, dove = volta } = {}) {
  expect((await galvani.chiede(chi, "aderisci_altrove", { scuola: dove.id, annuncio })).esito).toBe("ok");
}
const gruppoDi = async (p: string, dove = volta, chi = bruno) =>
  (await sql(dove, chi, "select id from conversazioni where proposta_id = $1", p))[0].id;
const scriveDentro = async (k: string, testo = "Ciao", { dove = volta, chi = bruno } = {}) =>
  (await sql(dove, chi, "insert into messaggi (conversazione_id, autore_id, testo) values ($1, $2, $3) returning id", k, chi, testo))[0].id;
const scriveDaFuori = (annuncio: string, { chi = gino, gruppo = false, dove = volta } = {}) =>
  galvani.chiede(chi, "scrivi_altrove", { scuola: dove.id, annuncio, gruppo, invio: crypto.randomUUID(), testo: "Da fuori" });
/** Aprire la Conversazione: ciò che l'app chiede appena si apre. */
const apre = (annuncio: string, { chi = gino, gruppo = false, dove = volta } = {}) =>
  galvani.chiede(chi, "conversazione_altrove", { scuola: dove.id, annuncio, gruppo, dopo: 0 });

interface NonLetti { scuola: string; non_letti: number; dove: { annuncio: string; gruppo: boolean }[] }
/** Ciò che l'app chiede all'apertura della bacheca e ogni minuto. */
const chiede = (chi = gino) =>
  galvani.chiede(chi, "non_letti_altrove", {}) as Promise<{ conversazioni: NonLetti[]; spente: string[] }>;
const totale = async (chi = gino) => (await chiede(chi)).conversazioni.reduce((n, c) => n + c.non_letti, 0);

describe("Il numero dei non letti", () => {
  it("contano i Messaggi degli altri, non i propri", async () => {
    const p = await condiviso();
    await aderisce(p);
    const k = await gruppoDi(p);
    await scriveDentro(k, "Uno");
    await scriveDentro(k, "Due");
    await scriveDaFuori(p);
    expect(await chiede()).toEqual({
      conversazioni: [{ scuola: volta.id, non_letti: 2, dove: [{ annuncio: p, gruppo: false }] }],
      spente: [],
    });
  });

  it("aprire la Conversazione lo azzera; i Messaggi successivi contano di nuovo", async () => {
    const p = await condiviso();
    await aderisce(p);
    const k = await gruppoDi(p);
    await scriveDentro(k);
    await scriveDentro(k);
    await apre(p);
    expect(await totale()).toBe(0);
    await scriveDentro(k, "Novità");
    expect(await totale()).toBe(1);
  });

  it("aprirla riguarda solo chi la apre", async () => {
    const p = await condiviso();
    await Promise.all([aderisce(p), aderisce(p, { chi: gaia })]);
    await scriveDentro(await gruppoDi(p));
    await apre(p);
    expect(await totale(gino)).toBe(0);
    expect(await totale(gaia)).toBe(1);
  });

  it("i Messaggi Nascosti non contano, nemmeno quelli nuovi", async () => {
    const p = await condiviso();
    await aderisce(p);
    const k = await gruppoDi(p);
    await scriveDentro(k, "Visibile");
    const id = await scriveDentro(k, "Da nascondere");
    await sql(volta, anna, "select nascondi_messaggio($1, true)", id);
    expect(await totale()).toBe(1);
  });

  it("una Richiesta collegata ha la privata e il gruppo; il gruppo conta una volta anche con due Adesioni", async () => {
    const p = await condiviso();
    const r = await condiviso({ tipo: "esperto", proposta: p });
    await aderisce(p);
    await aderisce(r);
    await scriveDentro(await gruppoDi(p), "Al gruppo");
    const [{ id: privata }] = await sql(volta, bruno, "select k.id from conversazioni k join adesioni a on a.id = k.adesione_id where a.annuncio_id = $1", r);
    await scriveDentro(privata, "In privato");
    await scriveDentro(privata, "Ancora");
    const { conversazioni } = await chiede();
    const ordinate = conversazioni.map((c) => ({ ...c, dove: [...c.dove].sort((a, b) => Number(a.gruppo) - Number(b.gruppo)) }))
      .sort((a, b) => a.non_letti - b.non_letti);
    expect(ordinate).toEqual([
      { scuola: volta.id, non_letti: 1, dove: expect.arrayContaining([{ annuncio: p, gruppo: false }, { annuncio: r, gruppo: true }]) },
      { scuola: volta.id, non_letti: 2, dove: [{ annuncio: r, gruppo: false }] },
    ]);
    expect(ordinate[0].dove).toHaveLength(2);
    // Aperto il gruppo dalla Richiesta, è letto anche dalla Proposta.
    await apre(r, { gruppo: true });
    expect(await totale()).toBe(2);
  });

  it("un Referente che legge la Conversazione privata di un suo Membro non la segna letta per lui", async () => {
    const r = await condiviso({ tipo: "esperto" });
    await aderisce(r);
    const [{ id: privata }] = await sql(volta, bruno, "select k.id from conversazioni k join adesioni a on a.id = k.adesione_id where a.annuncio_id = $1", r);
    await scriveDentro(privata, "Per Gino");
    const [{ id: adesione }] = await galvani.db.admin("select id from adesioni_altrove");
    expect(await galvani.chiede(gaia, "conversazione_membro_altrove", { adesione, dopo: 0 })).toMatchObject({ esito: "ok" });
    expect(await totale()).toBe(1);
  });

  it("le Conversazioni che non si leggono più non contano", async () => {
    const p = await condiviso();
    await aderisce(p);
    await scriveDentro(await gruppoDi(p));
    await sql(volta, anna, "select nascondi_annuncio($1, true)", p);
    expect(await totale()).toBe(0);
  });

  it("si chiede a ogni Scuola una volta sola; una spenta non ferma le altre", async () => {
    const pv = await condiviso();
    const pf = await condiviso({ dove: fermi, autore: fabio, referente: franco });
    await aderisce(pv);
    await aderisce(pf, { dove: fermi });
    await scriveDentro(await gruppoDi(pv));
    await scriveDentro(await gruppoDi(pf, fermi, fabio), "Dal Fermi", { dove: fermi, chi: fabio });

    rete.traffico.length = 0;
    expect(await totale()).toBe(2);
    const richieste = rete.traffico.filter((t) => t.stato === null && t.operazione === "non_letti");
    expect(richieste.map((t) => t.a).sort()).toEqual(["Fermi", "Volta"]);

    // Insieme, non una dopo l'altra: la prima resta in viaggio finché non parte anche la seconda.
    rete.traffico.length = 0;
    const partite = () => rete.traffico.filter((t) => t.stato === null && t.operazione === "non_letti").length;
    rete.prossima(async (r, consegna) => {
      for (let i = 0; i < 200 && partite() < 2; i++) await new Promise((ok) => setTimeout(ok, 10));
      if (partite() < 2) throw new TypeError("una alla volta");
      return consegna(r);
    });
    expect(await chiede()).toMatchObject({ spente: [] });

    rete.spegni(fermi);
    expect(await chiede()).toEqual({
      conversazioni: [{ scuola: volta.id, non_letti: 1, dove: [{ annuncio: pv, gruppo: false }] }],
      spente: [fermi.id],
    });
  });

  it("senza Adesioni altrove non parte nessuna richiesta", async () => {
    rete.traffico.length = 0;
    expect(await chiede()).toEqual({ conversazioni: [], spente: [] });
    expect(rete.traffico).toEqual([]);
  });

  it("nella Scuola di chi ha aderito non resta niente dei Messaggi né dei conteggi", async () => {
    const p = await condiviso();
    await aderisce(p);
    await scriveDentro(await gruppoDi(p), "Segreto-del-Volta-4e1");
    const prima = await tutto(galvani);
    await chiede();
    await apre(p);
    await chiede();
    expect(await tutto(galvani)).toEqual(prima);
  });

  it("un'altra Scuola non conta i non letti delle persone del Galvani", async () => {
    const p = await condiviso();
    await aderisce(p);
    await scriveDentro(await gruppoDi(p));
    const [{ persona }] = await galvani.db.admin("select persona from adesioni_altrove");
    // Il Fermi firma con la persona del Galvani: per il Volta non è nessuno.
    const { chiamaScuola } = await import("../supabase/functions/_shared/richieste.ts");
    expect(await chiamaScuola(fermi.server, volta.id, "non_letti", [{ annuncio: p, persona }])).toEqual([]);
  });
});

async function tutto(scuola: Scuola): Promise<string> {
  const tabelle = await scuola.db.admin(`select format('%I.%I', table_schema, table_name) as t from information_schema.tables
    where table_type = 'BASE TABLE' and table_schema = 'public'`);
  return (await Promise.all(tabelle.map(({ t }) => scuola.db.admin(`select x::text as r from ${t} x order by 1`))))
    .flat().map((r) => r.r).join("\n");
}
