// La lettura dell'elenco firmato dall'associazione: dal lavoro pianificato nel database
// fino a ciò che vede un Referente. Di simulato ci sono solo la rete e l'orologio.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type Elenco, type ScuolaInElenco, firmaElenco } from "../supabase/functions/_shared/elenco.ts";
import { creaChiavi } from "../supabase/functions/_shared/firma.ts";
import { gestisciLavori } from "../supabase/functions/_shared/lavori.ts";
import { createDb, type Db } from "./db";

const URL_ELENCO = "https://associazione.test/elenco.json";
const SEGRETO = "segreto-dei-lavori";

type Chiavi = Awaited<ReturnType<typeof creaChiavi>>;
let associazione: Chiavi, estranei: Chiavi;
let volta: ScuolaInElenco, galvani: ScuolaInElenco;
let db: Db; // uno per tutto il file: beforeEach lo riporta a prima di ogni lettura
let anna: string, bruno: string;
let pubblicato: string | null; // null = il sito dell'elenco non risponde
let adesso: Date;

beforeAll(async () => {
  [associazione, estranei] = await Promise.all([creaChiavi(), creaChiavi()]);
  const scuola = async (nome: string, indirizzo: string): Promise<ScuolaInElenco> =>
    ({ id: crypto.randomUUID(), nome, indirizzo, chiave: (await creaChiavi()).pubblica, stato: "ammessa", sospensioni: 0 });
  volta = await scuola("Liceo Volta", "https://volta.test");
  galvani = await scuola("Liceo Galvani", "https://galvani.test");
  db = await createDb();
  anna = await db.utente("Anna");
  bruno = await db.utente("Bruno");
  await db.primoReferente(anna);
});

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  await db.pg.exec("truncate elenco_federazione, scuole_federazione, vault.decrypted_secrets, net.http_request_queue cascade");
  adesso = new Date("2027-01-10T10:00:00Z");
  pubblicato = await firmato(1, [volta, galvani]);
});

const contenuto = (numero: number, scuole: ScuolaInElenco[]): Elenco => ({ numero, data: "2027-01-10T09:00:00.000Z", scuole });
const firmato = (numero: number, scuole: ScuolaInElenco[], chiavi = associazione) =>
  firmaElenco(contenuto(numero, scuole), chiavi.privata);

const chiama = (richiesta: Partial<{ segreto: string; corpo: string; method: string; url: string; chiave: string }> = {}) =>
  gestisciLavori(
    new Request("https://scuola.test/functions/v1/lavori", {
      method: richiesta.method ?? "POST",
      headers: { "x-segreto-lavori": richiesta.segreto ?? SEGRETO },
      body: richiesta.method === "GET" ? undefined : (richiesta.corpo ?? '{"lavoro":"elenco"}'),
    }),
    {
      db: db.server,
      adesso: () => adesso,
      fetch: async (url) => {
        if (pubblicato === null || String(url) !== URL_ELENCO) throw new TypeError("rete spenta");
        return new Response(pubblicato);
      },
      segretoLavori: SEGRETO,
      urlElenco: richiesta.url ?? URL_ELENCO,
      chiaveAssociazione: richiesta.chiave ?? associazione.pubblica,
      idScuola: volta.id,
      chiavePrivata: "",
    },
  );

const scuoleViste = (chi: string | null) =>
  db.as(chi, (q) => q("select nome, stato from scuole_federazione order by nome"));
const ultimaLettura = async () => (await db.admin("select numero::int, letto_il from elenco_federazione"))[0];

const TUTTE = [{ nome: "Liceo Galvani", stato: "ammessa" }, { nome: "Liceo Volta", stato: "ammessa" }];

describe("Un elenco valido", () => {
  it("dopo la lettura tutti i Membri vedono le Scuole della Federazione", async () => {
    const r = await chiama();
    expect([r.status, await r.text()]).toEqual([204, ""]);
    expect(await scuoleViste(anna)).toEqual(TUTTE);
    expect(await scuoleViste(bruno)).toEqual(TUTTE);
    await expect(scuoleViste(null)).rejects.toThrow(/permission denied/);
  });

  it("uno più recente sostituisce il precedente: nomi, sospensioni e Scuole tolte", async () => {
    await chiama();
    pubblicato = await firmato(2, [{ ...volta, nome: "Liceo Alessandro Volta", stato: "sospesa", sospensioni: 1 }]);
    expect((await chiama()).status).toBe(204);
    expect(await scuoleViste(anna)).toEqual([{ nome: "Liceo Alessandro Volta", stato: "sospesa" }]);
    // Che una Scuola è Sospesa lo sanno solo i Referenti.
    expect(await scuoleViste(bruno)).toEqual([]);
  });

  it("rileggere lo stesso non cambia niente, ma aggiorna il momento della lettura", async () => {
    await chiama();
    adesso = new Date("2027-01-10T10:10:00Z");
    expect((await chiama()).status).toBe(204);
    expect(await scuoleViste(anna)).toEqual(TUTTE);
    expect(await ultimaLettura()).toEqual({ numero: 1, letto_il: adesso });
  });

  it("due letture insieme non si disturbano", async () => {
    const risposte = await Promise.all([chiama(), chiama()]);
    expect(risposte.map((r) => r.status)).toEqual([204, 204]);
    expect(await scuoleViste(anna)).toEqual(TUTTE);
  });
});

describe("Un elenco da rifiutare: resta il precedente", () => {
  const alterato = async () => {
    const busta = JSON.parse(await firmato(6, [volta, galvani]));
    return JSON.stringify({ ...busta, elenco: busta.elenco.replace("Liceo Volta", "Liceo Falso") });
  };
  const casi: [string, () => Promise<string | null>][] = [
    ["non firmato", async () => JSON.stringify(contenuto(6, [volta]))],
    ["con la firma vuota", async () => JSON.stringify({ elenco: JSON.stringify(contenuto(6, [volta])), firma: "" })],
    ["firmato da altri", () => firmato(6, [volta], estranei)],
    ["alterato dopo la firma", alterato],
    ["più vecchio", () => firmato(4, [volta])],
    ["diverso ma con lo stesso numero", () => firmato(5, [volta])],
    ["firmato ma con un indirizzo non https", () => firmato(6, [{ ...volta, indirizzo: "http://volta.test" }])],
    ["firmato ma con la stessa Scuola due volte", () => firmato(6, [volta, volta])],
    ["firmato ma con una Scuola Sospesa senza sospensioni", () => firmato(6, [{ ...volta, stato: "sospesa" }])],
    ["firmato ma senza il numero di sospensioni", () => firmato(6, [{ ...volta, sospensioni: undefined! }])],
    ["che non è JSON", async () => "<h1>Pagina non trovata</h1>"],
    ["irraggiungibile", async () => null],
  ];
  it.each(casi)("%s", async (_, prepara) => {
    pubblicato = await firmato(5, [volta, galvani]);
    await chiama();
    const letto = await ultimaLettura();
    pubblicato = await prepara();
    adesso = new Date("2027-01-10T10:10:00Z");
    const r = await chiama();
    expect([r.status, await r.text()]).toEqual([500, ""]);
    expect(await scuoleViste(anna)).toEqual(TUTTE);
    expect(await ultimaLettura()).toEqual(letto);
  });
});

describe("Chi può far partire la lettura", () => {
  it("solo chi conosce il segreto dei lavori", async () => {
    expect((await chiama({ segreto: "sbagliato" })).status).toBe(401);
    expect((await chiama({ segreto: "" })).status).toBe(401);
    expect(await scuoleViste(anna)).toEqual([]);
  });

  it("accetta solo POST e solo lavori che esistono", async () => {
    expect((await chiama({ method: "GET" })).status).toBe(405);
    for (const corpo of ['{"lavoro":"altro"}', "{}", "null", "non JSON"])
      expect((await chiama({ corpo })).status).toBe(400);
  });

  it("nessun client può scrivere l'elenco, nemmeno un Referente", async () => {
    for (const testo of [
      "select salva_elenco('{}', null, now())",
      "select chiama_lavoro('elenco')",
      "select pianifica_lavori()",
      "insert into scuole_federazione (id, nome, indirizzo, chiave, stato) values (gen_random_uuid(), 'x', 'x', 'x', 'ammessa')",
      "update elenco_federazione set numero = 0",
    ])
      await expect(db.as(anna, (q) => q(testo))).rejects.toThrow(/permission denied/);
  });
});

describe("Il lavoro pianificato nel database", () => {
  const esegui = async () => {
    const [lavoro] = await db.admin("select schedule, command from cron.job where jobname = 'federazione-elenco'");
    await db.pg.exec(lavoro.command);
    return lavoro.schedule;
  };
  const richieste = () => db.admin("select url, headers, body from net.http_request_queue");

  it("ogni 10 minuti chiede al server di leggere l'elenco", async () => {
    await db.admin(`insert into vault.decrypted_secrets values
      ('lavori_url', 'https://scuola.test/functions/v1/lavori'), ('lavori_segreto', $1)`, [SEGRETO]);
    expect(await esegui()).toBe("*/10 * * * *");
    const [r] = await richieste();
    expect(r.url).toBe("https://scuola.test/functions/v1/lavori");
    expect((await chiama({ segreto: r.headers["x-segreto-lavori"], corpo: JSON.stringify(r.body) })).status).toBe(204);
    expect(await scuoleViste(anna)).toEqual(TUTTE);
  });

  it("pianificarlo di nuovo non lo raddoppia", async () => {
    const prima = await db.admin("select * from cron.job order by jobname");
    await db.admin("select pianifica_lavori()");
    expect(await db.admin("select * from cron.job order by jobname")).toEqual(prima);
  });

  it("in una Scuola senza Federazione non chiama nessuno e non dà errore", async () => {
    await esegui();
    expect(await richieste()).toEqual([]);
    expect(await scuoleViste(anna)).toEqual([]);
  });

  it("se sul server manca la configurazione, la lettura non riesce e lo dice nei log", async () => {
    expect((await chiama({ url: "" })).status).toBe(500);
    expect((await chiama({ chiave: "" })).status).toBe(500);
    expect(console.error).toHaveBeenCalledWith("Lavoro elenco: Federazione non configurata");
  });
});

it("nei log finiscono solo messaggi nostri, mai il testo di un errore imprevisto", async () => {
  pubblicato = null;
  await chiama();
  expect(console.error).toHaveBeenLastCalledWith("Lavoro elenco: Elenco non raggiungibile");
  pubblicato = await firmato(1, [volta]);
  vi.spyOn(db.server, "rpc").mockRejectedValue(new Error("riga con dati personali"));
  await chiama();
  expect(console.error).toHaveBeenLastCalledWith("Lavoro elenco: Errore imprevisto");
});
