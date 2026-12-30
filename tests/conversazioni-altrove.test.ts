// Leggere e scrivere nelle Conversazioni di un'altra Scuola, restando sulla propria bacheca.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chiamaScuola } from "../supabase/functions/_shared/richieste.ts";
import { type Rete, type Scuola, creaRete, perdi, perdiRisposta } from "./rete";

let rete: Rete, volta: Scuola, galvani: Scuola;
let anna: string, bruno: string, carla: string, gino: string, gaia: string;
// Anna è Referente del Volta, che ospita gli Annunci di Bruno; Carla è una studentessa del Volta.
// Gino è uno studente del Galvani e Gaia una sua Referente (Personale).

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  rete = await creaRete("Volta", "Galvani");
  [volta, galvani] = rete.scuole;
  [anna, bruno, carla, gino, gaia] = await Promise.all([
    volta.referente("Anna", "Verdi"), volta.utente("Bruno", "De Luca"), volta.utente("Carla", "Rossi"),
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
async function aderisce(chi: string, annuncio: string) {
  expect((await galvani.chiede(chi, "aderisci_altrove", { scuola: volta.id, annuncio })).esito).toBe("ok");
}
/** Ciò che l'app di chi ha aderito chiede ogni 5 secondi. */
const legge = (annuncio: string, { chi = gino, gruppo = false, dopo = 0 } = {}) =>
  galvani.chiede(chi, "conversazione_altrove", { scuola: volta.id, annuncio, gruppo, dopo });
const scrive = (annuncio: string, testo: string, { chi = gino, gruppo = false, invio = crypto.randomUUID() as string } = {}) =>
  galvani.chiede(chi, "scrivi_altrove", { scuola: volta.id, annuncio, gruppo, invio, testo });
const testi = (r: { messaggi: { testo: string }[] }) => r.messaggi.map((m) => m.testo);
/** I Messaggi come li legge un Utente del Volta nella sua bacheca. */
const nelVolta = async (chi: string) => (await sql(volta, chi, "select testo from messaggi order by id")).map((m) => m.testo);
const gruppoDi = async (p: string) => (await sql(volta, bruno, "select id from conversazioni where proposta_id = $1", p))[0].id;
const scriveNelVolta = async (chi: string, conversazione: string, testo: string) =>
  (await sql(volta, chi, "insert into messaggi (conversazione_id, autore_id, testo) values ($1, $2, $3) returning id", conversazione, chi, testo))[0].id;

describe("Una Conversazione di gruppo tra due Scuole", () => {
  it("chi ha aderito da fuori legge e scrive; i Messaggi restano nella Scuola che ospita", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    await scriveNelVolta(bruno, await gruppoDi(p), "Benvenuti");
    expect(await scrive(p, "Ciao a tutti")).toMatchObject({ esito: "ok" });
    expect(await nelVolta(bruno)).toEqual(["Benvenuti", "Ciao a tutti"]);
    const r = await legge(p);
    expect(r).toMatchObject({ esito: "ok", scrivere: true });
    expect(testi(r)).toEqual(["Benvenuti", "Ciao a tutti"]);
  });
});

describe("Chi scrive", () => {
  it("accanto a ogni Messaggio ci sono nome abbreviato, Scuola ed eventuale personale", async () => {
    const p = await condiviso();
    await Promise.all([aderisce(gino, p), aderisce(gaia, p)]);
    await scriveNelVolta(bruno, await gruppoDi(p), "Benvenuti");
    await scrive(p, "Sono Gaia", { chi: gaia });
    await scrive(p, "Sono Gino");
    const { messaggi } = await legge(p);
    expect(messaggi.map(({ nome, scuola, personale, tu }: any) => ({ nome, scuola, personale, tu }))).toEqual([
      { nome: "Bruno D.", scuola: volta.id, personale: false, tu: false },
      { nome: "Gaia N.", scuola: galvani.id, personale: true, tu: false },
      { nome: "Gino B.", scuola: galvani.id, personale: false, tu: true },
    ]);
  });

  it("nel Volta chi viene da fuori ha il suo nome e la sua Scuola, intero solo per i Referenti", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    await scrive(p, "Ciao");
    const autore = (chi: string) => sql(volta, chi,
      "select f.nome, f.scuola, m.autore_id from messaggi m join aderenti_da_fuori() f on f.id = m.persona_id");
    expect(await autore(bruno)).toEqual([{ nome: "Gino B.", scuola: "Galvani", autore_id: null }]);
    expect(await autore(anna)).toEqual([{ nome: "Gino Bianchi", scuola: "Galvani", autore_id: null }]);
    expect(await autore(carla)).toEqual([]);
  });

  it("si chiedono solo i Messaggi dopo l'ultimo già letto", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    const k = await gruppoDi(p);
    const primo = await scriveNelVolta(bruno, k, "Uno");
    await scriveNelVolta(bruno, k, "Due");
    expect(testi(await legge(p, { dopo: primo }))).toEqual(["Due"]);
    expect(testi(await legge(p, { dopo: primo + 1 }))).toEqual([]);
  });
});

describe("La Scuola di chi scrive inoltra e basta", () => {
  it("dopo aver scritto e letto, nel suo database e nei log non c'è traccia dei Messaggi", async () => {
    const log = (["log", "info", "debug", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const p = await condiviso();
    await aderisce(gino, p);
    await scriveNelVolta(bruno, await gruppoDi(p), "Risposta-del-Volta-9f3");
    await scrive(p, "Segreto-di-Gino-7c1");
    await legge(p);
    // Anche con una risposta persa, e con l'altra Scuola spenta.
    rete.prossima(perdiRisposta);
    await scrive(p, "Perso-di-Gino-2b8");
    rete.spegni(volta);
    await scrive(p, "Spento-di-Gino-5d4");
    await legge(p);
    await galvani.svuotaCoda();

    const tabelle = await galvani.db.admin(`select format('%I.%I', table_schema, table_name) as t from information_schema.tables
      where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')`);
    expect(tabelle.length).toBeGreaterThan(20);
    const tutto = (await Promise.all(tabelle.map(({ t }) => galvani.db.admin(`select x::text as r from ${t} x`))))
      .flat().map((r) => r.r).join("\n");
    const scritto = log.flatMap((s) => s.mock.calls).map((c) => c.map(String).join(" ")).join("\n");
    for (const testo of ["Risposta-del-Volta", "Segreto-di-Gino", "Perso-di-Gino", "Spento-di-Gino"]) {
      expect(tutto).not.toContain(testo);
      expect(scritto).not.toContain(testo);
    }
    // Il Volta invece li conserva: il test cerca nel posto giusto.
    expect(await nelVolta(bruno)).toEqual(["Risposta-del-Volta-9f3", "Segreto-di-Gino-7c1", "Perso-di-Gino-2b8"]);
  });
});

describe("Chi partecipa: le regole di sempre", () => {
  const privataDi = async (r: string, chi: string) => (await sql(volta, anna, `select k.id from conversazioni k
    join adesioni ad on ad.id = k.adesione_id join aderenti_da_fuori() f on f.id = ad.persona_id
    where ad.annuncio_id = $1 and f.nome like $2`, r, `${chi}%`))[0].id;

  it("chi si offre per una Richiesta parla in privato con l'Autore; gli altri che si offrono non leggono", async () => {
    const r = await condiviso("esperto");
    await Promise.all([aderisce(gino, r), aderisce(gaia, r)]);
    await scriveNelVolta(bruno, await privataDi(r, "Gino"), "Per Gino");
    await scrive(r, "Da Gino");
    expect(testi(await legge(r))).toEqual(["Per Gino", "Da Gino"]);
    expect(testi(await legge(r, { chi: gaia }))).toEqual([]);
    // Il gruppo c'è solo per una Richiesta collegata.
    expect(await legge(r, { gruppo: true })).toEqual({ esito: "non_disponibile" });
  });

  it("chi si offre come esperto per una Proposta entra nel gruppo; chi offre materiale no", async () => {
    const p = await condiviso();
    const [esperto, materiale] = [await condiviso("esperto", p), await condiviso("materiale", p)];
    await Promise.all([aderisce(gino, esperto), aderisce(gaia, materiale)]);
    await scriveNelVolta(bruno, await gruppoDi(p), "Al gruppo");
    expect(testi(await legge(esperto, { gruppo: true }))).toEqual(["Al gruppo"]);
    expect(await scrive(esperto, "Ci sono", { gruppo: true })).toMatchObject({ esito: "ok" });
    expect(await legge(materiale, { chi: gaia, gruppo: true })).toEqual({ esito: "non_disponibile" });
    expect(await scrive(materiale, "Anch'io", { chi: gaia, gruppo: true })).toEqual({ esito: "non_disponibile" });
    expect(await nelVolta(bruno)).toEqual(["Al gruppo", "Ci sono"]);
  });

  it("senza Adesione non si legge e non si scrive", async () => {
    const p = await condiviso();
    expect(await legge(p)).toEqual({ esito: "non_disponibile" });
    expect(await scrive(p, "Ciao")).toEqual({ esito: "non_disponibile" });
    expect(rete.traffico.filter((t) => t.operazione === "messaggi" || t.operazione === "scrivi")).toEqual([]);
  });

  it("un Annuncio Nascosto, o non più Condiviso, non si legge da fuori", async () => {
    const [p, q] = [await condiviso(), await condiviso()];
    await Promise.all([aderisce(gino, p), aderisce(gino, q)]);
    await sql(volta, anna, "select nascondi_annuncio($1, true)", p);
    await sql(volta, bruno, "select interrompi_condivisione($1)", q);
    for (const a of [p, q]) {
      expect(await legge(a)).toEqual({ esito: "non_disponibile" });
      expect(await scrive(a, "Ciao")).toEqual({ esito: "non_disponibile" });
    }
  });
});

describe("Quando finisce", () => {
  it("tolta l'Adesione da un Referente che ospita, l'accesso finisce subito", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    const [{ id }] = await sql(volta, anna, "select id from adesioni where persona_id is not null");
    await sql(volta, anna, "select togli_adesione_da_fuori($1)", id);
    expect(await legge(p)).toEqual({ esito: "non_disponibile" });
    expect(await scrive(p, "Ciao")).toEqual({ esito: "non_disponibile" });
  });

  it("tolta l'Adesione dallo studente, l'accesso finisce subito; i suoi Messaggi diventano Utente rimosso", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    await scrive(p, "Ciao");
    const [{ id }] = await sql(galvani, gino, "select id from adesioni_altrove");
    await sql(galvani, gino, "select togli_adesione_altrove($1)", id);
    expect(await legge(p)).toEqual({ esito: "non_disponibile" });
    await galvani.svuotaCoda();
    expect(await sql(volta, bruno, "select testo, persona_id from messaggi")).toEqual([{ testo: "Ciao", persona_id: null }]);
  });

  it("chiuso l'Annuncio, si rilegge senza scrivere per 30 giorni", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    await scrive(p, "Prima");
    await sql(volta, bruno, "select concludi_proposta($1, 'Fatto')", p);
    expect(await legge(p)).toMatchObject({ esito: "ok", scrivere: false });
    expect(await scrive(p, "Dopo")).toEqual({ esito: "sola_lettura" });
    rete.avanza({ giorni: 29 });
    await rete.leggiElenco();
    expect(testi(await legge(p))).toEqual(["Prima"]);
    rete.avanza({ giorni: 2 });
    await rete.leggiElenco();
    expect(await legge(p)).toEqual({ esito: "non_disponibile" });
  });

  it("chi ha scritto nel gruppo da una Richiesta diventa Utente di 30 giorni dopo la chiusura, non prima", async () => {
    const p = await condiviso(), r = await condiviso("esperto", p);
    await aderisce(gino, r);
    await scrive(r, "Ciao", { gruppo: true });
    const nome = async () => (await sql(volta, anna,
      "select f.nome, f.scuola from messaggi m join aderenti_da_fuori() f on f.id = m.persona_id")).map((r) => r.nome);
    const giorni = async (n: number) => {
      rete.avanza({ giorni: n });
      await rete.leggiElenco();
      await volta.lavoro("federazione-scadenze-adesioni");
    };
    await sql(volta, bruno, "select segna_soddisfatta($1)", r);
    await giorni(40);
    expect(await nome()).toEqual(["Gino Bianchi"]);
    await sql(volta, bruno, "select concludi_proposta($1, 'Fatto')", p);
    await giorni(29);
    expect(await nome()).toEqual(["Gino Bianchi"]);
    await giorni(2);
    expect(await nome()).toEqual([null]);
  });

  it("chi elimina l'account diventa Utente rimosso anche nei Messaggi", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    await scrive(p, "Ciao");
    await galvani.db.admin("delete from auth.users where id = $1", [gino]);
    await galvani.svuotaCoda();
    expect(await sql(volta, bruno, "select testo, autore_id, persona_id from messaggi"))
      .toEqual([{ testo: "Ciao", autore_id: null, persona_id: null }]);
    expect(await volta.db.admin("select * from persone_altre_scuole")).toEqual([]);
    expect((await legge(p, { chi: gaia })).esito).toBe("non_disponibile");
  });
});

describe("Se qualcosa non va", () => {
  it("con l'altra Scuola spenta il Messaggio non parte e non resta in coda", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    rete.spegni(volta);
    expect(await scrive(p, "Ciao")).toEqual({ esito: "non_raggiungibile" });
    expect(await legge(p)).toEqual({ esito: "non_raggiungibile" });
    rete.accendi(volta);
    await galvani.svuotaCoda();
    expect(await nelVolta(bruno)).toEqual([]);
  });

  it("se la risposta si perde, riprovare con lo stesso invio non raddoppia il Messaggio", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    const invio = crypto.randomUUID();
    rete.prossima(perdiRisposta);
    expect(await scrive(p, "Ciao", { invio })).toEqual({ esito: "non_raggiungibile" });
    const r = await scrive(p, "Ciao", { invio });
    expect(r).toMatchObject({ esito: "ok" });
    expect(await nelVolta(bruno)).toEqual(["Ciao"]);
    expect((await legge(p)).messaggi.map((m: any) => m.id)).toEqual([r.id]);
  });

  it("se la richiesta si perde, riprovare lo scrive una volta", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    const invio = crypto.randomUUID();
    rete.prossima(perdi);
    expect(await scrive(p, "Ciao", { invio })).toEqual({ esito: "non_raggiungibile" });
    expect(await scrive(p, "Ciao", { invio })).toMatchObject({ esito: "ok" });
    expect(await nelVolta(bruno)).toEqual(["Ciao"]);
  });

  it("un Messaggio vuoto o troppo lungo non si scrive", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    expect(await scrive(p, "  \n ")).toEqual({ esito: "non_valido" });
    expect(await scrive(p, "x".repeat(2001))).toEqual({ esito: "non_valido" });
    expect(await scrive(p, "a\0b")).toEqual({ esito: "non_valido" });
    expect(await nelVolta(bruno)).toEqual([]);
  });
});

describe("Moderazione", () => {
  it("un Referente che ospita Nasconde un Messaggio arrivato da fuori come uno interno", async () => {
    const p = await condiviso();
    await Promise.all([aderisce(gino, p), aderisce(gaia, p)]);
    const { id } = await scrive(p, "Brutto");
    const letti = (await legge(p, { chi: gaia })).messaggi.at(-1).id;
    await sql(volta, anna, "select nascondi_messaggio($1, true)", id);
    // Nel Volta: come un Messaggio interno.
    expect(await nelVolta(bruno)).toEqual([]);
    expect(await nelVolta(anna)).toEqual(["Brutto"]);
    // Fuori: chi l'ha scritto lo vede Nascosto, gli altri non lo ricevono e sanno di toglierlo.
    expect((await legge(p)).messaggi).toMatchObject([{ testo: "Brutto", nascosto: true, tu: true }]);
    expect(await legge(p, { chi: gaia })).toMatchObject({ messaggi: [], nascosti: [] });
    expect(await legge(p, { chi: gaia, dopo: letti })).toMatchObject({ messaggi: [], nascosti: [id] });
    await sql(volta, anna, "select nascondi_messaggio($1, false)", id);
    expect(testi(await legge(p, { chi: gaia }))).toEqual(["Brutto"]);
  });
});

describe("Ogni Scuola agisce solo per i propri Membri", () => {
  it("un'altra Scuola che conosce l'identificativo non legge e non scrive", async () => {
    const tre = await creaRete("Volta", "Galvani", "Fermi");
    const [v, g, f] = tre.scuole;
    const [autore, ref, gianni] = await Promise.all([v.utente("Bruno"), v.referente("Anna"), g.utente("Gianni"), g.referente("Greta")]);
    const [{ id: p }] = await v.db.as(autore, (q) => q("insert into annunci (tipo, titolo, autore_id) values ('proposta', 'Orto', $1) returning id", [autore]));
    await v.db.as(autore, (q) => q("select chiedi_condivisione($1)", [p]));
    await v.db.as(ref, (q) => q("select approva_condivisione(id) from condivisioni where annuncio_id = $1", [p]));
    await g.lavoro("federazione-copie");
    expect((await g.chiede(gianni, "aderisci_altrove", { scuola: v.id, annuncio: p })).esito).toBe("ok");
    const [{ persona }] = await g.db.admin("select persona from adesioni_altrove");
    const dove = { annuncio: p, persona, gruppo: false };
    expect(await chiamaScuola(f.server, v.id, "messaggi", { ...dove, dopo: 0 })).toBeNull();
    expect(await chiamaScuola(f.server, v.id, "scrivi", { ...dove, invio: crypto.randomUUID(), testo: "Falso" }))
      .toEqual({ esito: "non_disponibile" });
    expect(await chiamaScuola(g.server, v.id, "messaggi", { ...dove, dopo: 0 })).toMatchObject({ scrivere: true });
  });

  it("un Utente non scrive a nome di chi viene da fuori e non chiama le funzioni del server", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    const k = await gruppoDi(p);
    const [{ id: persona }] = await volta.db.admin("select id from persone_altre_scuole");
    for (const chi of [anna, bruno]) for (const testo of [
      `insert into messaggi (conversazione_id, persona_id, testo) values ('${k}', ${persona}, 'Falso')`,
      `select messaggi_per('${galvani.id}', '${p}', gen_random_uuid(), false, 0, now())`,
      `select scrivi_messaggio_da_fuori('${galvani.id}', '${p}', gen_random_uuid(), false, gen_random_uuid(), 'x', now())`,
    ]) await expect(sql(volta, chi, testo), testo).rejects.toThrow(/permission denied/);
    // Nemmeno uno studente del Galvani, dalla propria bacheca.
    await expect(galvani.chiede(gino, "conversazione_altrove", { scuola: volta.id, annuncio: p, gruppo: false, dopo: "x" }))
      .rejects.toThrow("non_valida");
  });
});
