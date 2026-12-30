// Come una Scuola viene a sapere cosa ha fatto l'altra delle Adesioni dei suoi Membri.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { firmaRichiesta } from "../supabase/functions/_shared/richieste.ts";
import { type Rete, type Scuola, creaRete, rispondi } from "./rete";

let rete: Rete, volta: Scuola, galvani: Scuola;
let anna: string, bruno: string, gino: string;
// Anna è Referente del Volta, che ospita gli Annunci di Bruno; Gino è uno studente del Galvani.

async function prepara(...altre: string[]) {
  rete = await creaRete("Volta", "Galvani", ...altre);
  [volta, galvani] = rete.scuole;
  [anna, bruno, gino] = await Promise.all([
    volta.referente("Anna", "Verdi"), volta.utente("Bruno", "De Luca"),
    galvani.utente("Gino", "Bianchi"), galvani.referente("Gaia", "Neri"),
  ]);
}
beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await prepara();
});

const sql = (scuola: Scuola, chi: string, testo: string, ...args: unknown[]) => scuola.db.as(chi, (q) => q(testo, args));
async function condiviso(tipo = "proposta", proposta: string | null = null, titolo = "Robotica"): Promise<string> {
  const [{ id }] = await sql(volta, bruno,
    "insert into annunci (tipo, titolo, autore_id, proposta_id) values ($1, $2, $3, $4) returning id", tipo, titolo, bruno, proposta);
  await sql(volta, bruno, "select chiedi_condivisione($1)", id);
  await sql(volta, anna, "select approva_condivisione(id) from condivisioni where annuncio_id = $1", id);
  await galvani.lavoro("federazione-copie");
  return id;
}
const aderisce = async (chi: string, annuncio: string): Promise<string> =>
  (await galvani.chiede(chi, "aderisci_altrove", { scuola: volta.id, annuncio })).esito;
/** Le proprie Adesioni altrove, come le legge l'app. */
const mie = (chi = gino) =>
  sql(galvani, chi, "select id, scuola_id, annuncio_id, stato from adesioni_altrove order by id");
const stati = async (chi = gino) => (await mie(chi)).map((a) => a.stato);
async function toglie(annuncio: string, chi = gino) {
  const { id } = (await mie(chi)).find((a) => a.annuncio_id === annuncio)!;
  await sql(galvani, chi, "select togli_adesione_altrove($1)", id);
}
/** Ciò che l'app di Gino chiede aprendo "Le mie Adesioni". */
const apre = (chi = gino) => galvani.chiede(chi, "mie_adesioni_altrove");
/** Chi ha un'Adesione a un Annuncio, per un Referente del Volta, oltre a Bruno. null = "Utente rimosso". */
const aderenti = async (annuncio: string): Promise<(string | null)[]> =>
  (await sql(volta, anna, `select p.nome from adesioni ad left join aderenti_da_fuori() p on p.id = ad.persona_id
    where ad.annuncio_id = $1 and ad.utente_id is distinct from $2 order by ad.id`, annuncio, bruno)).map((r) => r.nome);
const riprova = async () => {
  rete.avanza({ minuti: 10 });
  await galvani.lavoro("federazione-adesioni");
};
const richieste = (operazione: string) => rete.traffico.filter((t) => t.operazione === operazione && t.stato === null);
describe("Cosa ha fatto l'altra Scuola", () => {
  const togliDaFuori = (annuncio: string) =>
    sql(volta, anna, "select togli_adesione_da_fuori(id) from adesioni where annuncio_id = $1 and persona_id is not null", annuncio);

  it("lo studente sa che l'Adesione è stata tolta, anche se la sua Scuola era spenta, e può aderire di nuovo", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    rete.spegni(galvani);
    await togliDaFuori(p);
    rete.avanza({ ore: 5 });
    rete.accendi(galvani);
    await galvani.lavoro("federazione-stato-adesioni");
    expect(await stati()).toEqual(["tolta"]);
    expect(await aderisce(gino, p)).toBe("ok");
    expect(await stati()).toEqual(["confermata"]);
    expect(await aderenti(p)).toEqual(["Gino Bianchi"]);
  });

  it("lo sa subito se apre l'elenco; chiuso l'avviso, non resta niente", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    await togliDaFuori(p);
    await apre();
    expect(await stati()).toEqual(["tolta"]);
    rete.traffico.length = 0;
    await toglie(p);
    await galvani.svuotaCoda();
    expect(await mie()).toEqual([]);
    expect(richieste("togli_adesione")).toEqual([]);
  });

  it("un avviso mai chiuso si cancella dopo 30 giorni", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    await togliDaFuori(p);
    await apre();
    rete.avanza({ giorni: 29 });
    await galvani.lavoro("federazione-scadenze-adesioni");
    expect(await stati()).toEqual(["tolta"]);
    rete.avanza({ giorni: 2 });
    await galvani.lavoro("federazione-scadenze-adesioni");
    expect(await mie()).toEqual([]);
  });

  it("un Annuncio concluso si vede chiuso, con il titolo anche senza più la Copia", async () => {
    const p = await condiviso("proposta", null, "Robotica"), aperta = await condiviso("proposta", null, "Orto");
    await aderisce(gino, p);
    await aderisce(gino, aperta);
    await sql(volta, bruno, "select concludi_proposta($1, 'Fatto')", p);
    await galvani.lavoro("federazione-copie");
    expect(await sql(galvani, gino, "select titolo from copie")).toEqual([{ titolo: "Orto" }]);
    const [{ id }, { id: altro }] = await mie();
    expect(await apre()).toEqual({ spente: [], titoli: { [id]: "Robotica", [altro]: "Orto" } });
    expect(await stati()).toEqual(["chiusa", "confermata"]);
  });

  it("di un Annuncio Nascosto non arriva più il titolo, e l'Adesione si può ancora togliere", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    // Su un Annuncio Aperto, Nascondere chiuderebbe le Adesioni da fuori.
    await sql(volta, bruno, "select concludi_proposta($1, 'Fatto')", p);
    await sql(volta, anna, "select nascondi_annuncio($1, true)", p);
    expect(await apre()).toEqual({ spente: [], titoli: {} });
    expect(await stati()).toEqual(["chiusa"]);
    await toglie(p);
    await galvani.svuotaCoda();
    expect(await aderenti(p)).toEqual([null]);
  });

  it("dice quali Scuole non rispondono, e non cambia niente", async () => {
    await prepara("Curie");
    const p = await condiviso();
    await aderisce(gino, p);
    expect(await apre()).toMatchObject({ spente: [] });
    // Curie è spenta anche lei, ma Gino lì non ha Adesioni.
    rete.spegni(volta);
    rete.spegni(rete.scuole[2]);
    expect(await apre()).toEqual({ spente: [volta.id], titoli: {} });
    expect(await stati()).toEqual(["confermata"]);
  });

  it.each([
    ["non è un elenco", "x"], ["ne mancano", []], ["stato sconosciuto", [{ stato: "boh", titolo: null }]],
    ["titolo che non è testo", [{ stato: "attiva", titolo: 3 }]],
  ])("una risposta che non si capisce non cambia niente: %s", async (_, risposta) => {
    const p = await condiviso();
    await aderisce(gino, p);
    rete.prossima(rispondi(() => Response.json({ risposta })));
    expect(await apre()).toEqual({ spente: [volta.id], titoli: {} });
    expect(await stati()).toEqual(["confermata"]);
  });

  it("chi non è Membro non chiede niente", async () => {
    await expect(apre(await galvani.db.account("Dario"))).rejects.toThrow("non_permesso");
  });

  it("una Scuola non sa niente di chi ha aderito da un'altra, nemmeno conoscendone l'identificativo", async () => {
    await prepara("Curie");
    const curie = rete.scuole[2];
    const p = await condiviso();
    await aderisce(gino, p);
    const { persona } = richieste("aderisci")[0].contenuto;
    const { corpo, firma } = await firmaRichiesta({
      protocollo: 1, mittente: curie.id, destinatario: volta.id, operazione: "stato_adesioni",
      contenuto: [{ annuncio: p, persona }], inviata: rete.adesso().toISOString(), id: crypto.randomUUID(),
    }, curie.chiavi.privata);
    const r = await volta.riceve("scuole", { headers: { "x-firma": firma }, body: corpo });
    expect(await r.json()).toEqual({ risposta: [{ stato: "tolta", titolo: null }] });
  });
});

describe("Una Scuola che esce dall'elenco e torna", () => {
  it("lo studente vede l'Adesione tolta, e quando la Scuola torna anche lei toglie il nome", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    await rete.cambiaElenco(volta, null);
    await rete.leggiElenco();
    expect(await stati()).toEqual(["tolta"]);
    await riprova();
    expect(await aderenti(p)).toEqual(["Gino Bianchi"]);
    await rete.cambiaElenco(volta, {});
    await rete.leggiElenco();
    await riprova();
    expect(await aderenti(p)).toEqual([]);
  });
});
