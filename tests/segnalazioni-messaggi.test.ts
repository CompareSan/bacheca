// Segnalare un Messaggio scambiato tra Scuole diverse.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chiamaScuola } from "../supabase/functions/_shared/richieste.ts";
import { type Rete, type Scuola, creaRete } from "./rete";

let rete: Rete, volta: Scuola, galvani: Scuola;
let anna: string, bruno: string, carla: string, gino: string, gaia: string, guido: string;
// Il Volta ospita la Proposta di Bruno; Anna è sua Referente, Carla una studentessa.
// Gino e Guido sono studenti del Galvani, Gaia una sua Referente.

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  rete = await creaRete("Volta", "Galvani");
  [volta, galvani] = rete.scuole;
  [anna, bruno, carla, gino, gaia, guido] = await Promise.all([
    volta.referente("Anna", "Verdi"), volta.utente("Bruno", "De Luca"), volta.utente("Carla", "Rossi"),
    galvani.utente("Gino", "Bianchi"), galvani.referente("Gaia", "Neri"), galvani.utente("Guido", "Sala"),
  ]);
});

const sql = (scuola: Scuola, chi: string, testo: string, ...args: unknown[]) => scuola.db.as(chi, (q) => q(testo, args));
async function condiviso(tipo = "proposta"): Promise<string> {
  const [{ id }] = await sql(volta, bruno,
    "insert into annunci (tipo, titolo, autore_id) values ($1, 'Robotica', $2) returning id", tipo, bruno);
  await sql(volta, bruno, "select chiedi_condivisione($1)", id);
  await sql(volta, anna, "select approva_condivisione(id) from condivisioni where annuncio_id = $1", id);
  await galvani.lavoro("federazione-copie");
  return id;
}
async function aderisce(chi: string, annuncio: string) {
  expect((await galvani.chiede(chi, "aderisci_altrove", { scuola: volta.id, annuncio })).esito).toBe("ok");
}
const gruppoDi = async (p: string) => (await sql(volta, bruno, "select id from conversazioni where proposta_id = $1", p))[0].id;
const scriveNelVolta = async (chi: string, conversazione: string, testo: string) =>
  (await sql(volta, chi, "insert into messaggi (conversazione_id, autore_id, testo) values ($1, $2, $3) returning id",
    conversazione, chi, testo))[0].id as number;
const scriveDaFuori = async (annuncio: string, testo: string, chi = gino) =>
  (await galvani.chiede(chi, "scrivi_altrove", { scuola: volta.id, annuncio, gruppo: false, invio: crypto.randomUUID(), testo })).id as number;
const segnalaDaFuori = (chi: string, annuncio: string, messaggio: number, motivo = "Mi ha insultato") =>
  sql(galvani, chi, "select segnala_messaggio_altrove($1, $2, false, $3, $4)", volta.id, annuncio, messaggio, motivo);
const segnalazioni = (scuola: Scuola, chi: string) => sql(scuola, chi,
  "select oggetto, testo, motivo, segnalante, autore_id, autore, autore_scuola, invio_stato from segnalazioni order by id");

describe("Segnalare un Messaggio letto da un'altra Scuola", () => {
  it("lo controlla e lo conserva la Scuola che ospita; la propria conserva solo quello segnalato", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    const k = await gruppoDi(p);
    await scriveNelVolta(bruno, k, "Benvenuti-a1");
    const brutto = await scriveNelVolta(bruno, k, "Insulto-b2");
    await scriveNelVolta(bruno, k, "Altro-c3");
    await segnalaDaFuori(gino, p, brutto);
    await galvani.svuotaCoda();

    expect(await segnalazioni(volta, anna)).toEqual([expect.objectContaining({
      oggetto: "messaggio", testo: "Insulto-b2", motivo: "Mi ha insultato", segnalante: null, autore_id: bruno,
    })]);
    expect(await segnalazioni(galvani, gaia)).toEqual([expect.objectContaining({
      oggetto: "messaggio_altrove", testo: "Insulto-b2", motivo: "Mi ha insultato", segnalante: gino,
      autore: null, autore_scuola: volta.id, invio_stato: "mandata",
    })]);

    const tabelle = await galvani.db.admin(`select format('%I.%I', table_schema, table_name) as t from information_schema.tables
      where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')`);
    const tutto = (await Promise.all(tabelle.map(({ t }) => galvani.db.admin(`select x::text as r from ${t} x`))))
      .flat().map((r) => r.r).join("\n");
    expect(tutto).toContain("Insulto-b2");
    expect(tutto).not.toContain("Benvenuti-a1");
    expect(tutto).not.toContain("Altro-c3");
    expect(rete.uscito(galvani)).not.toContain(gino);
  });

  it("un Messaggio che chi segnala non può leggere è rifiutato dalla Scuola che lo ospita", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    const k = await gruppoDi(p);
    const nascosto = await scriveNelVolta(bruno, k, "Nascosto");
    await sql(volta, anna, "select nascondi_messaggio($1, true)", nascosto);
    // Una Conversazione a cui il Galvani non partecipa.
    const altra = await condiviso();
    const fuori = await scriveNelVolta(bruno, await gruppoDi(altra), "Fuori");
    await segnalaDaFuori(gino, p, nascosto);
    await segnalaDaFuori(gino, p, fuori);
    await galvani.svuotaCoda();
    expect(await segnalazioni(volta, anna)).toEqual([]);
    expect(await segnalazioni(galvani, gaia)).toEqual([
      expect.objectContaining({ testo: null, invio_stato: "rifiutata" }),
      expect.objectContaining({ testo: null, invio_stato: "rifiutata" }),
    ]);
  });

  it("serve un'Adesione all'Annuncio della Conversazione", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    const m = await scriveNelVolta(bruno, await gruppoDi(p), "Ciao");
    await expect(segnalaDaFuori(guido, p, m)).rejects.toThrow("non si può segnalare");
  });

  it("con la Scuola che ospita spenta resta in attesa, e il Messaggio arriva quando risponde", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    const m = await scriveNelVolta(bruno, await gruppoDi(p), "Insulto");
    rete.spegni(volta);
    await segnalaDaFuori(gino, p, m);
    await galvani.svuotaCoda();
    expect(await segnalazioni(galvani, gaia)).toEqual([expect.objectContaining({ testo: null, invio_stato: "da_mandare" })]);
    rete.accendi(volta);
    rete.avanza({ minuti: 10 });
    await galvani.lavoro("federazione-segnalazioni");
    expect(await segnalazioni(galvani, gaia)).toEqual([expect.objectContaining({ testo: "Insulto", invio_stato: "mandata" })]);
  });

  it("la stessa Segnalazione ricevuta due volte è una, con lo stesso Messaggio", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    const m = await scriveNelVolta(bruno, await gruppoDi(p), "Insulto");
    const contenuto = { invio: crypto.randomUUID(), oggetto: "messaggio", annuncio: p, gruppo: false, messaggio: m, motivo: "No" };
    const prima = await chiamaScuola(galvani.server, volta.id, "segnalazione", contenuto);
    await sql(volta, anna, "select nascondi_messaggio($1, true)", m);
    expect(await chiamaScuola(galvani.server, volta.id, "segnalazione", contenuto)).toEqual(prima);
    expect(prima).toMatchObject({ esito: "ok", messaggio: { nome: "Bruno D.", scuola: volta.id, testo: "Insulto" } });
    expect(await segnalazioni(volta, anna)).toHaveLength(1);
  });
});

describe("Un Referente che legge la Conversazione privata di un Membro", () => {
  it("ne segnala un Messaggio come farebbe il Membro; gli altri Membri no", async () => {
    const r = await condiviso("esperto");
    await aderisce(gino, r);
    const [{ id: adesione }] = await sql(galvani, gaia, "select id from adesioni_altrove");
    const k = (await sql(volta, bruno, "select id from conversazioni where adesione_id is not null"))[0].id;
    const brutto = await scriveNelVolta(bruno, k, "Insulto");
    await expect(sql(galvani, guido, "select segnala_messaggio_membro($1, $2, 'No')", adesione, brutto))
      .rejects.toThrow("Solo un Referente");
    await sql(galvani, gaia, "select segnala_messaggio_membro($1, $2, 'Offensivo')", adesione, brutto);
    await galvani.svuotaCoda();
    expect(await segnalazioni(galvani, gaia)).toEqual([expect.objectContaining({
      oggetto: "messaggio_altrove", testo: "Insulto", segnalante: gaia, invio_stato: "mandata",
    })]);
    expect(await segnalazioni(volta, anna)).toEqual([expect.objectContaining({ oggetto: "messaggio", testo: "Insulto" })]);
  });
});

describe("Segnalare un Messaggio scritto da fuori, nella Scuola che lo ospita", () => {
  it("va anche alla Scuola di chi l'ha scritto, senza il nome di chi segnala", async () => {
    const r = await condiviso("esperto");
    await aderisce(gino, r);
    const m = await scriveDaFuori(r, "Insulto-da-fuori");
    await sql(volta, bruno, "select segnala_messaggio($1, 'Offensivo')", m);
    await volta.svuotaCoda();
    expect(await segnalazioni(volta, anna)).toEqual([expect.objectContaining({
      oggetto: "messaggio", testo: "Insulto-da-fuori", segnalante: bruno, autore: "Gino B.", autore_scuola: galvani.id,
      invio_stato: "mandata",
    })]);
    expect(await segnalazioni(galvani, gaia)).toEqual([expect.objectContaining({
      oggetto: "messaggio_altrove", testo: "Insulto-da-fuori", motivo: "Offensivo", segnalante: null,
      autore_id: gino, autore: null, autore_scuola: null,
    })]);
    // Bruno è anche l'Autore della Copia: si guarda solo ciò che riguarda la Segnalazione.
    const segnalazione = JSON.stringify(rete.traffico.filter((t) => t.operazione === "segnalazione"));
    expect(segnalazione).toContain("Offensivo");
    expect(segnalazione).not.toContain(bruno);
    expect(segnalazione).not.toContain("Bruno");
  });

  it("solo i Messaggi che si leggono e scritti da fuori", async () => {
    const r = await condiviso("esperto");
    await aderisce(gino, r);
    const m = await scriveDaFuori(r, "Privato");
    // Carla non partecipa alla Conversazione privata tra Bruno e Gino.
    await expect(sql(volta, carla, "select segnala_messaggio($1, 'No')", m)).rejects.toThrow("non si può segnalare");
    const p = await condiviso();
    const interno = await scriveNelVolta(bruno, await gruppoDi(p), "Interno");
    await expect(sql(volta, anna, "select segnala_messaggio($1, 'No')", interno)).rejects.toThrow("non si può segnalare");
  });

  it("un Messaggio ricevuto con un testo troppo lungo o un nome non valido è rifiutato", async () => {
    const manda = (messaggio: unknown) => chiamaScuola(volta.server, galvani.id, "segnalazione",
      { invio: crypto.randomUUID(), oggetto: "messaggio_tuo", annuncio: crypto.randomUUID(), motivo: "No", messaggio });
    const buono = { nome: "Gino B.", personale: false, testo: "Ciao", created_at: new Date().toISOString() };
    expect(await manda({ ...buono, testo: "x".repeat(2001) })).toEqual({ esito: "rifiutata" });
    expect(await manda({ ...buono, nome: "Gino Bianchi <b>" })).toEqual({ esito: "rifiutata" });
    expect(await manda({ ...buono, created_at: "ieri" })).toEqual({ esito: "rifiutata" });
    expect(await segnalazioni(galvani, gaia)).toEqual([]);
    expect(await manda(buono)).toEqual({ esito: "ok" });
    expect(await segnalazioni(galvani, gaia)).toHaveLength(1);
  });
});
