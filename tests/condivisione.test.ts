// Chiedere, approvare e interrompere la condivisione di un Annuncio (GLOSSARY.md, "Condiviso"),
// chiamando il database come un dato Utente.
import { beforeEach, describe, expect, it } from "vitest";
import { createDb, type Db } from "./db";

let db: Db;
let anna: string, bruno: string, carla: string;
// Anna è Referente, Bruno e Carla sono studenti.

beforeEach(async () => {
  db = await createDb();
  [anna, bruno, carla] = await Promise.all(["Anna", "Bruno", "Carla"].map((n) => db.utente(n)));
  await db.primoReferente(anna);
  await db.entraInFederazione();
});

const pubblica = (chi: string, tipo: "proposta" | "esperto" | "materiale", proposta: string | null = null): Promise<string> =>
  db.as(chi, async (q) => {
    const [r] = await q(
      "insert into annunci (tipo, titolo, autore_id, proposta_id) values ($1, 'Robotica', $2, $3) returning id",
      [tipo, chi, proposta],
    );
    return r.id;
  });
const rpc = (chi: string | null, fn: string, ...args: unknown[]) =>
  db.as(chi, (q) => q(`select ${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")})`, args));
/** Le domande su un Annuncio che `chi` può vedere, dalla prima all'ultima. */
const domande = (chi: string, annuncio: string) =>
  db.as(chi, (q) => q("select * from condivisioni where annuncio_id = $1 order by id", [annuncio]));
const ultima = async (chi: string, annuncio: string) => (await domande(chi, annuncio)).at(-1);
const stato = async (annuncio: string) => (await ultima(anna, annuncio))?.stato;

const chiedi = (chi: string, annuncio: string) => rpc(chi, "chiedi_condivisione", annuncio);
const approva = async (chi: string, annuncio: string) =>
  rpc(chi, "approva_condivisione", (await ultima(anna, annuncio)).id);
async function condividi(autore: string, annuncio: string) {
  await chiedi(autore, annuncio);
  await approva(anna, annuncio);
}

describe("Domanda di condivisione", () => {
  it("l'Autore chiede, un Referente approva, e resta scritto chi e quando", async () => {
    const p = await pubblica(bruno, "proposta");
    await chiedi(bruno, p);
    expect(await ultima(bruno, p)).toMatchObject({ stato: "in_attesa", decisa_da: null, decisa_il: null });

    await approva(anna, p);
    expect(await ultima(bruno, p)).toMatchObject({ stato: "approvata", decisa_da: anna, decisa_il: expect.any(Date) });
    await rpc(bruno, "interrompi_condivisione", p);
    expect(await ultima(anna, p)).toMatchObject({ stato: "interrotta", decisa_da: anna, decisa_il: expect.any(Date) });
  });

  it("un rifiuto ha sempre un motivo, che l'Autore legge; poi può chiedere di nuovo", async () => {
    const p = await pubblica(bruno, "proposta");
    await chiedi(bruno, p);
    const { id } = await ultima(anna, p);
    for (const vuoto of ["", " \n\t ", null])
      await expect(rpc(anna, "rifiuta_condivisione", id, vuoto)).rejects.toThrow("Scrivi il motivo del rifiuto");
    await expect(rpc(anna, "rifiuta_condivisione", id, "x".repeat(301))).rejects.toThrow("al massimo 300 caratteri");

    await rpc(anna, "rifiuta_condivisione", id, " C'è il numero di telefono ");
    expect(await ultima(bruno, p)).toMatchObject({ stato: "rifiutata", decisa_da: anna, motivo: "C'è il numero di telefono" });
    await expect(approva(anna, p)).rejects.toThrow("non è più in attesa");

    await chiedi(bruno, p);
    expect((await domande(bruno, p)).map((d) => d.stato)).toEqual(["rifiutata", "in_attesa"]);
  });

  it("l'Autore annulla una domanda in attesa, e nessuno può più approvarla", async () => {
    const p = await pubblica(bruno, "proposta");
    await chiedi(bruno, p);
    await expect(rpc(carla, "annulla_condivisione", p)).rejects.toThrow("Non c'è una tua domanda in attesa");
    await rpc(bruno, "annulla_condivisione", p);
    await expect(approva(anna, p)).rejects.toThrow("non è più in attesa");
    expect(await stato(p)).toBe("annullata");
  });

  it("chiede solo l'Autore, una domanda alla volta", async () => {
    const p = await pubblica(bruno, "proposta");
    for (const altro of [carla, anna]) await expect(chiedi(altro, p)).rejects.toThrow("Solo l'Autore");
    await chiedi(bruno, p);
    await expect(chiedi(bruno, p)).rejects.toThrow("già");
    await approva(anna, p);
    await expect(chiedi(bruno, p)).rejects.toThrow("già");
  });

  it("solo un Referente risponde, anche su un proprio Annuncio", async () => {
    const p = await pubblica(bruno, "proposta");
    await chiedi(bruno, p);
    const { id } = await ultima(anna, p);
    for (const chi of [bruno, carla]) {
      await expect(rpc(chi, "approva_condivisione", id)).rejects.toThrow("Solo un Referente");
      await expect(rpc(chi, "rifiuta_condivisione", id, "No")).rejects.toThrow("Solo un Referente");
    }
    const sua = await pubblica(anna, "proposta");
    await condividi(anna, sua);
    expect(await ultima(anna, sua)).toMatchObject({ stato: "approvata", decisa_da: anna });
  });

  it("domande e motivi li vedono solo l'Autore e i Referenti; che un Annuncio è Condiviso, tutti i Membri", async () => {
    const p = await pubblica(bruno, "proposta");
    await chiedi(bruno, p);
    expect(await domande(carla, p)).toEqual([]);
    await rpc(anna, "rifiuta_condivisione", (await ultima(anna, p)).id, "Manca il luogo");
    expect(await domande(carla, p)).toEqual([]);
    await condividi(bruno, p);
    expect((await domande(carla, p)).map((d) => d.stato)).toEqual(["approvata"]);
  });

  it("nessuno scrive le domande senza passare dalle regole", async () => {
    const p = await pubblica(bruno, "proposta");
    await chiedi(bruno, p);
    for (const sql of [
      `insert into condivisioni (annuncio_id) values ('${p}')`,
      "update condivisioni set stato = 'approvata', decisa_il = now()",
      "delete from condivisioni",
      `select chiudi_condivisione('${p}')`,
    ])
      for (const chi of [bruno, anna]) await expect(db.as(chi, (q) => q(sql))).rejects.toThrow(/permission denied/);
    await expect(rpc(null, "chiedi_condivisione", p)).rejects.toThrow(/permission denied/);
    await expect(db.as(null, (q) => q("select * from condivisioni"))).rejects.toThrow(/permission denied/);
  });
});

describe("Interrompere la condivisione", () => {
  it("la interrompono l'Autore o un Referente, non gli altri", async () => {
    for (const chi of [bruno, anna]) {
      const p = await pubblica(bruno, "proposta");
      await condividi(bruno, p);
      await expect(rpc(carla, "interrompi_condivisione", p)).rejects.toThrow("Solo l'Autore o un Referente");
      await rpc(chi, "interrompi_condivisione", p);
      expect(await stato(p)).toBe("interrotta");
      await expect(rpc(chi, "interrompi_condivisione", p)).rejects.toThrow("non è Condiviso");
    }
  });

  it("chiudere un Annuncio la interrompe e annulla una domanda in attesa", async () => {
    const chiusure: [tipo: "proposta" | "esperto", chiudi: (id: string) => Promise<unknown>][] = [
      ["proposta", (id) => rpc(bruno, "concludi_proposta", id, "Fatto")],
      ["proposta", (id) => rpc(bruno, "ritira_annuncio", id)],
      ["esperto", (id) => rpc(bruno, "segna_soddisfatta", id)],
      ["esperto", (id) => rpc(anna, "nascondi_annuncio", id, true)],
    ];
    for (const [tipo, chiudi] of chiusure) {
      const [condiviso, inAttesa] = [await pubblica(bruno, tipo), await pubblica(bruno, tipo)];
      await condividi(bruno, condiviso);
      await chiedi(bruno, inAttesa);
      await chiudi(condiviso);
      await chiudi(inAttesa);
      expect([await stato(condiviso), await stato(inAttesa)]).toEqual(["interrotta", "annullata"]);
      await expect(chiedi(bruno, condiviso)).rejects.toThrow("solo Annunci Aperti e non Nascosti");
    }
  });

  it("un Annuncio mostrato di nuovo non torna Condiviso da solo", async () => {
    const p = await pubblica(bruno, "proposta");
    await condividi(bruno, p);
    await rpc(anna, "nascondi_annuncio", p, true);
    await rpc(anna, "nascondi_annuncio", p, false);
    expect(await stato(p)).toBe("interrotta");
    await chiedi(bruno, p);
  });

  it("finisce anche quando l'Autore elimina l'account", async () => {
    const p = await pubblica(bruno, "proposta");
    await condividi(bruno, p);
    await rpc(bruno, "elimina_account");
    expect(await stato(p)).toBe("interrotta");
  });

  it("cambiare Luogo e Quando non chiede una nuova approvazione", async () => {
    const p = await pubblica(bruno, "proposta");
    await condividi(bruno, p);
    await rpc(bruno, "modifica_luogo_quando", p, "Aula 3", "lunedì");
    expect((await domande(bruno, p)).map((d) => d.stato)).toEqual(["approvata"]);
  });
});

describe("Richieste collegate", () => {
  it("si condividono solo se è Condivisa la loro Proposta", async () => {
    const p = await pubblica(bruno, "proposta");
    const r = await pubblica(carla, "esperto", p);
    await expect(chiedi(carla, r)).rejects.toThrow("deve prima essere Condivisa la sua Proposta");
    await chiedi(bruno, p);
    await expect(chiedi(carla, r)).rejects.toThrow("deve prima essere Condivisa la sua Proposta");
    await approva(anna, p);
    await condividi(carla, r);
    expect(await stato(r)).toBe("approvata");
  });

  it("smettono di essere Condivise con la Proposta, comunque finisca", async () => {
    for (const finisci of [
      (p: string) => rpc(bruno, "interrompi_condivisione", p),
      (p: string) => rpc(anna, "nascondi_annuncio", p, true),
      (p: string) => rpc(bruno, "concludi_proposta", p, "Fatto"),
    ]) {
      const p = await pubblica(bruno, "proposta");
      await condividi(bruno, p);
      const [r, inAttesa] = [await pubblica(carla, "esperto", p), await pubblica(carla, "materiale", p)];
      await condividi(carla, r);
      await chiedi(carla, inAttesa);
      await finisci(p);
      expect([await stato(p), await stato(r), await stato(inAttesa)]).toEqual(["interrotta", "interrotta", "annullata"]);
    }
  });

  it("interrompere una Richiesta non tocca la Proposta", async () => {
    const p = await pubblica(bruno, "proposta");
    await condividi(bruno, p);
    const r = await pubblica(carla, "esperto", p);
    await condividi(carla, r);
    await rpc(carla, "interrompi_condivisione", r);
    expect([await stato(p), await stato(r)]).toEqual(["approvata", "interrotta"]);
  });
});
