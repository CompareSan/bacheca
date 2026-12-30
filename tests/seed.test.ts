import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createDb } from "./db";

it("il seed demo si carica e rispetta le regole", async () => {
  const db = await createDb();
  await db.pg.exec(readFileSync(join(import.meta.dirname, "..", "supabase", "seed.sql"), "utf8"));
  const [r] = await db.admin(`select
    count(*) filter (where stato = 'aperto') as aperti,
    count(*) filter (where stato = 'concluso') as conclusi from annunci`);
  expect(r).toEqual({ aperti: 11, conclusi: 2 });
  const me = await db.account("Io");
  await db.as(me, (q) => q("select completa_profilo('Io', 'Stesso', '2000-01-01')"));
  expect(await db.as(me, (q) => q("select nome from scuola"))).toEqual([{ nome: "Scuola demo" }]);
  expect(await db.as(me, (q) => q("select nome, cognome from profili where referente"))).toEqual([{ nome: "Giulia", cognome: "Ferri" }]);
  expect(await db.as(me, (q) => q("select nome, cognome from profili where personale order by nome"))).toEqual([{ nome: "Giulia", cognome: "Ferri" }, { nome: "Marco", cognome: "De Santis" }]);
  expect(await db.as(me, (q) => q("select id from annunci"))).toHaveLength(13);
  expect(await db.as(me, (q) => q("select id from copie"))).toHaveLength(3);
});

it("con la password del README si entra come ogni persona della Scuola demo, e solo in una bacheca vuota", async () => {
  const leggi = (...p: string[]) => readFileSync(join(import.meta.dirname, "..", ...p), "utf8");
  expect(leggi("README.md")).toContain("`giulia@demo.local`, password `prova-bacheca`");
  const db = await createDb();
  const seed = leggi("supabase", "seed.sql");
  await db.pg.exec(seed);
  expect(await db.admin(`select count(*) as quanti from auth.users u join accessi a on a.utente_id = u.id
    where not a.provvisoria and u.encrypted_password = extensions.crypt('prova-bacheca', u.encrypted_password)`)).toEqual([{ quanti: 6 }]);
  await expect(db.pg.exec(seed)).rejects.toThrow(/C'è già|c'è già/i);
});
