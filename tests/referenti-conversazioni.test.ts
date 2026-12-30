// I Referenti della Scuola di chi ha aderito leggono le sue Conversazioni private in un'altra Scuola.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chiamaScuola } from "../supabase/functions/_shared/richieste.ts";
import { type Rete, type Scuola, creaRete } from "./rete";

let rete: Rete, volta: Scuola, galvani: Scuola;
let anna: string, bruno: string, gino: string, gaia: string, giada: string;
// Il Volta ospita gli Annunci di Bruno (Anna è Referente). Gino e Giada sono studenti del Galvani, Gaia una
// sua Referente.

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  rete = await creaRete("Volta", "Galvani");
  [volta, galvani] = rete.scuole;
  [anna, bruno, gino, gaia, giada] = await Promise.all([
    volta.referente("Anna", "Verdi"), volta.utente("Bruno", "De Luca"),
    galvani.utente("Gino", "Bianchi"), galvani.referente("Gaia", "Neri"), galvani.utente("Giada", "Rossi"),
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
async function aderisce(chi: string, annuncio: string): Promise<number> {
  expect((await galvani.chiede(chi, "aderisci_altrove", { scuola: volta.id, annuncio })).esito).toBe("ok");
  return (await galvani.db.admin(`select id from adesioni_altrove where utente_id = '${chi}' and annuncio_id = '${annuncio}'`))[0].id;
}
/** Ciò che chiede l'app di un Referente del Galvani dalla propria bacheca. */
const leggeReferente = (adesione: number, { chi = gaia, dopo = 0 } = {}) =>
  galvani.chiede(chi, "conversazione_membro_altrove", { adesione, dopo });
const scrive = (annuncio: string, testo: string, { chi = gino, gruppo = false } = {}) =>
  galvani.chiede(chi, "scrivi_altrove", { scuola: volta.id, annuncio, gruppo, invio: crypto.randomUUID(), testo });
const testi = (r: { messaggi: { testo: string }[] }) => r.messaggi.map((m) => m.testo);
const privataDi = async (r: string) => (await volta.db.admin(
  `select k.id from conversazioni k join adesioni ad on ad.id = k.adesione_id where ad.annuncio_id = '${r}'`))[0].id;
const scriveNelVolta = async (chi: string, conversazione: string, testo: string) =>
  (await sql(volta, chi, "insert into messaggi (conversazione_id, autore_id, testo) values ($1, $2, $3) returning id", conversazione, chi, testo))[0].id;

describe("Una Conversazione privata tra due Scuole", () => {
  it("un Referente della Scuola di chi si è offerto la legge, senza scrivere e senza Messaggi propri", async () => {
    const r = await condiviso("esperto");
    const adesione = await aderisce(gino, r);
    await scriveNelVolta(bruno, await privataDi(r), "Per Gino");
    await scrive(r, "Da Gino");
    const letta = await leggeReferente(adesione);
    expect(letta).toMatchObject({ esito: "ok", scrivere: false });
    expect(testi(letta)).toEqual(["Per Gino", "Da Gino"]);
    expect(letta.messaggi.map(({ nome, scuola, tu }: any) => ({ nome, scuola, tu }))).toEqual([
      { nome: "Bruno D.", scuola: volta.id, tu: false },
      { nome: "Gino B.", scuola: galvani.id, tu: false },
    ]);
  });
});

describe("Non resta niente nella Scuola del Referente", () => {
  it("dopo aver letto, nel database del Galvani e nei log non c'è traccia dei Messaggi", async () => {
    const log = (["log", "info", "debug", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const r = await condiviso("esperto");
    const adesione = await aderisce(gino, r);
    await scriveNelVolta(bruno, await privataDi(r), "Per-Gino-4e1");
    await scrive(r, "Da-Gino-8a2");
    expect(testi(await leggeReferente(adesione))).toHaveLength(2);
    await galvani.svuotaCoda();

    const tabelle = await galvani.db.admin(`select format('%I.%I', table_schema, table_name) as t from information_schema.tables
      where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')`);
    expect(tabelle.length).toBeGreaterThan(20);
    const tutto = (await Promise.all(tabelle.map(({ t }) => galvani.db.admin(`select x::text as r from ${t} x`))))
      .flat().map((r) => r.r).join("\n");
    const scritto = log.flatMap((s) => s.mock.calls).map((c) => c.map(String).join(" ")).join("\n");
    for (const testo of ["Per-Gino", "Da-Gino"]) {
      expect(tutto).not.toContain(testo);
      expect(scritto).not.toContain(testo);
    }
  });
});

describe("Cosa non si legge", () => {
  it("le Conversazioni di gruppo ospitate altrove no, nemmeno quella di una Richiesta collegata", async () => {
    const p = await condiviso();
    const esperto = await condiviso("esperto", p);
    const [suProposta, suRichiesta] = [await aderisce(gino, p), await aderisce(giada, esperto)];
    const gruppo = (await volta.db.admin(`select id from conversazioni where proposta_id = '${p}'`))[0].id;
    await scriveNelVolta(bruno, gruppo, "Al gruppo");
    await scriveNelVolta(bruno, await privataDi(esperto), "A Giada");
    rete.traffico.length = 0;
    expect(await leggeReferente(suProposta)).toEqual({ esito: "non_disponibile" });
    // Per una Proposta la Scuola del Referente non chiede nemmeno.
    expect(rete.traffico).toEqual([]);
    expect(testi(await leggeReferente(suRichiesta))).toEqual(["A Giada"]);
  });

  it("solo un Referente legge, e solo le Adesioni dei Membri della sua Scuola", async () => {
    const r = await condiviso("esperto");
    const adesione = await aderisce(gino, r);
    await expect(leggeReferente(adesione, { chi: giada })).rejects.toThrow("non_permesso");
    await expect(leggeReferente(adesione, { chi: gino })).rejects.toThrow("non_permesso");
    // Un Referente del Volta non ha Adesioni del Galvani da chiedere.
    expect(await volta.chiede(anna, "conversazione_membro_altrove", { adesione, dopo: 0 })).toEqual({ esito: "non_disponibile" });
  });

  it("i Messaggi Nascosti no, nemmeno quelli del Membro", async () => {
    const r = await condiviso("esperto");
    const adesione = await aderisce(gino, r);
    await scrive(r, "Visibile");
    await scrive(r, "Da nascondere");
    await sql(volta, anna, "select nascondi_messaggio(id, true) from messaggi where testo = 'Da nascondere'");
    expect(testi(await leggeReferente(adesione))).toEqual(["Visibile"]);
  });

  it("tolta l'Adesione dalla Scuola che ospita, non si legge più", async () => {
    const r = await condiviso("esperto");
    const adesione = await aderisce(gino, r);
    await scrive(r, "Ciao");
    await sql(volta, anna, "select togli_adesione_da_fuori(id) from adesioni where persona_id is not null");
    expect(await leggeReferente(adesione)).toEqual({ esito: "non_disponibile" });
  });
});

describe("La Scuola che ospita verifica", () => {
  it("che la persona sia della Scuola che firma, e che la Conversazione sia privata", async () => {
    const tre = await creaRete("Volta", "Galvani", "Fermi");
    const [v, g, f] = tre.scuole;
    const [autore, ref, gianni] = await Promise.all([v.utente("Bruno"), v.referente("Anna"), g.utente("Gianni"), g.referente("Greta")]);
    const condividi = async (tipo: string) => {
      const [{ id }] = await v.db.as(autore, (q) => q("insert into annunci (tipo, titolo, autore_id) values ($1, 'Orto', $2) returning id", [tipo, autore]));
      await v.db.as(autore, (q) => q("select chiedi_condivisione($1)", [id]));
      await v.db.as(ref, (q) => q("select approva_condivisione(id) from condivisioni where annuncio_id = $1", [id]));
      return id as string;
    };
    const [r, p] = [await condividi("esperto"), await condividi("proposta")];
    await g.lavoro("federazione-copie");
    for (const annuncio of [r, p])
      expect((await g.chiede(gianni, "aderisci_altrove", { scuola: v.id, annuncio })).esito).toBe("ok");
    const persona = async (annuncio: string) =>
      (await g.db.admin(`select persona from adesioni_altrove where annuncio_id = '${annuncio}'`))[0].persona;
    const privata = { annuncio: r, persona: await persona(r), dopo: 0 };
    expect(await chiamaScuola(f.server, v.id, "messaggi_privati", privata)).toBeNull();
    expect(await chiamaScuola(g.server, v.id, "messaggi_privati", { annuncio: p, persona: await persona(p), dopo: 0 })).toBeNull();
    expect(await chiamaScuola(g.server, v.id, "messaggi_privati", privata)).toMatchObject({ scrivere: false });
  });

  it("nessun Utente chiama direttamente le funzioni del server", async () => {
    for (const [scuola, chi, testo] of [
      [volta, anna, `select messaggi_privati_per('${galvani.id}', gen_random_uuid(), gen_random_uuid(), 0, now())`],
      [galvani, gaia, `select conversazione_privata_membro('${gaia}', 1)`],
    ] as const) await expect(sql(scuola, chi, testo), testo).rejects.toThrow(/permission denied/);
  });
});
