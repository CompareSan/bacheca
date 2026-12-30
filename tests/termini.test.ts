// Accettazione delle condizioni d'uso: il database tiene la versione accettata e quando.
import { beforeEach, describe, expect, it } from "vitest";
import { createDb, type Db } from "./db";

let db: Db;
let anna: string, bruno: string;

beforeEach(async () => {
  db = await createDb();
  [anna, bruno] = await Promise.all(["Anna", "Bruno"].map((n) => db.utente(n)));
});

const accetta = (chi: string | null, versione: string) =>
  db.as(chi, (q) => q("select accetta_termini($1)", [versione]));
const termini = async (id: string) =>
  (await db.admin("select termini_versione, termini_accettati_il from profili where id = $1", [id]))[0];

describe("Condizioni d'uso", () => {
  it("un profilo appena completato non ha accettato nessuna versione", async () => {
    expect(await termini(anna)).toEqual({ termini_versione: null, termini_accettati_il: null });
  });

  it("accettare salva la versione e il momento", async () => {
    const prima = Date.now();
    await accetta(anna, "0.1");
    const t = await termini(anna);
    expect(t.termini_versione).toBe("0.1");
    expect(new Date(t.termini_accettati_il).getTime()).toBeGreaterThanOrEqual(prima - 1000);
  });

  it("rifiuta una versione vuota", async () => {
    await expect(accetta(anna, "")).rejects.toThrow(/Versione/);
    await expect(accetta(anna, "   ")).rejects.toThrow(/Versione/);
    expect((await termini(anna)).termini_versione).toBeNull();
  });

  it("rifiuta chi non ha fatto l'accesso", async () => {
    await expect(accetta(null, "0.1")).rejects.toThrow(/permission denied/);
  });

  it("un Utente non può cambiare i campi delle condizioni di un altro Utente", async () => {
    await accetta(bruno, "0.1");
    const prima = await termini(bruno);
    await expect(
      db.as(anna, (q) => q("update profili set termini_versione = '9.9', termini_accettati_il = now() where id = $1", [bruno])),
    ).rejects.toThrow(/permission denied/);
    expect(await termini(bruno)).toEqual(prima);
  });

  it("nemmeno i propri: la data la decide il server", async () => {
    await expect(
      db.as(anna, (q) => q("update profili set termini_accettati_il = '2020-01-01' where id = $1", [anna])),
    ).rejects.toThrow(/permission denied/);
  });
});
