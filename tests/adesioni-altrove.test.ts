// Aderire a un Annuncio di un'altra Scuola.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { firmaRichiesta } from "../supabase/functions/_shared/richieste.ts";
import { type Rete, type Scuola, creaRete, perdi, perdiRisposta, rispondi } from "./rete";

let rete: Rete, volta: Scuola, galvani: Scuola;
let anna: string, bruno: string, gino: string, gaia: string;
// Anna è Referente del Volta e Bruno uno studente; Gino è uno studente del Galvani e Gaia una sua Referente.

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

const rpc = (scuola: Scuola, chi: string, fn: string, ...args: unknown[]) =>
  scuola.db.as(chi, (q) => q(`select * from ${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")})`, args));
const pubblica = async (tipo = "proposta", proposta: string | null = null): Promise<string> =>
  (await volta.db.as(bruno, (q) => q(
    "insert into annunci (tipo, titolo, autore_id, proposta_id) values ($1, 'Robotica', $2, $3) returning id", [tipo, bruno, proposta])))[0].id;
const aggiorna = () => galvani.lavoro("federazione-copie");
/** Bruno pubblica e condivide, Anna approva, e la Copia arriva al Galvani. */
async function condiviso(tipo = "proposta", proposta: string | null = null): Promise<string> {
  const id = await pubblica(tipo, proposta);
  await rpc(volta, bruno, "chiedi_condivisione", id);
  const [d] = await volta.db.as(anna, (q) => q("select id from condivisioni where annuncio_id = $1", [id]));
  await rpc(volta, anna, "approva_condivisione", d.id);
  await aggiorna();
  return id;
}
const aderisce = async (chi: string, annuncio: string): Promise<string> =>
  (await galvani.chiede(chi, "aderisci_altrove", { scuola: volta.id, annuncio })).esito;
const chiHaAderito = (chi: string, annuncio: string) =>
  galvani.chiede(chi, "chi_ha_aderito_altrove", { scuola: volta.id, annuncio });
/** Chi ha aderito da fuori, come lo vede un Membro del Volta. */
const daFuori = (chi: string) =>
  volta.db.as(chi, (q) => q("select nome, scuola, personale from aderenti_da_fuori() order by id"));
/** Le proprie Adesioni altrove, come le legge l'app. */
const mie = (chi: string) =>
  galvani.db.as(chi, (q) => q("select scuola_id, annuncio_id, stato from adesioni_altrove order by annuncio_id"));
const contenuti = (operazione: string) =>
  rete.traffico.filter((t) => t.operazione === operazione && t.stato === null).map((t) => t.contenuto);

describe("Aderire", () => {
  it("l'Autore vede chi ha aderito, con la Scuola; il nome intero arriva solo ai Referenti", async () => {
    const p = await condiviso();
    expect(await aderisce(gino, p)).toBe("ok");
    expect(await aderisce(gaia, p)).toBe("ok");
    expect(await daFuori(bruno)).toEqual([
      { nome: "Gino B.", scuola: "Galvani", personale: false }, { nome: "Gaia N.", scuola: "Galvani", personale: true },
    ]);
    expect((await daFuori(anna)).map((r) => r.nome)).toEqual(["Gino Bianchi", "Gaia Neri"]);
    expect(await mie(gino)).toEqual([{ scuola_id: volta.id, annuncio_id: p, stato: "confermata" }]);
  });

  it("escono solo nome, cognome, se è Personale e un identificativo casuale", async () => {
    const p = await condiviso();
    rete.traffico.length = 0;
    await aderisce(gino, p);
    expect(contenuti("aderisci")).toEqual([
      { annuncio: p, persona: expect.stringMatching(/^[0-9a-f-]{36}$/), nome: "Gino", cognome: "Bianchi", personale: false },
    ]);
    expect(rete.uscito(galvani)).not.toContain("@");
    expect(rete.uscito(galvani)).not.toContain(gino);
  });

  it("l'identificativo cambia da una Proposta all'altra, ma è lo stesso per le sue Richieste", async () => {
    const p = await condiviso();
    const r = await condiviso("esperto", p);
    const altra = await condiviso();
    for (const a of [r, p, altra]) expect(await aderisce(gino, a)).toBe("ok");
    const [a, b, c] = contenuti("aderisci").map((x) => x.persona);
    expect(a).toBe(b);
    expect(c).not.toBe(a);
    // Una persona sola, anche se ha due Adesioni.
    expect(await daFuori(bruno)).toHaveLength(2);
  });

  it("una volta sola, anche con due tocchi insieme", async () => {
    const p = await condiviso();
    expect(await Promise.all([aderisce(gino, p), aderisce(gino, p)])).toEqual(["ok", "ok"]);
    expect(await aderisce(gino, p)).toBe("ok");
    expect(await daFuori(bruno)).toHaveLength(1);
    await aggiorna();
    // L'Autore e Gino: il numero sulla Copia conta anche chi viene da fuori.
    expect(await galvani.db.as(gino, (q) => q("select adesioni from copie"))).toEqual([{ adesioni: 2 }]);
  });

  it("non a una Copia Nascosta nella propria Scuola, finché un Referente non la mostra di nuovo", async () => {
    const p = await condiviso();
    await rpc(galvani, gaia, "nascondi_copia", volta.id, p, true);
    rete.traffico.length = 0;
    for (const chi of [gino, gaia]) {
      expect(await aderisce(chi, p)).toBe("chiuso");
      expect(await mie(chi)).toEqual([]);
    }
    expect(rete.traffico).toEqual([]);
    await rpc(galvani, gaia, "nascondi_copia", volta.id, p, false);
    expect(await aderisce(gino, p)).toBe("ok");
  });

  it("solo su Annunci Aperti e Condivisi, anche se la Copia non è ancora aggiornata", async () => {
    const interrotto = await condiviso(), ritirato = await condiviso("materiale"), nascosto = await condiviso();
    const interno = await pubblica();
    await rpc(volta, bruno, "interrompi_condivisione", interrotto);
    await rpc(volta, bruno, "ritira_annuncio", ritirato);
    await rpc(volta, anna, "nascondi_annuncio", nascosto, true);
    for (const a of [interrotto, ritirato, nascosto, interno, crypto.randomUUID()])
      expect(await aderisce(gino, a)).toBe("chiuso");
    expect(await mie(gino)).toEqual([]);
    expect(await daFuori(anna)).toEqual([]);
  });

  it("una Scuola senza Referenti non accetta, e torna ad accettare quando ne ha uno", async () => {
    const p = await condiviso();
    await volta.db.admin("update profili set referente = false");
    expect(await aderisce(gino, p)).toBe("senza_referenti");
    expect(await mie(gino)).toEqual([]);
    await volta.db.primoReferente(anna);
    expect(await aderisce(gino, p)).toBe("ok");
  });

  it("chi non è Membro, o chiede una cosa malformata, non fa partire niente", async () => {
    const p = await condiviso();
    const dario = await galvani.db.account("Dario");
    rete.traffico.length = 0;
    await expect(aderisce(dario, p)).rejects.toThrow("non_permesso");
    await expect(chiHaAderito(dario, p)).rejects.toThrow("non_permesso");
    await expect(galvani.chiede(gino, "aderisci_altrove", { annuncio: p })).rejects.toThrow("non_valida");
    expect(rete.traffico).toEqual([]);
  });
});

describe("Se l'altra Scuola non risponde", () => {
  it("l'Adesione non riesce e non parte più tardi da sola", async () => {
    const p = await condiviso();
    rete.spegni(volta);
    expect(await aderisce(gino, p)).toBe("non_raggiungibile");
    rete.accendi(volta);
    rete.avanza({ ore: 1 });
    await galvani.lavoro("federazione-adesioni");
    expect(await daFuori(anna)).toEqual([]);
    expect(await mie(gino)).toEqual([]);
  });

  it("risposta persa: lo studente la vede non riuscita e può riprovare senza raddoppiarla", async () => {
    const p = await condiviso();
    rete.prossima(perdiRisposta);
    expect(await aderisce(gino, p)).toBe("non_raggiungibile");
    expect(await mie(gino)).toMatchObject([{ stato: "incerta" }]);
    expect(await aderisce(gino, p)).toBe("ok");
    expect(await daFuori(anna)).toHaveLength(1);
    rete.avanza({ ore: 1 });
    await galvani.lavoro("federazione-adesioni");
    expect(await daFuori(anna)).toHaveLength(1);
    expect(await mie(gino)).toMatchObject([{ stato: "confermata" }]);
  });

  it("risposta persa e nessun nuovo tentativo: l'Adesione si toglie da sola, anche se serve riprovare", async () => {
    const p = await condiviso();
    rete.prossima(perdiRisposta);
    await aderisce(gino, p);
    // Finché la richiesta può ancora arrivare non si tocca niente.
    await galvani.lavoro("federazione-adesioni");
    expect(await daFuori(anna)).toHaveLength(1);
    rete.avanza({ minuti: 11 });
    rete.prossima(perdi);
    await galvani.lavoro("federazione-adesioni");
    expect(await mie(gino)).toEqual([]);
    expect(await daFuori(anna)).toHaveLength(1);
    rete.avanza({ minuti: 10 });
    await galvani.lavoro("federazione-adesioni");
    expect(await daFuori(anna)).toEqual([]);
    expect(await aderisce(gino, p)).toBe("ok");
  });

  it("risposta persa, poi rifiutata perché intanto è chiuso: l'Adesione già arrivata si toglie", async () => {
    const p = await condiviso();
    rete.prossima(perdiRisposta);
    await aderisce(gino, p);
    await rpc(volta, bruno, "interrompi_condivisione", p);
    expect(await aderisce(gino, p)).toBe("chiuso");
    rete.avanza({ minuti: 11 });
    await galvani.lavoro("federazione-adesioni");
    expect(await daFuori(anna)).toEqual([]);
    expect(await mie(gino)).toEqual([]);
  });

  it("una risposta che non si capisce non vale come conferma", async () => {
    const p = await condiviso();
    rete.prossima(rispondi(() => Response.json({ risposta: { esito: "boh" } })));
    expect(await aderisce(gino, p)).toBe("non_raggiungibile");
  });
});

describe("Chi ha aderito, visto da fuori", () => {
  it("i nomi arrivano solo dopo aver aderito, già abbreviati", async () => {
    const p = await condiviso();
    const carla = await volta.utente("Carla", "Moretti");
    await volta.db.as(carla, (q) => q("insert into adesioni (annuncio_id, utente_id) values ($1, $2)", [p, carla]));
    await aderisce(gaia, p);
    rete.traffico.length = 0;
    expect(await chiHaAderito(gino, p)).toEqual({ esito: "non_aderito" });
    expect(rete.traffico).toEqual([]);

    await aderisce(gino, p);
    expect(await chiHaAderito(gino, p)).toEqual({ esito: "ok", persone: [
      { nome: "Bruno D.", scuola: volta.id, personale: false, tu: false },
      { nome: "Carla M.", scuola: volta.id, personale: false, tu: false },
      { nome: "Gaia N.", scuola: galvani.id, personale: true, tu: false },
      { nome: "Gino B.", scuola: galvani.id, personale: false, tu: true },
    ] });
    for (const vietato of ["De Luca", "Moretti", "Neri", "Bianchi", "@", bruno, carla])
      expect(rete.uscito(volta)).not.toContain(vietato);
  });

  it("finita la condivisione non arrivano più; se la Scuola è spenta si sa", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    rete.spegni(volta);
    expect(await chiHaAderito(gino, p)).toEqual({ esito: "non_raggiungibile" });
    rete.accendi(volta);
    await rpc(volta, bruno, "interrompi_condivisione", p);
    expect(await chiHaAderito(gino, p)).toEqual({ esito: "non_aderito" });
  });

  it.each([
    ["non è un elenco", "x"], ["manca la Scuola", [{ nome: "Ada L.", personale: false, tu: false }]],
    ["cognome intero", [{ nome: "Ada Lovelace", scuola: crypto.randomUUID(), personale: false, tu: false }]],
  ])("un elenco che non si capisce non si mostra: %s", async (_, risposta) => {
    const p = await condiviso();
    await aderisce(gino, p);
    rete.prossima(rispondi(() => Response.json({ risposta })));
    expect(await chiHaAderito(gino, p)).toEqual({ esito: "non_raggiungibile" });
  });
});

describe("Una Scuola agisce solo per i propri Membri", () => {
  /** Una richiesta ben firmata dalla Scuola indicata, con un contenuto qualsiasi. */
  async function manda(da: Scuola, operazione: string, contenuto: unknown) {
    const { corpo, firma } = await firmaRichiesta({
      protocollo: 1, mittente: da.id, destinatario: volta.id, operazione, contenuto,
      inviata: rete.adesso().toISOString(), id: crypto.randomUUID(),
    }, da.chiavi.privata);
    const r = await volta.riceve("scuole", { headers: { "x-firma": firma }, body: corpo });
    return { stato: r.status, risposta: (await r.json()).risposta };
  }

  it("non toglie, non rinomina e non spia chi ha aderito da un'altra, nemmeno conoscendone l'identificativo", async () => {
    rete = await creaRete("Volta", "Galvani", "Curie");
    const [v, g, curie] = rete.scuole;
    [volta, galvani] = [v, g];
    [anna, bruno, gino] = await Promise.all([
      v.referente("Anna", "Verdi"), v.utente("Bruno", "De Luca"), g.utente("Gino", "Bianchi"), g.referente("Gaia", "Neri"),
    ]);
    const p = await condiviso();
    await aderisce(gino, p);
    const { persona } = contenuti("aderisci")[0];
    expect((await manda(curie, "chi_ha_aderito", { annuncio: p, persona })).risposta).toBeNull();
    await manda(curie, "togli_adesione", { annuncio: p, persona });
    await manda(curie, "aderisci", { annuncio: p, persona, nome: "Finto", cognome: "Nome", personale: true });
    expect(await daFuori(anna)).toEqual([
      { nome: "Gino Bianchi", scuola: "Galvani", personale: false }, { nome: "Finto Nome", scuola: "Curie", personale: true },
    ]);
  });

  it("non toglie e non aggiunge un Membro della Scuola che ospita", async () => {
    const p = await condiviso();
    await manda(galvani, "togli_adesione", { annuncio: p, persona: bruno });
    await manda(galvani, "aderisci", { annuncio: p, persona: anna, nome: "Anna", cognome: "Verdi", personale: true });
    expect(await volta.db.admin("select utente_id from adesioni order by id")).toEqual([{ utente_id: bruno }, { utente_id: null }]);
    expect(await daFuori(bruno)).toEqual([{ nome: "Anna V.", scuola: "Galvani", personale: true }]);
  });

  it.each<[string, object]>([
    ["nome vuoto", { nome: "  " }], ["nome troppo lungo", { nome: "x".repeat(61) }],
    ["cognome vuoto", { cognome: "" }], ["cognome che non è testo", { cognome: 3 }],
    ["finto Personale nel nome", { nome: "Ada (personale)" }], ["parentesi larghe nel cognome", { cognome: "Neri（personale）" }],
    ["un carattere che il database rifiuta", { nome: "a\u0000b" }],
    ["Personale che non è sì o no", { personale: "true" }], ["identificativo non valido", { persona: "1" }],
  ])("dati non validi: %s", async (_, altro) => {
    const p = await condiviso();
    const buono = { annuncio: p, persona: crypto.randomUUID(), nome: "Ada", cognome: "Neri", personale: false };
    expect((await manda(galvani, "aderisci", { ...buono, ...altro })).stato).toBe(500);
    expect(await daFuori(anna)).toEqual([]);
    expect((await manda(galvani, "aderisci", buono)).risposta).toEqual({ esito: "ok" });
  });

  it("chi ha un nome lungo quanto è permesso può aderire", async () => {
    const p = await condiviso();
    const lungo = await galvani.utente("🌱".repeat(60), "🌱".repeat(60));
    expect(await aderisce(lungo, p)).toBe("ok");
    expect(await aderisce(gino, p)).toBe("ok");
    expect((await chiHaAderito(gino, p)).persone).toHaveLength(3);
  });
});
