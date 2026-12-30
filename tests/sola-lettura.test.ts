// La bacheca senza Referenti è in sola lettura, anche verso le altre Scuole.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDb, type Db } from "./db";
import { type Rete, type Scuola, creaRete } from "./rete";

const MOTIVO = /La Scuola non ha Referenti/;
const RIFIUTATO = /row-level security/;

describe("Una Scuola senza Referenti", () => {
  let db: Db;
  let anna: string, bruno: string, carla: string;
  let orto: string, esperto: string, conclusa: string, gruppo: string;
  const sql = (chi: string, testo: string, ...args: unknown[]) => db.as(chi, (q) => q(testo, args));
  const pubblica = async (titolo: string, tipo = "proposta", proposta: string | null = null): Promise<string> =>
    (await sql(bruno, "insert into annunci (tipo, titolo, autore_id, proposta_id) values ($1, $2, $3, $4) returning id",
      tipo, titolo, bruno, proposta))[0].id;
  const aderisce = (chi: string, annuncio: string) =>
    sql(chi, "insert into adesioni (annuncio_id, utente_id) values ($1, $2)", annuncio, chi);
  const scrive = (chi: string) =>
    sql(chi, "insert into messaggi (conversazione_id, autore_id, testo) values ($1, $2, 'Ciao')", gruppo, chi);
  const carica = () =>
    sql(bruno, "insert into storage.objects (bucket_id, name, owner) values ('racconti', $1, $2)", `${conclusa}/a.webp`, bruno);

  beforeEach(async () => {
    db = await createDb();
    [anna, bruno, carla] = await Promise.all(["Anna", "Bruno", "Carla"].map((n) => db.utente(n)));
    await db.primoReferente(anna);
    orto = await pubblica("Orto");
    esperto = await pubblica("Agronomo", "esperto", orto);
    conclusa = await pubblica("Teatro");
    await sql(bruno, "select concludi_proposta($1, 'Bello', true)", conclusa);
    await aderisce(carla, orto);
    [{ id: gruppo }] = await db.admin("select id from conversazioni where proposta_id = $1", [orto]);
    await scrive(carla);
    await sql(anna, "select elimina_account()");
  });

  it("si leggono Annunci, Racconti e Conversazioni", async () => {
    expect((await sql(carla, "select titolo, racconto from annunci order by titolo"))).toEqual([
      { titolo: "Agronomo", racconto: null }, { titolo: "Orto", racconto: null }, { titolo: "Teatro", racconto: "Bello" },
    ]);
    expect(await sql(bruno, "select testo from messaggi")).toEqual([{ testo: "Ciao" }]);
    await sql(bruno, "select segna_conversazione_letta($1)", gruppo);
  });

  it("il database rifiuta ogni scrittura che andrebbe moderata", async () => {
    await expect(pubblica("Scacchi")).rejects.toThrow(RIFIUTATO);
    await expect(aderisce(carla, esperto)).rejects.toThrow(RIFIUTATO);
    await expect(scrive(carla)).rejects.toThrow(RIFIUTATO);
    await expect(carica()).rejects.toThrow(RIFIUTATO);
    await expect(sql(bruno, "select modifica_luogo_quando($1, 'Cortile', '')", orto)).rejects.toThrow(MOTIVO);
    await expect(sql(bruno, "select concludi_proposta($1, 'Fatto')", orto)).rejects.toThrow(MOTIVO);
    await expect(sql(bruno, "select segna_soddisfatta($1)", esperto)).rejects.toThrow(MOTIVO);
    expect(await sql(carla, "select puo_scrivere_conversazione($1) as si", gruppo)).toEqual([{ si: false }]);
    expect(await db.admin("select titolo, stato, luogo from annunci order by titolo")).toEqual([
      { titolo: "Agronomo", stato: "aperto", luogo: null }, { titolo: "Orto", stato: "aperto", luogo: null },
      { titolo: "Teatro", stato: "concluso", luogo: null },
    ]);
  });

  it("si può ancora entrare, accettare le condizioni, togliere la propria Adesione, ritirare ed eliminare l'account", async () => {
    const dario = await db.utente("Dario");
    await sql(dario, "select accetta_termini('1')");
    await sql(carla, "delete from adesioni where utente_id = $1", carla);
    expect(await db.admin("select 1 from adesioni where utente_id = $1", [carla])).toEqual([]);
    await sql(bruno, "select ritira_annuncio($1)", orto);
    expect(await db.admin("select stato from annunci where id = $1", [orto])).toEqual([{ stato: "ritirato" }]);
    await sql(bruno, "select elimina_account()");
    expect(await db.admin("select nome from profili order by nome")).toEqual([{ nome: "Carla" }, { nome: "Dario" }]);
  });

  it("nessuno diventa Referente da solo; la nomina riattiva subito la bacheca", async () => {
    expect(await db.admin("select 1 from profili where referente")).toEqual([]);
    await db.primoReferente(carla);
    await pubblica("Scacchi");
    await aderisce(carla, esperto);
    await scrive(carla);
    await carica();
    await sql(bruno, "select modifica_luogo_quando($1, 'Cortile', '')", orto);
    await sql(bruno, "select segna_soddisfatta($1)", esperto);
    await sql(bruno, "select concludi_proposta($1, 'Fatto')", orto);
  });

  it("è così anche appena installata, finché non entra il primo Referente", async () => {
    db = await createDb();
    bruno = await db.utente("Bruno");
    await db.admin("select nomina_referente_da_email('preside@scuola.test')");
    await expect(pubblica("Orto")).rejects.toThrow(RIFIUTATO);
    await db.utente("Preside");
    await pubblica("Orto");
  });
});

describe("Tra Scuole", () => {
  let rete: Rete, volta: Scuola, galvani: Scuola;
  let anna: string, bruno: string, gino: string, gaia: string, orto: string;
  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    rete = await creaRete("Volta", "Galvani");
    [volta, galvani] = rete.scuole;
    [anna, bruno, gino, gaia] = await Promise.all([
      volta.referente("Anna"), volta.utente("Bruno"), galvani.utente("Gino"), galvani.referente("Gaia"),
    ]);
    orto = await condiviso("Orto");
    expect(await aderisce(orto)).toBe("ok");
    expect(await scrive()).toBe("ok");
  });
  async function condiviso(titolo: string): Promise<string> {
    const [{ id }] = await volta.db.as(bruno, (q) =>
      q("insert into annunci (tipo, titolo, autore_id) values ('proposta', $1, $2) returning id", [titolo, bruno]));
    await volta.db.as(bruno, (q) => q("select chiedi_condivisione($1)", [id]));
    await volta.db.as(anna, (q) => q("select approva_condivisione(id) from condivisioni where annuncio_id = $1", [id]));
    await galvani.lavoro("federazione-copie");
    return id;
  }
  const aderisce = async (annuncio: string) => (await galvani.chiede(gino, "aderisci_altrove", { scuola: volta.id, annuncio })).esito;
  const dove = () => ({ scuola: volta.id, annuncio: orto, gruppo: false });
  const scrive = async () =>
    (await galvani.chiede(gino, "scrivi_altrove", { ...dove(), invio: crypto.randomUUID(), testo: "Ciao" })).esito;
  const legge = () => galvani.chiede(gino, "conversazione_altrove", { ...dove(), dopo: 0 });
  const senza = (s: Scuola, chi: string) => s.db.as(chi, (q) => q("select elimina_account()"));

  it("se è la Scuola che ospita, chi è di fuori legge ma non scrive", async () => {
    await senza(volta, anna);
    expect(await scrive()).toBe("sola_lettura");
    expect(await legge()).toMatchObject({ esito: "ok", scrivere: false, messaggi: [{ testo: "Ciao" }] });
    await volta.referente("Aldo");
    expect(await scrive()).toBe("ok");
  });

  it("se è la propria, non si aderisce né si scrive altrove; si legge e si toglie l'Adesione", async () => {
    const scacchi = await condiviso("Scacchi");
    await senza(galvani, gaia);
    rete.traffico.length = 0;
    expect(await aderisce(scacchi)).toBe("sola_lettura");
    expect(await scrive()).toBe("sola_lettura");
    expect(rete.traffico).toEqual([]); // non parte niente verso l'altra Scuola
    expect(await legge()).toMatchObject({ esito: "ok", scrivere: false, messaggi: [{ testo: "Ciao" }] });
    await galvani.db.as(gino, (q) => q("select togli_adesione_altrove(id) from adesioni_altrove"));
    await galvani.referente("Greta");
    expect(await aderisce(scacchi)).toBe("ok");
  });
});
