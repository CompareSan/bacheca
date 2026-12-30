// Messaggi non letti (GLOSSARY.md, "Conversazioni") verificati contro Postgres con RLS attiva.
import { beforeEach, describe, expect, it } from "vitest";
import { createDb, type Db } from "./db";

let db: Db;
let anna: string, bruno: string, carla: string;
// Anna è Referente, Bruno e Carla sono Membri.

beforeEach(async () => {
  db = await createDb();
  [anna, bruno, carla] = await Promise.all(["Anna", "Bruno", "Carla"].map((n) => db.utente(n)));
  await db.primoReferente(anna);
}, 30_000);

const pubblica = (chi: string, tipo: "proposta" | "esperto" | "materiale" = "proposta", proposta: string | null = null) =>
  db.as(chi, async (q) => {
    const [r] = await q(
      "insert into annunci (tipo, titolo, autore_id, proposta_id) values ($1, $2, $3, $4) returning id",
      [tipo, `Annuncio ${tipo}`, chi, proposta],
    );
    return r.id as string;
  });
const aderisci = (chi: string, id: string) =>
  db.as(chi, (q) => q("insert into adesioni (annuncio_id, utente_id) values ($1, $2)", [id, chi]));
const conversazioneDi = async (proposta: string) =>
  (await db.admin("select id from conversazioni where proposta_id = $1", [proposta]))[0].id as string;
const privataDi = async (richiesta: string, offerente: string) =>
  (
    await db.admin(
      `select k.id from conversazioni k join adesioni ad on ad.id = k.adesione_id
       where ad.annuncio_id = $1 and ad.utente_id = $2`,
      [richiesta, offerente],
    )
  )[0].id as string;
const scrivi = (chi: string, conv: string, testo = "Ciao") =>
  db.as(chi, (q) =>
    q("insert into messaggi (conversazione_id, autore_id, testo) values ($1, $2, $3)", [conv, chi, testo]),
  );
const segnaLetta = (chi: string, conv: string) =>
  db.as(chi, (q) => q("select segna_conversazione_letta($1)", [conv]));

interface NonLetti {
  conversazione_id: string;
  annuncio_id: string;
  adesione_id: number | null;
  non_letti: number;
}
/** I conteggi dei non letti di chi, per Conversazione. */
const nonLetti = (chi: string) =>
  db.as(chi, (q) =>
    q<NonLetti>("select conversazione_id, annuncio_id, adesione_id, non_letti from messaggi_non_letti()"),
  );
/** Quanti non letti ha chi nella Conversazione (0 se non compare). */
const quanti = async (chi: string, conv: string) =>
  (await nonLetti(chi)).find((r) => r.conversazione_id === conv)?.non_letti ?? 0;

describe("Messaggi non letti", () => {
  it("i Messaggi degli altri contano, i propri no", async () => {
    const p = await pubblica(anna);
    const conv = await conversazioneDi(p);
    await aderisci(bruno, p);
    await scrivi(anna, conv);
    await scrivi(anna, conv);
    await scrivi(bruno, conv);
    expect(await quanti(bruno, conv)).toBe(2);
    expect(await quanti(anna, conv)).toBe(1);
  });

  it("segnata come letta, il conteggio torna a zero; i Messaggi successivi contano di nuovo", async () => {
    const p = await pubblica(anna);
    const conv = await conversazioneDi(p);
    await aderisci(bruno, p);
    await scrivi(anna, conv);
    await scrivi(anna, conv);
    await segnaLetta(bruno, conv);
    expect(await quanti(bruno, conv)).toBe(0);
    expect(await quanti(anna, conv)).toBe(0);

    await scrivi(anna, conv, "Novità");
    expect(await quanti(bruno, conv)).toBe(1);
    await segnaLetta(bruno, conv);
    expect(await quanti(bruno, conv)).toBe(0);
  });

  it("segnare come letta riguarda solo chi la apre", async () => {
    const p = await pubblica(anna);
    const conv = await conversazioneDi(p);
    await aderisci(bruno, p);
    await aderisci(carla, p);
    await scrivi(anna, conv);
    await segnaLetta(bruno, conv);
    expect(await quanti(carla, conv)).toBe(1);
  });

  it("i Messaggi Nascosti non contano", async () => {
    const p = await pubblica(anna);
    const conv = await conversazioneDi(p);
    await aderisci(bruno, p);
    await scrivi(anna, conv, "Visibile");
    await db.admin("insert into messaggi (conversazione_id, autore_id, testo, nascosto) values ($1, $2, 'Nascosto', true)", [
      conv,
      anna,
    ]);
    expect(await quanti(bruno, conv)).toBe(1);
  });

  it("i Messaggi Nascosti non contano nemmeno per un Referente che partecipa", async () => {
    const p = await pubblica(bruno);
    const conv = await conversazioneDi(p);
    await aderisci(anna, p);
    await aderisci(carla, p);
    await scrivi(carla, conv, "Visibile");
    await scrivi(carla, conv, "Da nascondere");
    const [{ id }] = await db.admin("select id from messaggi where conversazione_id = $1 and testo = 'Da nascondere'", [
      conv,
    ]);
    await db.as(anna, (q) => q("select nascondi_messaggio($1, true)", [id]));
    expect(await quanti(anna, conv)).toBe(1);
    expect(await quanti(bruno, conv)).toBe(1);
  });

  it("le Conversazioni che non si possono leggere non contano", async () => {
    const p = await pubblica(anna);
    const conv = await conversazioneDi(p);
    await aderisci(bruno, p);
    await scrivi(anna, conv);
    expect(await quanti(carla, conv)).toBe(0); // non partecipa

    await db.as(bruno, (q) => q("delete from adesioni where annuncio_id = $1 and utente_id = $2", [p, bruno]));
    expect(await quanti(bruno, conv)).toBe(0); // ha tolto l'Adesione
  });

  it("mentre l'Annuncio è Nascosto, chi partecipa (non Autore) non ha non letti", async () => {
    const p = await pubblica(bruno);
    const conv = await conversazioneDi(p);
    await aderisci(carla, p);
    await scrivi(bruno, conv);
    expect(await quanti(carla, conv)).toBe(1);
    await db.as(anna, (q) => q("select nascondi_annuncio($1, true)", [p]));
    expect(await quanti(carla, conv)).toBe(0);
  });

  it("un Referente che legge una Conversazione a cui non partecipa non ha non letti", async () => {
    const p = await pubblica(bruno);
    const conv = await conversazioneDi(p);
    await scrivi(bruno, conv);
    expect(await db.as(anna, (q) => q("select testo from messaggi where conversazione_id = $1", [conv]))).toHaveLength(1);
    expect(await quanti(anna, conv)).toBe(0);
  });

  it("non si segna come letta una Conversazione che non si può leggere", async () => {
    const p = await pubblica(anna);
    await expect(segnaLetta(carla, await conversazioneDi(p))).rejects.toThrow(/non disponibile/);
  });

  it("una Conversazione privata ha il suo conteggio, con la Richiesta e l'Adesione per i badge", async () => {
    const p = await pubblica(carla);
    const r = await pubblica(anna, "esperto", p);
    await aderisci(bruno, r);
    const conv = await privataDi(r, bruno);
    await scrivi(bruno, conv, "Mi offro");
    const [{ id: adesione }] = await db.admin("select id from adesioni where annuncio_id = $1 and utente_id = $2", [
      r,
      bruno,
    ]);

    // Anna (Autrice della Richiesta) e Carla (Autrice della Proposta collegata) partecipano.
    for (const chi of [anna, carla]) {
      const riga = (await nonLetti(chi)).find((x) => x.conversazione_id === conv);
      expect(riga).toEqual({ conversazione_id: conv, annuncio_id: r, adesione_id: Number(adesione), non_letti: 1 });
    }
    expect(await quanti(bruno, conv)).toBe(0);
  });

  it("la Conversazione di gruppo riporta la Proposta, senza Adesione", async () => {
    const p = await pubblica(anna);
    const conv = await conversazioneDi(p);
    await aderisci(bruno, p);
    await scrivi(anna, conv);
    expect(await nonLetti(bruno)).toEqual([{ conversazione_id: conv, annuncio_id: p, adesione_id: null, non_letti: 1 }]);
  });
});
