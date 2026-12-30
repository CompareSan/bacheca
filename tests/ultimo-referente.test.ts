// L'ultimo Referente non lascia la bacheca scoperta per sbaglio.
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
const lascia = (chi: string | null) => sql(chi, "select lascia_incarico()");
const rimuovi = (chi: string, utente: string) => sql(chi, "select rimuovi_membro($1)", utente);
const referenti = async () => (await db.admin("select nome from profili where referente order by nome")).map((r) => r.nome);

describe("Lasciare l'incarico", () => {
  it("se c'è un altro Referente si lascia, e si resta Membro del Personale", async () => {
    await db.primoReferente(bruno);
    await lascia(anna);
    expect(await sql(anna, "select personale, referente from profili where id = $1", anna)).toEqual([{ personale: true, referente: false }]);
    expect(await referenti()).toEqual(["Bruno"]);
    await expect(sql(anna, "select imposta_personale($1, true)", carla)).rejects.toThrow(/Solo un Referente/);
  });

  it("l'ultimo no: deve prima nominarne un altro", async () => {
    await expect(lascia(anna)).rejects.toThrow("Sei l'unico Referente: prima di lasciare l'incarico nominane un altro");
    await sql(anna, "select imposta_personale($1, true)", bruno);
    await sql(anna, "select nomina_referente($1)", bruno);
    await lascia(anna);
    await expect(lascia(bruno)).rejects.toThrow(/unico Referente/);
    expect(await referenti()).toEqual(["Bruno"]);
  });

  it("chi non è Referente non ha niente da lasciare", async () => {
    await expect(lascia(carla)).rejects.toThrow("Non sei un Referente");
    await expect(lascia(null)).rejects.toThrow(/permission denied/);
    await expect(sql(anna, "select ultimo_referente($1)", anna)).rejects.toThrow(/permission denied/);
  });
});

describe("Rimuovere l'ultimo Referente", () => {
  it("non si può, neanche da soli", async () => {
    await expect(rimuovi(anna, anna)).rejects.toThrow("È l'unico Referente: prima di rimuoverlo nominane un altro");
    expect(await referenti()).toEqual(["Anna"]);
  });

  it("finché ce n'è un altro, un Referente ne rimuove un altro", async () => {
    await db.primoReferente(bruno);
    await rimuovi(anna, bruno);
    expect(await referenti()).toEqual(["Anna"]);
    await rimuovi(anna, carla); // chi non è Referente si rimuove sempre
  });
});

it("l'ultimo Referente può sempre eliminare l'account: la bacheca va in sola lettura", async () => {
  await sql(anna, "select elimina_account()");
  expect(await referenti()).toEqual([]);
  await expect(sql(bruno, "insert into annunci (tipo, titolo, autore_id) values ('proposta', 'Orto', $1)", bruno)).rejects.toThrow(/row-level security/);
});
