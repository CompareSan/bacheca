// Gli Annunci Condivisi di una Scuola arrivano alle altre come Copie.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Rete, type Scuola, creaRete, muta, perdi, rispondi } from "./rete";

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
    volta.referente("Anna", "Verdi"), volta.utente("Bruno", "De Luca"), galvani.utente("Gino", "Bianchi"),
  ]);
});

interface Dati { tipo?: string; titolo?: string; testo?: string; luogo?: string; quando?: string; proposta?: string }
const pubblica = async (chi: string, dati: Dati = {}): Promise<string> => {
  const { tipo = "proposta", titolo = "Robotica", testo = "", luogo = null, quando = null, proposta = null } = dati;
  const [r] = await volta.db.as(chi, (q) => q(
    "insert into annunci (tipo, titolo, testo, luogo, quando, autore_id, proposta_id) values ($1, $2, $3, $4, $5, $6, $7) returning id",
    [tipo, titolo, testo, luogo, quando, chi, proposta],
  ));
  return r.id;
};
const rpc = (chi: string, fn: string, ...args: unknown[]) =>
  volta.db.as(chi, (q) => q(`select ${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")})`, args));
/** Pubblica un Annuncio nel Volta, chiede di condividerlo e lo fa approvare ad Anna. */
async function condiviso(dati: Dati = {}, autore = bruno): Promise<string> {
  const id = await pubblica(autore, dati);
  await rpc(autore, "chiedi_condivisione", id);
  const [d] = await volta.db.as(anna, (q) => q("select id from condivisioni where annuncio_id = $1", [id]));
  await rpc(anna, "approva_condivisione", d.id);
  return id;
}

/** Le Copie come le legge l'app di un Membro, con il nome della Scuola. */
const viste = (scuola: Scuola, chi: string) => scuola.db.as(chi, (q) => q(
  `select s.nome as scuola, c.id, c.tipo, c.titolo, c.testo, c.luogo, c.quando, c.autore, c.personale, c.adesioni, c.proposta_id
   from copie c join scuole_federazione s on s.id = c.scuola_id order by c.titolo`));
const titoli = async () => (await viste(galvani, gino)).map((c) => c.titolo);
const aggiorna = (scuola = galvani) => scuola.lavoro("federazione-copie");

describe("Ciò che si vede delle altre Scuole", () => {
  it("ogni ora arrivano i Condivisi, con Autore abbreviato, Scuola e numero di Adesioni", async () => {
    const p = await condiviso({ titolo: "Orto", testo: "Seminiamo", luogo: "Cortile", quando: "lunedì" });
    const r = await condiviso({ tipo: "esperto", titolo: "Un agronomo", proposta: p }, anna);
    await volta.db.as(anna, (q) => q("insert into adesioni (annuncio_id, utente_id) values ($1, $2)", [p, anna]));
    await aggiorna();
    expect(await viste(galvani, gino)).toEqual([
      { scuola: "Volta", id: p, tipo: "proposta", titolo: "Orto", testo: "Seminiamo", luogo: "Cortile", quando: "lunedì",
        autore: "Bruno D.", personale: false, adesioni: 2, proposta_id: null },
      { scuola: "Volta", id: r, tipo: "esperto", titolo: "Un agronomo", testo: "", luogo: null, quando: null,
        autore: "Anna V.", personale: true, adesioni: 0, proposta_id: p },
    ]);
    const [lavoro] = await galvani.db.admin("select schedule from cron.job where jobname = 'federazione-copie'");
    expect(lavoro.schedule).toBe("5 * * * *");
  });
});

describe("Ciò che esce da una Scuola", () => {
  it("solo i campi previsti: né email, né cognomi interi, né identificativi degli account", async () => {
    const p = await condiviso({ titolo: "Orto", testo: "Seminiamo", luogo: "Cortile", quando: "lunedì" });
    const r = await condiviso({ tipo: "materiale", titolo: "Zappe", proposta: p }, anna);
    const carla = await volta.utente("Carla", "Moretti");
    await volta.db.as(carla, (q) => q("insert into adesioni (annuncio_id, utente_id) values ($1, $2)", [p, carla]));
    await aggiorna();

    const risposta = rete.traffico.find((t) => t.da === "Volta" && t.operazione === "annunci_condivisi")!;
    expect(risposta.contenuto.risposta).toHaveLength(2);
    expect(risposta.contenuto).toEqual({ risposta: expect.arrayContaining([
      { id: p, tipo: "proposta", titolo: "Orto", testo: "Seminiamo", luogo: "Cortile", quando: "lunedì",
        autore: "Bruno D.", personale: false, adesioni: 2, proposta: null },
      { id: r, tipo: "materiale", titolo: "Zappe", testo: "", luogo: null, quando: null,
        autore: "Anna V.", personale: true, adesioni: 0, proposta: p },
    ]) });
    // Anche la domanda del Galvani non dice niente dei suoi Membri.
    expect(rete.traffico.find((t) => t.da === "Galvani")!.contenuto).toBeNull();
    const tutto = rete.uscito(volta) + rete.uscito(galvani);
    for (const vietato of ["@", "De Luca", "Verdi", "Carla", "Moretti", "Gino", "Bianchi", anna, bruno, carla, gino])
      expect(tutto).not.toContain(vietato);
  });

  it("mai un Annuncio non Condiviso, Nascosto o chiuso, né un Racconto", async () => {
    await condiviso({ titolo: "Condivisa" });
    await pubblica(bruno, { titolo: "Interna" });
    await rpc(bruno, "chiedi_condivisione", await pubblica(bruno, { titolo: "In attesa" }));
    await rpc(anna, "nascondi_annuncio", await condiviso({ titolo: "Nascosta" }), true);
    await rpc(bruno, "ritira_annuncio", await condiviso({ titolo: "Ritirata" }));
    await rpc(bruno, "concludi_proposta", await condiviso({ titolo: "Conclusa" }), "Com'è andata");
    await rpc(bruno, "segna_soddisfatta", await condiviso({ tipo: "esperto", titolo: "Soddisfatta" }));
    await rpc(bruno, "interrompi_condivisione", await condiviso({ titolo: "Interrotta" }));
    await aggiorna();
    expect(await titoli()).toEqual(["Condivisa"]);
    for (const t of ["Interna", "In attesa", "Nascosta", "Ritirata", "Conclusa", "Com'è andata", "Soddisfatta", "Interrotta"])
      expect(rete.uscito(volta)).not.toContain(t);
  });
});

describe("Aggiornare le Copie", () => {
  it("sostituisce quelle di una Scuola: i cambiamenti arrivano, ciò che manca sparisce", async () => {
    const orto = await condiviso({ titolo: "Orto" });
    const coro = await condiviso({ titolo: "Coro" });
    await aggiorna();
    await rpc(bruno, "modifica_luogo_quando", orto, "Aula 3", "martedì");
    await rpc(bruno, "interrompi_condivisione", coro);
    await condiviso({ titolo: "Scacchi" });
    expect(await titoli()).toEqual(["Coro", "Orto"]);
    await aggiorna();
    const copie = await viste(galvani, gino);
    expect(copie.map((c) => c.titolo)).toEqual(["Orto", "Scacchi"]);
    expect(copie[0]).toMatchObject({ id: orto, luogo: "Aula 3", quando: "martedì" });
  });

  it("una Copia che resta è sempre la stessa, anche dopo un aggiornamento", async () => {
    const orto = await condiviso({ titolo: "Orto" });
    await aggiorna();
    const arrivo = () => galvani.db.as(gino, (q) => q("select arrivata_il from copie where id = $1", [orto]));
    const prima = await arrivo();
    rete.avanza({ ore: 1 });
    await rpc(bruno, "modifica_luogo_quando", orto, "Aula 3", null);
    await aggiorna();
    expect(await viste(galvani, gino)).toMatchObject([{ luogo: "Aula 3" }]);
    expect(await arrivo()).toEqual(prima);
  });

  it("un elenco vuoto valido cancella tutto", async () => {
    const orto = await condiviso();
    await aggiorna();
    await rpc(bruno, "interrompi_condivisione", orto);
    await aggiorna();
    expect(await titoli()).toEqual([]);
  });

  it("se la Scuola non risponde non cancella niente", async () => {
    await condiviso();
    await aggiorna();
    rete.prossima(perdi);
    await aggiorna();
    expect(await titoli()).toEqual(["Robotica"]);
  });

  it("uno scaricamento lento non riporta indietro quello partito dopo", async () => {
    const orto = await condiviso();
    let riprendi = () => {};
    const ferma = new Promise<void>((si) => { riprendi = si; });
    rete.prossima(async (r, consegna) => { const risposta = await consegna(r); await ferma; return risposta; });
    const lento = aggiorna();
    await vi.waitFor(() => expect(rete.traffico.some((t) => t.stato === 200 && t.operazione === "annunci_condivisi")).toBe(true));
    await rpc(bruno, "interrompi_condivisione", orto);
    rete.avanza({ secondi: 5 });
    await aggiorna();
    riprendi();
    await lento;
    expect(await titoli()).toEqual([]);
  });
});

describe("Un elenco scritto da un'altra Scuola non è affidabile", () => {
  const buono = (altro = {}) => ({
    id: crypto.randomUUID(), tipo: "proposta", titolo: "Nuova", testo: "", luogo: null, quando: null,
    autore: "Ada L.", personale: false, adesioni: 1, proposta: null, ...altro,
  });
  const risponde = (risposta: unknown) => rete.prossima(rispondi(() => Response.json({ risposta })));
  const id = crypto.randomUUID();
  const { adesioni: _, ...senzaAdesioni } = buono();

  it.each<[string, unknown]>([
    ["non è un elenco", { annunci: [] }],
    ["è null", null],
    ["contiene altro", [null]],
    ["un campo manca", [senzaAdesioni]],
    ["identificativo non valido", [buono({ id: "1" })]],
    ["due volte lo stesso", [buono({ id }), buono({ id })]],
    ["un Racconto", [buono({ tipo: "racconto" })]],
    ["titolo vuoto", [buono({ titolo: "  " })]],
    ["titolo troppo lungo", [buono({ titolo: "x".repeat(81) })]],
    ["titolo che non è testo", [buono({ titolo: { a: 1 } })]],
    ["testo troppo lungo", [buono({ testo: "x".repeat(601) })]],
    ["un carattere che il database rifiuta", [buono({ testo: "a\u0000b" })]],
    ["Luogo troppo lungo", [buono({ luogo: "x".repeat(81) })]],
    ["Quando su una Richiesta", [buono({ tipo: "esperto", quando: "lunedì" })]],
    ["cognome intero", [buono({ autore: "Ada Lovelace" })]],
    ["finto Personale nel nome", [buono({ autore: "Ada (personale) L." })]],
    ["Personale che non è sì o no", [buono({ personale: "true" })]],
    ["Adesioni negative", [buono({ adesioni: -1 })]],
    ["Proposta collegata a una Proposta", [buono({ proposta: id })]],
  ])("%s: è un errore, e le Copie restano com'erano", async (_, elenco) => {
    await condiviso({ titolo: "Robotica" });
    await aggiorna();
    risponde(Array.isArray(elenco) ? [buono(), ...elenco] : elenco);
    await aggiorna();
    expect(await titoli()).toEqual(["Robotica"]);
  });

  it("i campi che non conosce li ignora, e conta i caratteri come il database", async () => {
    risponde([buono({ titolo: "🌱".repeat(80), email: "ada@volta.test", scuola_id: galvani.id })]);
    await aggiorna();
    expect(await viste(galvani, gino)).toMatchObject([{ scuola: "Volta", titolo: "🌱".repeat(80) }]);
    expect(JSON.stringify(await galvani.db.admin("select * from copie"))).not.toContain("ada@");
  });
});

describe("Chi vede le Copie", () => {
  it("non compaiono nella bacheca della propria Scuola, e nessun client le scrive", async () => {
    await condiviso();
    await aggiorna();
    expect(await galvani.db.as(gino, (q) => q("select * from annunci"))).toEqual([]);
    for (const sql of [
      "update copie set titolo = 'x'", "delete from copie", "select annunci_condivisi()",
      `select sostituisci_copie('${volta.id}', '[]', now())`,
    ]) await expect(galvani.db.as(gino, (q) => q(sql)), sql).rejects.toThrow(/permission denied/);
    // La Scuola di origine non riceve le proprie.
    await aggiorna(volta);
    expect(await viste(volta, bruno)).toEqual([]);
  });

  it("una Scuola tolta dalla Federazione non le vede più e non può condividere", async () => {
    await condiviso();
    const inAttesa = await pubblica(bruno);
    await rpc(bruno, "chiedi_condivisione", inAttesa);
    const [d] = await volta.db.as(anna, (q) => q("select id from condivisioni where annuncio_id = $1", [inAttesa]));
    await aggiorna();
    await rete.cambiaElenco(galvani, null);
    await rete.leggiElenco();
    expect(await viste(galvani, gino)).toEqual([]);

    await rete.cambiaElenco(galvani, {});
    await rete.cambiaElenco(volta, null);
    await rete.leggiElenco();
    expect(await viste(galvani, gino)).toEqual([]);
    const nuova = await pubblica(bruno);
    await expect(rpc(bruno, "chiedi_condivisione", nuova)).rejects.toThrow("non fa parte della Federazione");
    await expect(rpc(anna, "approva_condivisione", d.id)).rejects.toThrow("non fa parte della Federazione");
  });
});

describe("Più Scuole", () => {
  it("una spenta, una muta o una che sbaglia non ritardano le altre", async () => {
    const molte = await creaRete("Volta", "Galvani", "Curie", "Fermi");
    const [dove, buona, spenta, lenta] = molte.scuole;
    const [chi, autore] = await Promise.all([dove.utente("Gino"), buona.referente("Anna", "Verdi")]);
    await buona.db.as(autore, async (q) => {
      const [a] = await q("insert into annunci (tipo, titolo, autore_id) values ('proposta', 'Robotica', $1) returning id", [autore]);
      await q("select chiedi_condivisione($1)", [a.id]);
      await q("select approva_condivisione(id) from condivisioni");
    });
    molte.spegni(spenta);
    // Le richieste partono insieme: quella alla Scuola lenta resta senza risposta, le altre passano.
    const fetchVera = dove.server.fetch;
    dove.server.fetch = ((url, init) => String(url).startsWith(lenta.indirizzo)
      ? muta(new Request(url, init), async () => new Response())
      : fetchVera(url, init)) as typeof fetch;
    const scade = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => scade.signal);
    const lavoro = dove.lavoro("federazione-copie");
    await vi.waitFor(async () => expect((await viste(dove, chi)).map((c) => [c.scuola, c.titolo])).toEqual([["Galvani", "Robotica"]]));
    scade.abort();
    expect(await lavoro).toEqual([204]);
  });
});
