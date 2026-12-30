// Vedere e togliere le proprie Adesioni in altre Scuole, anche quando sono spente.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Disturbo, type Rete, type Scuola, creaRete, perdi, perdiRisposta, ripeti, rispondi } from "./rete";

let rete: Rete, volta: Scuola, galvani: Scuola;
let anna: string, bruno: string, gino: string, gaia: string;
// Anna è Referente del Volta, che ospita gli Annunci di Bruno; Gino è uno studente del Galvani e Gaia una sua Referente.

async function prepara(...altre: string[]) {
  rete = await creaRete("Volta", "Galvani", ...altre);
  [volta, galvani] = rete.scuole;
  [anna, bruno, gino, gaia] = await Promise.all([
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
/** Chi ha un'Adesione a un Annuncio, per un Referente del Volta, oltre a Bruno. null = "Utente rimosso". */
const aderenti = async (annuncio: string): Promise<(string | null)[]> =>
  (await sql(volta, anna, `select p.nome from adesioni ad left join aderenti_da_fuori() p on p.id = ad.persona_id
    where ad.annuncio_id = $1 and ad.utente_id is distinct from $2 order by ad.id`, annuncio, bruno)).map((r) => r.nome);
const riprova = async () => {
  rete.avanza({ minuti: 10 });
  await galvani.lavoro("federazione-adesioni");
};
const richieste = (operazione: string) => rete.traffico.filter((t) => t.operazione === operazione && t.stato === null);
/** Trattiene la prossima richiesta: chi l'ha mandata la crede persa, e arriva quando si chiama la funzione restituita. */
function trattieni(): () => Promise<number> {
  let arriva: () => Promise<number>;
  const disturbo: Disturbo = async (r, consegna) => {
    const copia = new Request(r.url, { method: "POST", headers: r.headers, body: await r.text() });
    arriva = async () => (await consegna(copia)).status;
    throw new TypeError("in ritardo");
  };
  rete.prossima(disturbo);
  return () => arriva();
}

describe("Togliere una propria Adesione", () => {
  it("sparisce subito per lo studente, e dall'altra Scuola senza aspettare il prossimo giro", async () => {
    const p = await condiviso(), altra = await condiviso();
    await aderisce(gino, p);
    await aderisce(gino, altra);
    await toglie(p);
    expect((await mie()).map((a) => a.annuncio_id)).toEqual([altra]);
    await galvani.svuotaCoda();
    expect(await aderenti(p)).toEqual([]);
    expect(await aderenti(altra)).toEqual(["Gino Bianchi"]);
  });

  it("con l'altra Scuola spenta si toglie lo stesso, e si ripete da sola finché torna", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    rete.spegni(volta);
    await toglie(p);
    expect(await mie()).toEqual([]);
    await galvani.svuotaCoda();
    await riprova();
    rete.avanza({ giorni: 3 });
    rete.accendi(volta);
    expect(await aderenti(p)).toEqual(["Gino Bianchi"]);
    await rete.leggiElenco();
    await galvani.lavoro("federazione-adesioni");
    expect(await aderenti(p)).toEqual([]);
    // Confermata, non si chiede più niente.
    rete.traffico.length = 0;
    await riprova();
    expect(rete.traffico).toEqual([]);
  });

  it("non si ripete più spesso di un giro, anche se il lavoro parte molte volte", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    rete.spegni(volta);
    await toglie(p);
    rete.traffico.length = 0;
    for (let i = 0; i < 3; i++) await galvani.lavoro("federazione-adesioni");
    expect(richieste("togli_adesione")).toHaveLength(1);
  });

  it.each([["la risposta si perde", perdiRisposta], ["la richiesta arriva due volte", ripeti]])(
    "se %s non ci sono effetti doppi", async (_, disturbo) => {
      const p = await condiviso();
      await aderisce(gino, p);
      await aderisce(gaia, p);
      await galvani.svuotaCoda();
      rete.prossima(disturbo);
      await toglie(p);
      await galvani.svuotaCoda();
      await riprova();
      expect(await aderenti(p)).toEqual(["Gaia Neri"]);
      expect(await aderisce(gino, p)).toBe("ok");
      await riprova();
      expect(await aderenti(p)).toEqual(["Gaia Neri", "Gino Bianchi"]);
    });

  it("una che non si riesce a togliere non ferma le altre", async () => {
    const [a, b] = [await condiviso(), await condiviso()];
    await aderisce(gino, a);
    await aderisce(gino, b);
    rete.spegni(volta);
    await toglie(a);
    await toglie(b);
    await galvani.svuotaCoda();
    rete.accendi(volta);
    // Dopo 10 minuti la prima fallisce ancora; al giro successivo tocca all'altra.
    rete.avanza({ minuti: 10 });
    rete.prossima(rispondi(() => new Response("{}", { status: 500 })));
    await galvani.lavoro("federazione-adesioni");
    rete.avanza({ minuti: 1 });
    await galvani.lavoro("federazione-adesioni");
    expect([...(await aderenti(a)), ...(await aderenti(b))]).toHaveLength(1);
    await riprova();
    expect([...(await aderenti(a)), ...(await aderenti(b))]).toEqual([]);
  });

  it("solo le proprie", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    const [{ id }] = await mie();
    await expect(sql(galvani, gaia, "select togli_adesione_altrove($1)", id)).rejects.toThrow("non c'è più");
    expect(await stati()).toEqual(["confermata"]);
  });
});

describe("Aderire di nuovo dopo aver tolto", () => {
  it("si può subito, e la rimozione in ritardo non tocca l'Adesione nuova", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    rete.prossima(perdi);
    await toglie(p);
    await galvani.svuotaCoda();
    expect(await aderisce(gino, p)).toBe("ok");
    await riprova();
    expect(await aderenti(p)).toEqual(["Gino Bianchi"]);
    expect(await stati()).toEqual(["confermata"]);
  });

  it("se resta nella stessa Proposta l'identificativo è lo stesso: aspetta che la rimozione sia confermata", async () => {
    const p = await condiviso(), r = await condiviso("esperto", p);
    await aderisce(gino, p);
    await aderisce(gino, r);
    const inRitardo = trattieni();
    await toglie(r);
    await galvani.svuotaCoda();
    expect(await aderisce(gino, r)).toBe("in_rimozione");
    await riprova();
    expect(await aderisce(gino, r)).toBe("ok");
    // Il primo tentativo arriva solo adesso: è scaduto e non fa più niente.
    expect(await inRitardo()).toBe(403);
    expect(await aderenti(r)).toEqual(["Gino Bianchi"]);
    expect(await aderenti(p)).toEqual(["Gino Bianchi"]);
  });

  it("una richiesta di aderire che arriva dopo la rimozione non lascia niente", async () => {
    const p = await condiviso();
    const inRitardo = trattieni();
    expect(await aderisce(gino, p)).toBe("non_raggiungibile");
    await toglie(p);
    await galvani.svuotaCoda();
    expect(await inRitardo()).toBe(200);
    expect(await aderenti(p)).toEqual(["Gino Bianchi"]);
    await riprova();
    expect(await aderenti(p)).toEqual([]);
  });
});

describe("Chi elimina l'account o è rimosso", () => {
  const esce = {
    "elimina l'account": () => sql(galvani, gino, "select elimina_account()"),
    "è rimosso da un Referente": () => sql(galvani, gaia, "select rimuovi_membro($1)", gino),
    "è cancellato dal pannello di Supabase": () => galvani.db.admin("delete from auth.users where id = $1", [gino]),
  };

  it.each(Object.entries(esce))("%s: via dagli Annunci Aperti, \"Utente rimosso\" in quelli chiusi", async (_, azione) => {
    const p = await condiviso(), r = await condiviso("esperto", p), conclusa = await condiviso();
    for (const a of [p, r, conclusa]) await aderisce(gino, a);
    await aderisce(gaia, conclusa);
    await sql(volta, bruno, "select concludi_proposta($1, 'Fatto')", conclusa);
    await sql(volta, bruno, "select segna_soddisfatta($1)", r);
    await azione();
    await galvani.svuotaCoda();
    expect(await aderenti(p)).toEqual([]);
    expect(await aderenti(r)).toEqual([null]);
    expect(await aderenti(conclusa)).toEqual([null, "Gaia Neri"]);
    // Al Volta non resta né il cognome né l'identificativo.
    expect(await volta.db.admin("select nome from persone_altre_scuole")).toEqual([{ nome: "Gaia" }]);
  });

  it("anche se l'altra Scuola era spenta; e il nome non esce", async () => {
    const p = await condiviso(), conclusa = await condiviso();
    await aderisce(gino, p);
    await aderisce(gino, conclusa);
    await sql(volta, bruno, "select concludi_proposta($1, 'Fatto')", conclusa);
    rete.spegni(volta);
    rete.traffico.length = 0;
    await sql(galvani, gino, "select elimina_account()");
    await galvani.svuotaCoda();
    rete.accendi(volta);
    expect(await aderenti(p)).toEqual(["Gino Bianchi"]);
    await riprova();
    expect(await aderenti(p)).toEqual([]);
    expect(await aderenti(conclusa)).toEqual([null]);
    for (const vietato of ["Gino", "Bianchi", "@", gino]) expect(rete.uscito(galvani)).not.toContain(vietato);
    rete.traffico.length = 0;
    await riprova();
    expect(rete.traffico).toEqual([]);
  });

  it("anche ciò che aveva tolto mentre la Scuola era spenta", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    rete.spegni(volta);
    await toglie(p);
    await sql(galvani, gino, "select elimina_account()");
    rete.accendi(volta);
    await riprova();
    expect(await aderenti(p)).toEqual([]);
  });

  it("anche se la richiesta di aderire era ancora in viaggio", async () => {
    const p = await condiviso();
    const inRitardo = trattieni();
    await aderisce(gino, p);
    await sql(galvani, gino, "select elimina_account()");
    await galvani.svuotaCoda();
    await inRitardo();
    expect(await aderenti(p)).toEqual(["Gino Bianchi"]);
    await riprova();
    expect(await aderenti(p)).toEqual([]);
  });

  it("una rimozione arrivata dopo che l'Annuncio si è chiuso toglie comunque il nome", async () => {
    const p = await condiviso();
    await aderisce(gino, p);
    rete.prossima(perdi);
    await toglie(p);
    await galvani.svuotaCoda();
    await sql(volta, bruno, "select concludi_proposta($1, 'Fatto')", p);
    await riprova();
    expect(await aderenti(p)).toEqual([null]);
  });
});
