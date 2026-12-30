// Email e password sul server della Scuola: chi crea gli account, chi cambia le password (ADR 0006).
import { beforeEach, describe, expect, it } from "vitest";
import { createDb, type Db } from "./db";

const NUOVA = "mare cielo terra";
let db: Db;
let anna: string, bruno: string;
beforeEach(async () => {
  db = await createDb();
  [anna, bruno] = await Promise.all(["Anna", "Bruno"].map((n) => db.utente(n)));
  await db.primoReferente(anna);
});
const sql = (chi: string | null, testo: string, ...args: unknown[]) => db.as(chi, (q) => q(testo, args));
const persona = (nome: string, altro: object = {}) => ({ nome, cognome: "Neri", email: `${nome}@volta.it`, ...altro });
const aggiungi = (persone: unknown, chi = anna) => sql(chi, "select * from aggiungi_persone($1)", JSON.stringify(persone));
const idDi = async (email: string) => (await db.admin("select id from auth.users where email = $1", [email]))[0]?.id as string;
/** Ciò che fa Supabase Auth quando qualcuno prova a entrare. */
const entra = async (email: string, password: string): Promise<boolean> => {
  const [u] = await db.admin(
    "select id, coalesce(encrypted_password = extensions.crypt($2, encrypted_password), false) as giusta from auth.users where email = $1", [email, password]);
  const [{ r }] = await db.admin("select verifica_password(jsonb_build_object('user_id', $1::text, 'valid', $2::boolean)) as r", [u.id, u.giusta]);
  return u.giusta && r.decision === "continue";
};
const cambia = async (chi: string | null, attuale: string, nuova = NUOVA) =>
  (await sql(chi, "select cambia_password($1, $2) as ok", attuale, nuova))[0].ok;
const completa = (chi: string) => sql(chi, "select completa_profilo('Carla', 'Neri', '2000-01-01')");
const daCambiare = async (chi: string) => (await sql(chi, "select password_da_cambiare() as si"))[0].si;

/** Una persona aggiunta da Anna, con la sua password provvisoria. */
async function carla() {
  const [{ email, password }] = await aggiungi([persona("carla")]);
  return { id: await idDi(email), email, password: password as string };
}

describe("Aggiungere persone", () => {
  it("dà a ognuna una password provvisoria diversa, con cui entra, sceglie la propria e completa il profilo", async () => {
    const nuove = await aggiungi([persona(" Carla ", { email: " Carla@Volta.it " }), persona("Dario")]);
    expect(nuove).toEqual([
      { nome: "Carla", cognome: "Neri", email: "carla@volta.it", password: expect.stringMatching(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/) },
      { nome: "Dario", cognome: "Neri", email: "dario@volta.it", password: expect.any(String) },
    ]);
    const [{ password }, { password: altra }] = nuove;
    expect(password).not.toBe(altra);
    const id = await idDi("carla@volta.it");
    expect(await entra("carla@volta.it", altra)).toBe(false);
    expect(await entra("carla@volta.it", password)).toBe(true);

    expect(await daCambiare(id)).toBe(true);
    await expect(completa(id)).rejects.toThrow("Prima scegli una password tua");
    expect(await sql(id, "select nome from scuola")).toEqual([]);
    expect(await cambia(id, password)).toBe(true);
    expect(await daCambiare(id)).toBe(false);
    expect(await entra("carla@volta.it", password)).toBe(false);
    expect(await entra("carla@volta.it", NUOVA)).toBe(true);
    await completa(id);
    expect(await sql(id, "select nome from scuola")).toEqual([{ nome: "Scuola di prova" }]);
  });

  it("in chiaro non resta niente", async () => {
    const { password } = await carla();
    const [u] = await db.admin("select encrypted_password from auth.users where email = 'carla@volta.it'");
    expect(u.encrypted_password).toMatch(/^\$2a\$06\$/);
    expect(JSON.stringify(await db.admin("select u.*, a.* from auth.users u join accessi a on a.utente_id = u.id"))).not.toContain(password);
  });

  it("tutte o nessuna: l'errore dice quale riga correggere", async () => {
    const sbagliate: [object, RegExp][] = [
      [persona("Elena", { email: "elena" }), /^Riga 2: Non è un'email: "elena"/],
      [persona("Elena", { email: null }), /^Riga 2: Non è un'email/],
      [persona(" "), /^Riga 2: servono nome/],
      [persona("Elena", { cognome: undefined }), /^Riga 2: servono nome/],
      [persona("Elena (prof)"), /^Riga 2: servono nome/],
      [persona("Dario"), /^Riga 2: C'è già un account con l'email dario@volta\.it/],
      [persona("Bruno", { email: "BRUNO@scuola.test" }), /^Riga 2: C'è già un account/],
    ];
    for (const [riga, errore] of sbagliate) await expect(aggiungi([persona("Dario"), riga])).rejects.toThrow(errore);
    for (const vuoto of [[], {}, null]) await expect(aggiungi(vuoto)).rejects.toThrow("Scrivi almeno una persona");
    await expect(aggiungi(Array(201).fill(persona("X")))).rejects.toThrow(/al massimo 200/);
    expect(await db.admin("select count(*) as n from auth.users")).toEqual([{ n: 2 }]);
  });

  it("chi era stato rimosso si può aggiungere di nuovo, e riparte da studente", async () => {
    await sql(anna, "select imposta_personale($1, true)", bruno);
    await sql(anna, "select rimuovi_membro($1)", bruno);
    expect(await daCambiare(bruno)).toBeNull();
    const [{ password }] = await aggiungi([persona("Bruno", { email: "bruno@scuola.test" })]);
    const id = await idDi("bruno@scuola.test");
    await cambia(id, password);
    await completa(id);
    expect(await sql(id, "select personale, referente from profili where id = $1", id)).toEqual([{ personale: false, referente: false }]);
  });
});

describe("Password dimenticata", () => {
  it("un Referente ne dà una provvisoria: quella di prima e le sessioni aperte non valgono più", async () => {
    const { id, email, password } = await carla();
    await cambia(id, password);
    await completa(id);
    await db.admin("insert into auth.sessions (user_id) values ($1), ($2)", [id, bruno]);
    const [nuova] = await sql(anna, "select * from nuova_password($1)", id);
    expect(nuova).toEqual({ email, password: expect.any(String) });
    expect(await entra(email, NUOVA)).toBe(false);
    expect(await entra(email, nuova.password)).toBe(true);
    expect(await daCambiare(id)).toBe(true);
    expect(await db.admin("select user_id from auth.sessions")).toEqual([{ user_id: bruno }]);
  });

  it("quella di un Referente la rifà solo l'amministrazione", async () => {
    await db.primoReferente(bruno);
    for (const chi of [anna, bruno])
      await expect(sql(anna, "select * from nuova_password($1)", chi)).rejects.toThrow(/È un Referente/);
    const [{ p }] = await db.admin("select nuova_password_da_email(' ANNA@scuola.test ') as p");
    expect(await entra("Anna@scuola.test", p)).toBe(true);
    await expect(db.admin("select nuova_password_da_email('nessuno@volta.it')")).rejects.toThrow(/Nessun account/);
    await expect(sql(anna, "select * from nuova_password(gen_random_uuid())")).rejects.toThrow(/Non è più/);
  });
});

describe("Cambiare la propria password", () => {
  it("serve quella attuale, anche se è provvisoria; le altre sessioni si chiudono", async () => {
    const { id, password } = await carla();
    expect(await cambia(id, "sbagliata!")).toBe(false);
    expect(await daCambiare(id)).toBe(true);
    const [qui] = await db.admin("insert into auth.sessions (user_id) values ($1), ($1) returning id", [id]);
    await db.as(id, async (q) => {
      await q("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ session_id: qui.id })]);
      expect(await q("select cambia_password($1, $2) as ok", [password, NUOVA])).toEqual([{ ok: true }]);
    });
    expect(await db.admin("select id from auth.sessions")).toEqual([qui]);
  });

  it("rifiuta quelle corte, troppo lunghe, uguali a prima o facili da indovinare", async () => {
    const { id, password } = await carla();
    for (const [nuova, errore] of [
      ["", /almeno 10/], ["123456789", /almeno 10/], ["è".repeat(37), /troppo lunga/], [password, /diversa/],
      ["aaaaaaaaaaaa", /si indovina/], ["Carla-2026!", /si indovina/],
    ] as const) await expect(cambia(id, password, nuova), nuova).rejects.toThrow(errore);
    await expect(sql(id, "select cambia_password($1, null)", password)).rejects.toThrow(/almeno 10/);
    expect(await cambia(id, null as never)).toBe(false);
    expect(await entra("carla@volta.it", password)).toBe(true);
  });
});

describe("Troppi tentativi", () => {
  const sbaglia = async (volte: number) => { for (let i = 0; i < volte; i++) await entra("carla@volta.it", "no"); };

  it("dopo 30 password sbagliate in un'ora non vale neanche quella giusta, finché non passa l'ora", async () => {
    const { id, email, password } = await carla();
    await sbaglia(29);
    expect(await entra(email, password)).toBe(true); // e il conto riparte
    await sbaglia(29);
    expect(await cambia(id, "no")).toBe(false); // conta anche chi prova da dentro
    expect(await entra(email, password)).toBe(false);
    expect(await cambia(id, password)).toBe(false);
    await db.admin("update accessi set errori_dal = now() - interval '61 minutes' where utente_id = $1", [id]);
    expect(await entra(email, password)).toBe(true);
  });

  it("una password provvisoria nuova sblocca subito; gli altri account non se ne accorgono", async () => {
    const { id, email } = await carla();
    const [altra] = await aggiungi([persona("Dario")]);
    await sbaglia(30);
    expect(await entra(altra.email, altra.password)).toBe(true);
    const [{ password }] = await sql(anna, "select * from nuova_password($1)", id);
    expect(await entra(email, password)).toBe(true);
  });
});

describe("Chi può", () => {
  it("l'elenco degli account, con le email, lo leggono solo i Referenti", async () => {
    const { id } = await carla();
    const elenco = await sql(anna, "select * from account_della_scuola()");
    expect(elenco).toHaveLength(3);
    expect(elenco).toContainEqual({ id, email: "carla@volta.it", nome: "carla", cognome: "Neri", entrato: false });
    expect(elenco).toContainEqual({ id: bruno, email: "Bruno@scuola.test", nome: "Bruno", cognome: "Rossi", entrato: true });
    expect(await sql(bruno, "select * from account_della_scuola()")).toEqual([]);
  });

  it("solo i Referenti creano account e danno password; il resto è chiuso a ogni client", async () => {
    const { id } = await carla();
    for (const chi of [bruno, id]) {
      await expect(aggiungi([persona("Dario")], chi)).rejects.toThrow(/Solo un Referente/);
      await expect(sql(chi, "select * from nuova_password($1)", bruno)).rejects.toThrow(/Solo un Referente/);
    }
    for (const chi of [anna, bruno, null])
      for (const f of ["crea_account('x@y.it', '', '')", `assegna_password_provvisoria('${bruno}')`, "password_casuale()",
        `tentativo_password('${bruno}', true)`, "verifica_password('{}')", "nuova_password_da_email('bruno@scuola.test')"])
        await expect(sql(chi, `select ${f}`), f).rejects.toThrow(/permission denied/);
    for (const f of ["cambia_password('a', 'b')", "password_da_cambiare()", "aggiungi_persone('[]')", "account_della_scuola()"])
      await expect(sql(null, `select ${f}`), f).rejects.toThrow(/permission denied/);
    for (const testo of ["select * from accessi", "update accessi set errori = 0"])
      await expect(sql(anna, testo), testo).rejects.toThrow(/permission denied/);
  });

  it("finché la Scuola non è configurata non entra nessuno", async () => {
    await db.admin("delete from scuola");
    await expect(completa(await db.account("Dario"))).rejects.toThrow(/La Scuola non è ancora configurata/);
  });
});
