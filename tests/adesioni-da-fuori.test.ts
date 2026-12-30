// Le regole interne della Scuola che ospita, quando un'Adesione viene da fuori.
import { beforeEach, describe, expect, it } from "vitest";
import { type Db, createDb } from "./db";

let db: Db, altra: string;
let anna: string, bruno: string, carla: string;
// Anna è Referente; Bruno è l'Autore degli Annunci; Carla è uno studente.
let persona: string;

beforeEach(async () => {
  db = await createDb();
  ({ altra } = await db.entraInFederazione());
  [anna, bruno, carla] = await Promise.all([db.utente("Anna", "Verdi"), db.utente("Bruno"), db.utente("Carla")]);
  await db.primoReferente(anna);
  persona = crypto.randomUUID();
});

const sql = (chi: string, testo: string, ...args: unknown[]) => db.as(chi, (q) => q(testo, args));
async function condiviso(tipo = "proposta", proposta: string | null = null): Promise<string> {
  const [{ id }] = await sql(bruno, "insert into annunci (tipo, titolo, autore_id, proposta_id) values ($1, 'Orto', $2, $3) returning id", tipo, bruno, proposta);
  await sql(bruno, "select chiedi_condivisione($1)", id);
  await sql(anna, "select approva_condivisione(id) from condivisioni where annuncio_id = $1", id);
  return id;
}
const daFuori = (annuncio: string, chi = persona) => db.server.rpc("registra_adesione_da_fuori", {
  p_scuola: altra, p_annuncio: annuncio, p_persona: chi, p_nome: "Gino", p_cognome: "Bianchi", p_personale: false,
  p_adesso: new Date().toISOString(),
});
const adesione = async (annuncio: string) =>
  (await db.admin("select id from adesioni where annuncio_id = $1 and persona_id is not null", [annuncio]))[0]?.id;
const persone = () => db.admin("select nome from persone_altre_scuole");

describe("Un'Adesione da fuori non dà accesso alla bacheca", () => {
  it("chi viene da fuori non diventa Membro", async () => {
    const prima = await sql(anna, "select id from profili");
    await daFuori(await condiviso());
    expect(await sql(anna, "select id from profili")).toEqual(prima);
    // Il suo identificativo non vale come account.
    expect(await sql(persona, "select * from annunci")).toEqual([]);
    expect(await sql(persona, "select * from aderenti_da_fuori()")).toEqual([]);
  });

  it("i nomi interi non si leggono in nessun altro modo", async () => {
    await daFuori(await condiviso());
    for (const chi of [anna, bruno])
      await expect(sql(chi, "select * from persone_altre_scuole")).rejects.toThrow(/permission denied/);
  });

  it("di un Annuncio Nascosto i nomi li vedono solo l'Autore e i Referenti", async () => {
    const p = await condiviso();
    await daFuori(p);
    // Su un Annuncio Aperto, Nascondere chiuderebbe le Adesioni da fuori.
    await sql(bruno, "select concludi_proposta($1, 'Fatto')", p);
    await sql(anna, "select nascondi_annuncio($1, true)", p);
    expect(await sql(carla, "select * from aderenti_da_fuori()")).toEqual([]);
    expect(await sql(bruno, "select nome from aderenti_da_fuori()")).toEqual([{ nome: "Gino B." }]);
    expect(await sql(anna, "select nome from aderenti_da_fuori()")).toEqual([{ nome: "Gino Bianchi" }]);
  });
});

describe("Un client non crea e non cambia un'Adesione da fuori", () => {
  it("né la propria, né quella degli altri, né chiamando le funzioni del server", async () => {
    const p = await condiviso(), libera = await condiviso();
    await daFuori(p);
    const [{ persona_id }] = await db.admin("select persona_id from adesioni where persona_id is not null");
    for (const chi of [anna, bruno, carla]) {
      for (const testo of [
        `insert into adesioni (annuncio_id, persona_id) values ('${libera}', ${persona_id})`,
        `insert into adesioni (annuncio_id, utente_id, persona_id) values ('${libera}', '${chi}', ${persona_id})`,
        `update adesioni set utente_id = '${chi}' where persona_id is not null`,
        `select registra_adesione_da_fuori('${altra}', '${libera}', '${persona}', 'A', 'B', true, now())`,
        `select togli_adesione_altrui('${altra}', '${p}', '${persona}', false)`,
        `select aderenti_per('${altra}', '${p}', '${persona}')`,
        `select prepara_adesione_altrove('${chi}', '${altra}', '${p}', now())`,
        "select persona from adesioni_altrove",
        "delete from adesioni_altrove",
      ]) await expect(sql(chi, testo), testo).rejects.toThrow(/permission denied/);
      await sql(chi, "delete from adesioni where persona_id is not null");
    }
    expect(await adesione(p)).toBeDefined();
  });

  it("nemmeno l'amministrazione può dare un'Adesione a tutti e due", async () => {
    await daFuori(await condiviso());
    await expect(db.admin("update adesioni set utente_id = $1 where persona_id is not null", [carla]))
      .rejects.toThrow(/adesione_di_uno_solo/);
  });
});

describe("Togliere chi ha aderito da fuori", () => {
  it("possono farlo i Referenti, non l'Autore; il nome non resta", async () => {
    const p = await condiviso();
    await daFuori(p);
    const id = await adesione(p);
    for (const chi of [bruno, carla])
      await expect(sql(chi, "select togli_adesione_da_fuori($1)", id)).rejects.toThrow("Solo un Referente");
    await sql(anna, "select togli_adesione_da_fuori($1)", id);
    expect(await adesione(p)).toBeUndefined();
    expect(await persone()).toEqual([]);
  });

  it("non vale per le Adesioni interne né per gli Annunci chiusi", async () => {
    const p = await condiviso();
    await daFuori(p);
    const [{ id: interna }] = await db.admin("select id from adesioni where utente_id = $1", [bruno]);
    await expect(sql(anna, "select togli_adesione_da_fuori($1)", interna)).rejects.toThrow("non c'è più");
    await sql(bruno, "select concludi_proposta($1, 'Fatto')", p);
    await expect(sql(anna, "select togli_adesione_da_fuori($1)", await adesione(p))).rejects.toThrow("non c'è più");
  });

  it("se ha un'altra Adesione della stessa Proposta il nome resta", async () => {
    const p = await condiviso(), r = await condiviso("esperto", p);
    await daFuori(p);
    await daFuori(r);
    await sql(anna, "select togli_adesione_da_fuori($1)", await adesione(p));
    expect(await persone()).toEqual([{ nome: "Gino" }]);
  });
});

describe("Conversazioni", () => {
  const priva = (r: string) => `select k.id from conversazioni k join adesioni ad on ad.id = k.adesione_id where ad.annuncio_id = '${r}'`;

  it("rispondere a una Richiesta da fuori apre la Conversazione privata, che gli estranei non vedono", async () => {
    const r = await condiviso("esperto");
    await daFuori(r);
    await daFuori(r);
    const [{ id }, ...altre] = await sql(bruno, priva(r));
    expect(altre).toEqual([]);
    expect(await sql(anna, priva(r))).toEqual([{ id }]);
    expect(await sql(carla, priva(r))).toEqual([]);
    await sql(bruno, "insert into messaggi (conversazione_id, testo) values ($1, 'Ciao')", id);
    await expect(sql(carla, "insert into messaggi (conversazione_id, testo) values ($1, 'Ciao')", id)).rejects.toThrow(/row-level/);
    expect(await sql(carla, "select * from messaggi_non_letti()")).toEqual([]);
  });

  it("aderire a una Proposta da fuori non fa entrare nessun altro nella Conversazione di gruppo", async () => {
    const p = await condiviso();
    await daFuori(p);
    const gruppo = "select id from conversazioni where proposta_id = $1";
    expect(await sql(bruno, gruppo, p)).toHaveLength(1);
    expect(await sql(carla, gruppo, p)).toEqual([]);
  });

  it("tolta l'Adesione sparisce anche la Conversazione privata", async () => {
    const r = await condiviso("materiale");
    await daFuori(r);
    await sql(anna, "select togli_adesione_da_fuori($1)", await adesione(r));
    expect(await sql(anna, priva(r))).toEqual([]);
  });
});

describe("Quando qualcuno esce", () => {
  it("se l'Autore elimina l'account, l'Annuncio si ritira e chi viene da fuori resta nella storia", async () => {
    const p = await condiviso();
    await daFuori(p);
    await sql(bruno, "select elimina_account()");
    expect(await sql(anna, "select stato from annunci")).toEqual([{ stato: "ritirato" }]);
    expect(await sql(anna, "select nome from aderenti_da_fuori()")).toEqual([{ nome: "Gino Bianchi" }]);
  });

  it("se esce un altro Membro, le Adesioni da fuori non cambiano", async () => {
    const p = await condiviso();
    await daFuori(p);
    await sql(carla, "insert into adesioni (annuncio_id, utente_id) values ($1, $2)", p, carla);
    await sql(anna, "select rimuovi_membro($1)", carla);
    expect(await adesione(p)).toBeDefined();
  });
});
