// Gli account non usati da 12 mesi e quelli senza profilo si eliminano da soli.
import { beforeEach, describe, expect, it } from "vitest";
import { createDb, type Db } from "./db";

let db: Db;
let anna: string, bruno: string, carla: string;
beforeEach(async () => {
  db = await createDb();
  [anna, bruno, carla] = await Promise.all(["Anna", "Bruno", "Carla"].map((n) => db.utente(n)));
  await db.primoReferente(anna);
});
const sql = (chi: string | null, testo: string, ...args: unknown[]) => db.as(chi, (q) => q(testo, args));
const registra = (chi: string | null) => sql(chi, "select registra_utilizzo()");
const usata = (chi: string, quando: string) => db.admin(
  `insert into utilizzi values ($1, current_date - $2::interval) on conflict (utente_id) do update set il = excluded.il`, [chi, quando]);
const fa = (chi: string) => db.admin("select current_date - il as giorni from utilizzi where utente_id = $1", [chi]);
const elimina = () => db.admin("select elimina_account_inutilizzati(now())");
const membri = async () => (await db.admin("select nome from profili order by nome")).map((r) => r.nome);

describe("Ultimo utilizzo", () => {
  it("aprire la bacheca lo aggiorna, e nello stesso giorno non riscrive niente", async () => {
    await usata(bruno, "30 days");
    await registra(bruno);
    expect(await fa(bruno)).toEqual([{ giorni: 0 }]);
    const versione = () => db.admin("select xmin::text from utilizzi where utente_id = $1", [bruno]);
    const prima = await versione();
    await registra(bruno);
    expect(await versione()).toEqual(prima);
  });

  it("nessuno cambia o legge quello di altri, nemmeno un Referente; senza profilo non si registra niente", async () => {
    await usata(bruno, "30 days");
    await registra(anna);
    expect(await fa(bruno)).toEqual([{ giorni: 30 }]);
    for (const testo of ["select * from utilizzi", "update utilizzi set il = current_date", "insert into utilizzi (utente_id) values (gen_random_uuid())"])
      await expect(sql(anna, testo), testo).rejects.toThrow(/permission denied/);
    const dario = await db.account("Dario");
    await registra(dario);
    expect(await fa(dario)).toEqual([]);
    await expect(registra(null)).rejects.toThrow(/permission denied/);
  });
});

describe("Eliminazione giornaliera", () => {
  it("elimina chi non usa la bacheca da oltre 12 mesi, Referenti compresi, e nessun altro", async () => {
    await usata(anna, "12 months 1 day");
    await usata(bruno, "12 months");
    await elimina();
    expect(await membri()).toEqual(["Bruno", "Carla"]);
    expect(await db.admin("select 1 from auth.users where id = $1", [anna])).toEqual([]);
  });

  it("di chi non ha mai registrato un utilizzo conta l'iscrizione", async () => {
    await db.admin("update profili set created_at = now() - interval '13 months' where id = $1", [carla]);
    await elimina();
    expect(await membri()).toEqual(["Anna", "Bruno"]);
  });

  it("vale come l'eliminazione volontaria: Annunci Aperti Ritirati, Racconti sotto «Utente rimosso», e un Referente può aggiungerla di nuovo", async () => {
    const pubblica = async (titolo: string) =>
      (await sql(bruno, "insert into annunci (tipo, titolo, autore_id) values ('proposta', $1, $2) returning id", titolo, bruno))[0].id;
    await pubblica("Orto");
    await sql(bruno, "select concludi_proposta($1, 'Bello')", await pubblica("Teatro"));
    await usata(bruno, "13 months");
    await elimina();
    expect(await db.admin("select titolo, stato, autore_id, racconto from annunci order by titolo")).toEqual([
      { titolo: "Orto", stato: "ritirato", autore_id: null, racconto: null },
      { titolo: "Teatro", stato: "concluso", autore_id: null, racconto: "Bello" },
    ]);
    await sql(anna, "select * from aggiungi_persone($1)", JSON.stringify([{ nome: "Bruno", cognome: "Rossi", email: "bruno@scuola.test" }]));
  });

  it("elimina chi non completa il profilo entro 30 giorni dall'ultima password, non i più recenti né chi ha un profilo", async () => {
    const [vecchio, recente] = [await db.account("Dario"), await db.account("Elena")];
    const password = (chi: string, quando: string) =>
      db.admin("update accessi set password_il = now() - $2::interval where utente_id = $1", [chi, quando]);
    await password(vecchio, "30 days 1 minute");
    await password(recente, "29 days 23 hours");
    await password(carla, "2 years");
    await elimina();
    expect((await db.admin("select email from auth.users order by email")).map((r) => r.email.split("@")[0])).toEqual(["Anna", "Bruno", "Carla", "Elena"]);
  });

  it("dopo 30 giorni la password provvisoria di un Membro non vale più, quella scelta sì", async () => {
    await sql(anna, "select * from nuova_password($1)", bruno);
    await db.admin("update auth.users set encrypted_password = 'x' where id = $1", [carla]);
    const valide = async () => (await db.admin("select email from auth.users where encrypted_password is not null order by email")).map((r) => r.email.split("@")[0]);
    await elimina();
    expect(await valide()).toEqual(["Bruno", "Carla"]);
    await db.admin("update accessi set password_il = now() - interval '31 days'");
    await elimina();
    expect(await valide()).toEqual(["Carla"]);
    expect(await membri()).toEqual(["Anna", "Bruno", "Carla"]);
  });

  it("è pianificata ogni giorno, e nessun client può avviarla", async () => {
    expect(await db.admin("select schedule, command from cron.job where jobname = 'account-inutilizzati'")).toEqual([
      { schedule: "40 3 * * *", command: "select public.elimina_account_inutilizzati(now())" },
    ]);
    for (const chi of [anna, bruno, null])
      await expect(sql(chi, "select elimina_account_inutilizzati(now())")).rejects.toThrow(/permission denied/);
  });
});
