// Quando un Annuncio Condiviso cambia, un segnale avvisa le altre Scuole.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chiamaScuola } from "../supabase/functions/_shared/richieste.ts";
import { type Rete, type Scuola, creaRete } from "./rete";

let rete: Rete, volta: Scuola, galvani: Scuola;
let anna: string, bruno: string, gino: string;
// Anna è Referente del Volta e Bruno uno studente; Gino è uno studente del Galvani.

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  rete = await creaRete("Volta", "Galvani");
  [volta, galvani] = rete.scuole;
  [anna, bruno, gino] = await Promise.all([
    volta.referente("Anna", "Verdi"), volta.utente("Bruno", "De Luca"), galvani.utente("Gino", "Bianchi"), galvani.referente("Gaia", "Neri"),
  ]);
});

const sql = (chi: string, testo: string, ...args: unknown[]) => volta.db.as(chi, (q) => q(testo, args));
async function pubblica(titolo = "Orto", tipo = "proposta", proposta: string | null = null): Promise<string> {
  const [a] = await sql(bruno, "insert into annunci (tipo, titolo, autore_id, proposta_id) values ($1, $2, $3, $4) returning id",
    tipo, titolo, bruno, proposta);
  return a.id;
}
async function condiviso(...dati: Parameters<typeof pubblica>): Promise<string> {
  const id = await pubblica(...dati);
  await sql(bruno, "select chiedi_condivisione($1)", id);
  await sql(anna, "select approva_condivisione(id) from condivisioni where annuncio_id = $1", id);
  return id;
}
const copie = () => galvani.db.as(gino, (q) => q("select titolo, luogo, quando, autore, personale, adesioni from copie order by titolo"));
const titoli = async () => (await copie()).map((c) => c.titolo);

/** Le richieste di un tipo partite finora da una Scuola. */
const partite = (da: Scuola, operazione: string) =>
  rete.traffico.filter((t) => t.da === da.nome && t.stato === null && t.operazione === operazione).length;
const segnali = () => partite(volta, "segnale");
const scaricamenti = () => partite(galvani, "annunci_condivisi");

/** Ciò che parte subito dopo un'azione: il segnale del Volta, poi lo scaricamento del Galvani. */
async function subito() {
  await volta.svuotaCoda();
  await galvani.svuotaCoda();
}
/** Passa un minuto, e in ogni Scuola parte il lavoro che riprende ciò che era rimasto indietro. */
async function unMinuto() {
  rete.avanza({ minuti: 1 });
  await volta.lavoro("federazione-segnali");
  await galvani.lavoro("federazione-segnali");
}
/** Le Copie sono aggiornate e non c'è più niente in attesa, come dopo un'ora tranquilla. */
async function tranquillo() {
  await subito();
  await unMinuto();
  rete.avanza({ ore: 1 });
  rete.traffico.length = 0;
}

describe("Un cambiamento arriva subito alle altre Scuole", () => {
  const casi: [string, (orto: string) => Promise<unknown>, object[]][] = [
    ["Luogo e Quando", (orto) => sql(bruno, "select modifica_luogo_quando($1, 'Aula 3', 'martedì')", orto), [{ luogo: "Aula 3", quando: "martedì" }]],
    ["Nascondere", (orto) => sql(anna, "select nascondi_annuncio($1, true)", orto), []],
    ["ritirare", (orto) => sql(bruno, "select ritira_annuncio($1)", orto), []],
    ["concludere", (orto) => sql(bruno, "select concludi_proposta($1, 'Fatto')", orto), []],
    ["interrompere", (orto) => sql(bruno, "select interrompi_condivisione($1)", orto), []],
    ["condividere un altro Annuncio", () => condiviso("Serra"), [{ titolo: "Orto" }, { titolo: "Serra" }]],
    ["una nuova Adesione", (orto) => sql(anna, "insert into adesioni (annuncio_id, utente_id) values ($1, $2)", orto, anna), [{ adesioni: 2 }]],
    ["il nome dell'Autore", () => sql(bruno, "update profili set nome = 'Brando' where id = $1", bruno), [{ autore: "Brando D." }]],
    ["l'iniziale del cognome", () => sql(bruno, "update profili set cognome = 'Rossi' where id = $1", bruno), [{ autore: "Bruno R." }]],
    ["l'Autore diventa Personale", () => sql(anna, "select imposta_personale($1, true)", bruno), [{ personale: true }]],
    ["l'Autore elimina l'account", () => sql(bruno, "select elimina_account()"), []],
  ];
  it.each(casi)("%s", async (_, azione, attese) => {
    const orto = await condiviso();
    await tranquillo();
    expect(await titoli()).toEqual(["Orto"]);
    await azione(orto);
    await subito();
    const viste = await copie();
    expect(viste).toHaveLength(attese.length);
    expect(viste).toMatchObject(attese);
    expect([segnali(), scaricamenti()]).toEqual([1, 1]);
  });

  it("togliere un'Adesione", async () => {
    const orto = await condiviso();
    await sql(anna, "insert into adesioni (annuncio_id, utente_id) values ($1, $2)", orto, anna);
    await tranquillo();
    await sql(anna, "delete from adesioni where annuncio_id = $1 and utente_id = $2", orto, anna);
    await subito();
    expect(await copie()).toMatchObject([{ adesioni: 1 }]);
  });

  it("un'Adesione da un'altra Scuola, data e poi tolta da un Referente", async () => {
    const orto = await condiviso();
    await tranquillo();
    expect(await galvani.chiede(gino, "aderisci_altrove", { scuola: volta.id, annuncio: orto })).toEqual({ esito: "ok" });
    await subito();
    expect(await copie()).toMatchObject([{ adesioni: 2 }]);
    rete.avanza({ ore: 1 });
    await sql(anna, "select togli_adesione_da_fuori(id) from adesioni where annuncio_id = $1 and persona_id is not null", orto);
    await subito();
    expect(await copie()).toMatchObject([{ adesioni: 1 }]);
    expect([segnali(), scaricamenti()]).toEqual([2, 2]);
  });

  it("un'Adesione da un'altra Scuola, tolta su richiesta del server di quella", async () => {
    const orto = await condiviso();
    await tranquillo();
    await galvani.chiede(gino, "aderisci_altrove", { scuola: volta.id, annuncio: orto });
    await subito();
    rete.avanza({ ore: 1 });
    const [{ persona }] = await galvani.db.admin("select persona from adesioni_altrove");
    await chiamaScuola(galvani.server, volta.id, "togli_adesione", { annuncio: orto, persona });
    await subito();
    expect(await copie()).toMatchObject([{ adesioni: 1 }]);
    expect([segnali(), scaricamenti()]).toEqual([2, 2]);
  });

  it("la Scuola resta senza Referenti, poi ne ha di nuovo uno", async () => {
    await condiviso();
    const [carla, dario] = await Promise.all([volta.utente("Carla"), volta.utente("Dario")]);
    await tranquillo();
    await sql(anna, "select elimina_account()");
    await subito();
    expect(await titoli()).toEqual([]);
    rete.avanza({ ore: 1 });
    await volta.db.primoReferente(carla);
    await subito();
    expect(await titoli()).toEqual(["Orto"]);
    expect(segnali()).toBe(2);
    // Il secondo Referente non cambia niente per le altre Scuole.
    rete.avanza({ ore: 1 });
    await volta.db.primoReferente(dario);
    await sql(carla, "select elimina_account()");
    await subito();
    await unMinuto();
    expect(segnali()).toBe(2);
  });
});

describe("Il segnale", () => {
  it("non contiene niente, e chi lo riceve risponde prima di scaricare", async () => {
    const orto = await condiviso();
    await tranquillo();
    await sql(bruno, "select modifica_luogo_quando($1, 'Aula 3', null)", orto);
    expect(await volta.svuotaCoda()).toEqual([204]);
    expect(rete.traffico.map((t) => [t.da, t.operazione, t.stato, t.contenuto])).toEqual([
      ["Volta", "segnale", null, null],
      ["Galvani", "segnale", 200, { risposta: null }],
    ]);
    for (const vietato of [orto, "Orto", "Aula 3", "Bruno", bruno]) expect(rete.uscito(volta)).not.toContain(vietato);
    expect(await copie()).toMatchObject([{ luogo: null }]);
    await galvani.svuotaCoda();
    expect(await copie()).toMatchObject([{ luogo: "Aula 3" }]);
  });

  it("non parte per ciò che le altre Scuole non vedono", async () => {
    const orto = await condiviso();
    await tranquillo();
    const interna = await pubblica("Interna");
    await sql(anna, "insert into adesioni (annuncio_id, utente_id) values ($1, $2)", interna, anna);
    await sql(bruno, "select modifica_luogo_quando($1, 'Aula 3', null)", interna);
    await sql(bruno, "select chiedi_condivisione($1)", interna);
    await sql(anna, "select rifiuta_condivisione(id, 'No') from condivisioni where annuncio_id = $1", interna);
    await sql(anna, "select nascondi_annuncio($1, true)", interna);
    await sql(bruno, "select ritira_annuncio($1)", interna);
    // Sul Condiviso: un Messaggio, gli stessi Luogo e Quando, un cognome con la stessa iniziale.
    await sql(bruno, "insert into messaggi (conversazione_id, testo) select id, 'Ciao' from conversazioni where proposta_id = $1", orto);
    await sql(bruno, "select modifica_luogo_quando($1, null, ' ')", orto);
    await sql(bruno, "update profili set cognome = 'Donati' where id = $1", bruno);
    // Anna non è Autore di nessun Condiviso.
    await sql(anna, "update profili set nome = 'Annalisa' where id = $1", anna);
    await subito();
    await unMinuto();
    expect(rete.traffico).toEqual([]);
  });

  it("arriva alle altre Scuole anche se una è spenta", async () => {
    const tre = await creaRete("Spenta", "Volta", "Galvani");
    [, volta, galvani] = tre.scuole;
    [anna, bruno, gino] = await Promise.all([volta.referente("Anna"), volta.utente("Bruno"), galvani.utente("Gino")]);
    tre.spegni(tre.scuole[0]);
    await condiviso();
    await subito();
    expect(await titoli()).toEqual(["Orto"]);
  });
});

describe("Molti cambiamenti insieme", () => {
  it("in una transazione sola fanno partire un segnale solo", async () => {
    const orto = await condiviso();
    await condiviso("Semi", "materiale", orto);
    await tranquillo();
    expect(await titoli()).toEqual(["Orto", "Semi"]);
    await sql(bruno, "select ritira_annuncio($1)", orto); // chiude anche la Richiesta
    await subito();
    await unMinuto();
    expect([segnali(), scaricamenti()]).toEqual([1, 1]);
    expect(await titoli()).toEqual([]);
  });

  it("uno dopo l'altro: il primo arriva subito, gli altri raggruppati entro un minuto, compreso l'ultimo", async () => {
    const orto = await condiviso();
    await tranquillo();
    for (let i = 1; i <= 10; i++) {
      await sql(bruno, "select modifica_luogo_quando($1, $2, null)", orto, `Aula ${i}`);
      await subito();
      rete.avanza({ secondi: 2 });
    }
    expect([segnali(), scaricamenti()]).toEqual([1, 1]);
    expect(await copie()).toMatchObject([{ luogo: "Aula 1" }]);
    await unMinuto();
    expect(await copie()).toMatchObject([{ luogo: "Aula 10" }]);
    await unMinuto();
    expect([segnali(), scaricamenti()]).toEqual([2, 2]);
  });

  it("un cambiamento mentre il segnale parte, o mentre l'altra Scuola scarica, non si perde", async () => {
    const orto = await condiviso();
    await tranquillo();
    const luogo = (l: string) => sql(bruno, "select modifica_luogo_quando($1, $2, null)", orto, l);
    await luogo("Aula 1");
    // L'altra Scuola ha già letto l'elenco di prima quando Luogo cambia di nuovo.
    rete.prossima(async (r, consegna) => consegna(r));
    rete.prossima(async (r, consegna) => {
      const risposta = await consegna(r);
      await luogo("Aula 2");
      await volta.svuotaCoda();
      return risposta;
    });
    await subito();
    expect(await copie()).toMatchObject([{ luogo: "Aula 1" }]);
    await unMinuto();
    expect(await copie()).toMatchObject([{ luogo: "Aula 2" }]);

    rete.avanza({ ore: 1 });
    await luogo("Aula 3");
    rete.prossima(async (r, consegna) => { await luogo("Aula 4"); return consegna(r); });
    await subito();
    await luogo("Aula 5");
    await unMinuto();
    expect(await copie()).toMatchObject([{ luogo: "Aula 5" }]);
  });

  it("una Scuola che manda segnali senza fine fa scaricare al massimo due volte al minuto", async () => {
    await tranquillo();
    for (let minuto = 0; minuto < 5; minuto++) {
      for (let i = 0; i < 12; i++) {
        await chiamaScuola(volta.server, galvani.id, "segnale", { scuola: galvani.id });
        await galvani.svuotaCoda();
        rete.avanza({ secondi: 5 });
      }
      await galvani.lavoro("federazione-segnali");
    }
    expect(scaricamenti()).toBeGreaterThanOrEqual(5);
    expect(scaricamenti()).toBeLessThanOrEqual(10);
    // Quando smette, smettono anche gli scaricamenti.
    await unMinuto();
    rete.traffico.length = 0;
    await unMinuto();
    expect(scaricamenti()).toBe(0);
  });
});
