// Conversazioni e Messaggi (GLOSSARY.md, "Conversazioni") verificati contro Postgres con RLS attiva.
import { beforeEach, describe, expect, it } from "vitest";
import { createDb, type Db } from "./db";

let db: Db;
let anna: string, bruno: string, carla: string, dario: string;
// Anna è Referente, Bruno e Carla sono Membri. Dario ha un account ma non un profilo.

beforeEach(async () => {
  db = await createDb();
  [anna, bruno, carla] = await Promise.all(["Anna", "Bruno", "Carla"].map((n) => db.utente(n)));
  dario = await db.account("Dario");
  await db.primoReferente(anna);
});

async function pubblica(chi: string, tipo: "proposta" | "esperto" | "materiale" = "proposta") {
  return db.as(chi, async (q) => {
    const [r] = await q(
      "insert into annunci (tipo, titolo, autore_id) values ($1, $2, $3) returning id",
      [tipo, `Annuncio ${tipo}`, chi],
    );
    return r.id as string;
  });
}
const aderisci = (chi: string, id: string) =>
  db.as(chi, (q) => q("insert into adesioni (annuncio_id, utente_id) values ($1, $2)", [id, chi]));
const togliAdesione = (chi: string, id: string) =>
  db.as(chi, (q) => q("delete from adesioni where annuncio_id = $1 and utente_id = $2", [id, chi]));
const rpc = (chi: string, fn: string, ...args: unknown[]) =>
  db.as(chi, (q) => q(`select ${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")})`, args));

/** La Conversazione di gruppo della Proposta, come la vede chi (undefined se non la vede). */
const conversazione = async (chi: string, proposta: string) =>
  (await db.as(chi, (q) => q("select id from conversazioni where proposta_id = $1", [proposta])))[0]?.id as
    | string
    | undefined;
/** La Conversazione di gruppo della Proposta, letta senza RLS. */
const conversazioneDi = async (proposta: string) =>
  (await db.admin("select id from conversazioni where proposta_id = $1", [proposta]))[0].id as string;
const scrivi = (chi: string, conv: string, testo: string) =>
  db.as(chi, (q) =>
    q("insert into messaggi (conversazione_id, autore_id, testo) values ($1, $2, $3)", [conv, chi, testo]),
  );
const messaggi = (chi: string, conv: string) =>
  db.as(chi, async (q) =>
    (await q("select testo from messaggi where conversazione_id = $1 order by id", [conv])).map((r) => r.testo),
  );

describe("Conversazione di gruppo di una Proposta", () => {
  it("nasce con la Proposta: l'Autore ci scrive e legge subito", async () => {
    const p = await pubblica(anna);
    const conv = await conversazione(anna, p);
    expect(conv).toBeTruthy();
    await scrivi(anna, conv!, "Benvenuti!");
    expect(await messaggi(anna, conv!)).toEqual(["Benvenuti!"]);
  });

  it("chi ha un'Adesione legge e scrive; un Membro senza Adesione non la vede", async () => {
    const p = await pubblica(anna);
    const conv = await conversazioneDi(p);
    await aderisci(bruno, p);
    await scrivi(anna, conv, "Ciao Bruno");
    await scrivi(bruno, conv, "Ciao Anna");
    expect(await messaggi(bruno, conv)).toEqual(["Ciao Bruno", "Ciao Anna"]);

    expect(await conversazione(carla, p)).toBeUndefined();
    expect(await messaggi(carla, conv)).toEqual([]);
    await expect(scrivi(carla, conv, "Posso?")).rejects.toThrow(/row-level security/);
  });

  it("chi non ha un profilo non vede né scrive", async () => {
    const p = await pubblica(anna);
    const conv = await conversazioneDi(p);
    await scrivi(anna, conv, "Solo per la Scuola");
    expect(await conversazione(dario, p)).toBeUndefined();
    expect(await messaggi(dario, conv)).toEqual([]);
    await expect(scrivi(dario, conv, "Intruso")).rejects.toThrow(/row-level security/);
  });

  it("chi toglie l'Adesione perde la Conversazione; chi arriva dopo legge tutta la storia", async () => {
    const p = await pubblica(anna);
    const conv = await conversazioneDi(p);
    await aderisci(bruno, p);
    await scrivi(bruno, conv, "Io ci sono");
    await togliAdesione(bruno, p);
    expect(await conversazione(bruno, p)).toBeUndefined();
    expect(await messaggi(bruno, conv)).toEqual([]);
    await expect(scrivi(bruno, conv, "Ancora qui?")).rejects.toThrow(/row-level security/);

    await scrivi(anna, conv, "Peccato");
    await aderisci(carla, p);
    expect(await messaggi(carla, conv)).toEqual(["Io ci sono", "Peccato"]);
  });

  it("chi è rimosso perde subito la Conversazione, anche di una Proposta già Conclusa", async () => {
    const aperta = await pubblica(anna);
    const conclusa = await pubblica(anna);
    await aderisci(bruno, aperta);
    await aderisci(bruno, conclusa);
    await scrivi(bruno, await conversazioneDi(conclusa), "Bella giornata");
    await rpc(anna, "concludi_proposta", conclusa, "Fatto");

    await rpc(anna, "rimuovi_membro", bruno);
    expect(await conversazione(bruno, aperta)).toBeUndefined();
    expect(await conversazione(bruno, conclusa)).toBeUndefined();
    expect(await messaggi(bruno, await conversazioneDi(conclusa))).toEqual([]);
  });
});

describe("Sola lettura", () => {
  it("dopo che la Proposta è Conclusa o Ritirata si legge ma non si scrive", async () => {
    for (const chiudi of ["concludi", "ritira"] as const) {
      const p = await pubblica(anna);
      const conv = await conversazioneDi(p);
      await aderisci(bruno, p);
      await scrivi(bruno, conv, "Prima della chiusura");
      if (chiudi === "concludi") await rpc(anna, "concludi_proposta", p, "Fatto");
      else await rpc(anna, "ritira_annuncio", p);

      expect(await messaggi(bruno, conv)).toEqual(["Prima della chiusura"]);
      await expect(scrivi(bruno, conv, "Dopo")).rejects.toThrow(/row-level security/);
      await expect(scrivi(anna, conv, "Dopo")).rejects.toThrow(/row-level security/);
    }
  });
});

describe("Messaggi", () => {
  it("vuoti, di soli spazi o oltre 2000 caratteri sono rifiutati; gli spazi ai bordi spariscono", async () => {
    const conv = await conversazioneDi(await pubblica(anna));
    await expect(scrivi(anna, conv, "")).rejects.toThrow(/testo_valido/);
    await expect(scrivi(anna, conv, " \t\n" + String.fromCharCode(160))).rejects.toThrow(/testo_valido/);
    await expect(scrivi(anna, conv, "x".repeat(2001))).rejects.toThrow(/testo_valido/);
    await scrivi(anna, conv, "x".repeat(2000));
    await scrivi(anna, conv, "  ciao  \n");
    expect(await messaggi(anna, conv)).toEqual(["x".repeat(2000), "ciao"]);
  });

  it("non si modificano né si cancellano, e nessuno scrive a nome di un altro", async () => {
    const p = await pubblica(anna);
    const conv = await conversazioneDi(p);
    await aderisci(bruno, p);
    await scrivi(bruno, conv, "Originale");

    await expect(
      db.as(bruno, (q) => q("update messaggi set testo = 'Cambiato' where conversazione_id = $1", [conv])),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.as(bruno, (q) => q("delete from messaggi where conversazione_id = $1", [conv])),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.as(bruno, (q) =>
        q("insert into messaggi (conversazione_id, autore_id, testo) values ($1, $2, 'Sono Anna')", [conv, anna]),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      db.as(bruno, (q) =>
        q("insert into messaggi (conversazione_id, autore_id, testo, nascosto) values ($1, $2, 'x', true)", [
          conv,
          bruno,
        ]),
      ),
    ).rejects.toThrow(/permission denied/);
    // Né si creano Conversazioni a mano
    await expect(
      db.as(bruno, (q) => q("insert into conversazioni (proposta_id) values ($1)", [p])),
    ).rejects.toThrow(/permission denied/);

    expect(await messaggi(anna, conv)).toEqual(["Originale"]);
  });

  it("l'autore predefinito è chi scrive", async () => {
    const conv = await conversazioneDi(await pubblica(anna));
    const [r] = await db.as(anna, (q) =>
      q("insert into messaggi (conversazione_id, testo) values ($1, 'Senza autore') returning autore_id", [conv]),
    );
    expect(r.autore_id).toBe(anna);
  });

  it("eliminare l'account lascia i Messaggi, senza autore", async () => {
    const p = await pubblica(anna);
    const conv = await conversazioneDi(p);
    await aderisci(bruno, p);
    await scrivi(bruno, conv, "Me ne vado");
    await rpc(bruno, "elimina_account");

    const righe = await db.as(anna, (q) => q("select autore_id, testo from messaggi where conversazione_id = $1", [conv]));
    expect(righe).toEqual([{ autore_id: null, testo: "Me ne vado" }]);
  });
});

/** Una Richiesta pubblicata da chi, collegata alla Proposta (o a nessuna). */
const richiesta = (chi: string, tipo: "esperto" | "materiale", proposta: string | null) =>
  db.as(chi, async (q) => {
    const [r] = await q(
      "insert into annunci (tipo, titolo, autore_id, proposta_id) values ($1, $2, $3, $4) returning id",
      [tipo, `Richiesta ${tipo}`, chi, proposta],
    );
    return r.id as string;
  });

describe("Esperti nella Conversazione di gruppo", () => {
  it("chi ha un'Adesione a una Richiesta di esperto collegata legge e scrive", async () => {
    const p = await pubblica(anna);
    const conv = await conversazioneDi(p);
    const r = await richiesta(anna, "esperto", p);
    await aderisci(carla, r);
    await scrivi(anna, conv, "Ciao esperta");
    await scrivi(carla, conv, "Eccomi");
    expect(await conversazione(carla, p)).toBe(conv);
    expect(await messaggi(carla, conv)).toEqual(["Ciao esperta", "Eccomi"]);
  });

  it("resta dentro anche dopo che la Richiesta è Soddisfatta", async () => {
    const p = await pubblica(anna);
    const conv = await conversazioneDi(p);
    const r = await richiesta(anna, "esperto", p);
    await aderisci(carla, r);
    await rpc(anna, "segna_soddisfatta", r);
    await scrivi(carla, conv, "Ci vediamo sabato");
    expect(await messaggi(carla, conv)).toEqual(["Ci vediamo sabato"]);
  });

  it("chi ha solo un'Adesione a una Richiesta di materiale collegata non la vede", async () => {
    const p = await pubblica(anna);
    const conv = await conversazioneDi(p);
    await scrivi(anna, conv, "Solo per il gruppo");
    await aderisci(carla, await richiesta(anna, "materiale", p));
    expect(await conversazione(carla, p)).toBeUndefined();
    expect(await messaggi(carla, conv)).toEqual([]);
    await expect(scrivi(carla, conv, "Ho le pale")).rejects.toThrow(/row-level security/);
  });

  it("chi ha offerto materiale e ha anche un'Adesione alla Proposta partecipa come gli altri", async () => {
    const p = await pubblica(anna);
    const conv = await conversazioneDi(p);
    await aderisci(carla, await richiesta(anna, "materiale", p));
    await aderisci(carla, p);
    await scrivi(carla, conv, "Porto le pale e vengo");
    expect(await messaggi(carla, conv)).toEqual(["Porto le pale e vengo"]);
  });

  it("chi toglie l'offerta sulla Richiesta di esperto (senza Adesione alla Proposta) perde la Conversazione", async () => {
    const p = await pubblica(anna);
    const conv = await conversazioneDi(p);
    const r = await richiesta(anna, "esperto", p);
    await aderisci(carla, r);
    await scrivi(carla, conv, "Eccomi");
    await togliAdesione(carla, r);
    expect(await conversazione(carla, p)).toBeUndefined();
    expect(await messaggi(carla, conv)).toEqual([]);
    await expect(scrivi(carla, conv, "Ancora qui?")).rejects.toThrow(/row-level security/);
  });

  it("chi ha offerto su una Richiesta di esperto non collegata non entra in nessuna Conversazione di gruppo", async () => {
    const p = await pubblica(anna);
    await aderisci(carla, await richiesta(anna, "esperto", null));
    expect(await conversazione(carla, p)).toBeUndefined();
    expect(await db.as(carla, (q) => q("select id from conversazioni where proposta_id is not null"))).toEqual([]);
  });
});

// ─────────────────────────────────────────── Conversazione privata di un'Adesione a una Richiesta

const PRIVATA = `select k.id from conversazioni k join adesioni ad on ad.id = k.adesione_id
                 where ad.annuncio_id = $1 and ad.utente_id = $2`;
/** La Conversazione privata dell'Adesione di `offerente` alla Richiesta, come la vede chi. */
const privata = async (chi: string, richiesta: string, offerente: string) =>
  (await db.as(chi, (q) => q(PRIVATA, [richiesta, offerente])))[0]?.id as string | undefined;
/** La Conversazione privata, letta senza RLS. */
const privataDi = async (richiesta: string, offerente: string) =>
  (await db.admin(PRIVATA, [richiesta, offerente]))[0]?.id as string | undefined;

describe("Conversazione privata di un'Adesione a una Richiesta", () => {
  it("nasce con l'Adesione: chi si offre e l'Autore della Richiesta leggono e scrivono", async () => {
    const r = await richiesta(anna, "materiale", null);
    await aderisci(bruno, r);
    const conv = await privata(bruno, r, bruno);
    expect(conv).toBeTruthy();
    expect(await privata(anna, r, bruno)).toBe(conv);
    await scrivi(bruno, conv!, "Ho le vanghe");
    await scrivi(anna, conv!, "Perfetto, quando?");
    expect(await messaggi(anna, conv!)).toEqual(["Ho le vanghe", "Perfetto, quando?"]);
    expect(await messaggi(bruno, conv!)).toEqual(["Ho le vanghe", "Perfetto, quando?"]);
  });

  it("su una Richiesta collegata partecipa anche l'Autore della Proposta, se è un altro", async () => {
    const p = await pubblica(carla);
    const r = await richiesta(bruno, "esperto", p);
    await aderisci(anna, r);
    const conv = (await privataDi(r, anna))!;
    await scrivi(anna, conv, "So potare");
    await scrivi(bruno, conv, "Ottimo");
    await scrivi(carla, conv, "Ci vediamo sabato");
    for (const chi of [anna, bruno, carla]) {
      expect(await privata(chi, r, anna)).toBe(conv);
      expect(await messaggi(chi, conv)).toEqual(["So potare", "Ottimo", "Ci vediamo sabato"]);
    }
  });

  it("se l'Autore della Proposta è anche Autore della Richiesta, compare una volta sola", async () => {
    const p = await pubblica(anna);
    const r = await richiesta(anna, "esperto", p);
    await aderisci(bruno, r);
    const conv = (await privataDi(r, bruno))!;
    const viste = await db.as(anna, (q) => q("select id from conversazioni where adesione_id is not null"));
    expect(viste).toEqual([{ id: conv }]);
    await scrivi(anna, conv, "Ciao");
    expect(await messaggi(anna, conv)).toEqual(["Ciao"]);
  });

  it("un altro che si è offerto e i Membri non coinvolti non la vedono", async () => {
    // Collegata: Carla è Autore della Proposta, Anna si offre; Bruno si offre e non vede quella di Anna.
    const p = await pubblica(carla);
    const collegata = await richiesta(carla, "esperto", p);
    // Non collegata: Anna è Autore, Bruno e Carla si offrono.
    const libera = await richiesta(anna, "materiale", null);
    await aderisci(anna, collegata);
    await aderisci(bruno, collegata);
    await aderisci(bruno, libera);
    await aderisci(carla, libera);

    for (const [r, offerente, esclusi] of [
      [collegata, anna, [bruno, dario]],
      [libera, bruno, [carla, dario]],
    ] as const) {
      const conv = (await privataDi(r, offerente))!;
      await scrivi(offerente, conv, "Riservato");
      for (const chi of esclusi) {
        expect(await privata(chi, r, offerente)).toBeUndefined();
        expect(await messaggi(chi, conv)).toEqual([]);
        await expect(scrivi(chi, conv, "Sbircio")).rejects.toThrow(/row-level security/);
      }
    }
    // Partecipare alla Proposta non dà accesso alle Conversazioni private delle sue Richieste
    await aderisci(bruno, p);
    expect(await privata(bruno, collegata, anna)).toBeUndefined();
  });

  it("togliere l'Adesione cancella la Conversazione privata e i suoi Messaggi", async () => {
    const r = await richiesta(anna, "materiale", null);
    await aderisci(bruno, r);
    const conv = (await privataDi(r, bruno))!;
    await scrivi(bruno, conv, "Ho un rastrello");
    await togliAdesione(bruno, r);
    expect(await db.admin("select 1 from conversazioni where id = $1", [conv])).toEqual([]);
    expect(await db.admin("select 1 from messaggi where conversazione_id = $1", [conv])).toEqual([]);
    expect(await privata(anna, r, bruno)).toBeUndefined();
  });
});

describe("Sola lettura della Conversazione privata", () => {
  it("dopo Soddisfatta o Ritirata si legge ma non si scrive, anche se si chiude la Proposta", async () => {
    for (const chiudi of ["soddisfatta", "ritirata", "proposta conclusa", "proposta ritirata"] as const) {
      const p = await pubblica(carla);
      const r = await richiesta(anna, "esperto", chiudi.startsWith("proposta") ? p : null);
      await aderisci(bruno, r);
      const conv = (await privataDi(r, bruno))!;
      await scrivi(bruno, conv, "Prima");
      if (chiudi === "soddisfatta") await rpc(anna, "segna_soddisfatta", r);
      else if (chiudi === "ritirata") await rpc(anna, "ritira_annuncio", r);
      else if (chiudi === "proposta conclusa") await rpc(carla, "concludi_proposta", p, "Fatto");
      else await rpc(carla, "ritira_annuncio", p);

      const partecipanti = chiudi.startsWith("proposta") ? [anna, bruno, carla] : [anna, bruno];
      for (const chi of partecipanti) {
        expect(await messaggi(chi, conv)).toEqual(["Prima"]);
        await expect(scrivi(chi, conv, "Dopo")).rejects.toThrow(/row-level security/);
      }
    }
  });
});

// ─────────────────────────────────────────── Moderazione dei Referenti

describe("Referenti nelle Conversazioni", () => {
  it("un Referente legge la Conversazione di gruppo senza un'Adesione", async () => {
    const p = await pubblica(bruno);
    const conv = await conversazioneDi(p);
    await aderisci(carla, p);
    await scrivi(carla, conv, "Ciao Bruno");
    expect(await conversazione(anna, p)).toBe(conv);
    expect(await messaggi(anna, conv)).toEqual(["Ciao Bruno"]);
  });

  it("un Referente legge la Conversazione privata senza un'Adesione", async () => {
    const r = await richiesta(bruno, "materiale", null);
    await aderisci(carla, r);
    const conv = (await privataDi(r, carla))!;
    await scrivi(carla, conv, "Ho le vanghe");
    expect(await privata(anna, r, carla)).toBe(conv);
    expect(await messaggi(anna, conv)).toEqual(["Ho le vanghe"]);
  });

  it("un Referente che non partecipa non scrive, né nel gruppo né in privato", async () => {
    const p = await pubblica(bruno);
    const r = await richiesta(bruno, "esperto", p);
    await aderisci(carla, r);
    for (const conv of [await conversazioneDi(p), (await privataDi(r, carla))!]) {
      await expect(scrivi(anna, conv, "Intervengo")).rejects.toThrow(/row-level security/);
    }
  });
});

/** I Messaggi della Conversazione come li vede chi, con il segno di Nascosto. */
const messaggiConSegno = (chi: string, conv: string) =>
  db.as(chi, async (q) =>
    (await q("select testo, nascosto from messaggi where conversazione_id = $1 order by id", [conv])).map(
      (r) => (r.nascosto ? `[nascosto] ${r.testo}` : r.testo) as string,
    ),
  );
const idMessaggio = async (conv: string, testo: string) =>
  (await db.admin("select id from messaggi where conversazione_id = $1 and testo = $2", [conv, testo]))[0].id as string;

describe("Messaggi Nascosti", () => {
  it("un Referente nasconde e mostra un Messaggio; chi non è Referente riceve un errore", async () => {
    const p = await pubblica(bruno);
    const r = await richiesta(bruno, "esperto", p);
    await aderisci(carla, r);
    for (const conv of [await conversazioneDi(p), (await privataDi(r, carla))!]) {
      await scrivi(carla, conv, "Offensivo");
      await scrivi(bruno, conv, "Calma");
      const m = await idMessaggio(conv, "Offensivo");

      await expect(rpc(bruno, "nascondi_messaggio", m, true)).rejects.toThrow(/Solo un Referente/);
      await expect(rpc(dario, "nascondi_messaggio", m, true)).rejects.toThrow(/Solo un Referente/);
      expect(await messaggi(bruno, conv)).toEqual(["Offensivo", "Calma"]);

      await rpc(anna, "nascondi_messaggio", m, true);
      expect(await messaggi(bruno, conv)).toEqual(["Calma"]);

      await rpc(anna, "nascondi_messaggio", m, false);
      expect(await messaggi(bruno, conv)).toEqual(["Offensivo", "Calma"]);
    }
  });

  it("un Messaggio Nascosto lo vedono, segnato, il suo autore e i Referenti; gli altri partecipanti no", async () => {
    const p = await pubblica(bruno);
    const r = await richiesta(bruno, "esperto", p);
    await aderisci(carla, r);
    for (const conv of [await conversazioneDi(p), (await privataDi(r, carla))!]) {
      await scrivi(carla, conv, "Offensivo");
      await scrivi(bruno, conv, "Calma");
      await rpc(anna, "nascondi_messaggio", await idMessaggio(conv, "Offensivo"), true);

      expect(await messaggiConSegno(carla, conv)).toEqual(["[nascosto] Offensivo", "Calma"]);
      expect(await messaggiConSegno(anna, conv)).toEqual(["[nascosto] Offensivo", "Calma"]);
      expect(await messaggiConSegno(bruno, conv)).toEqual(["Calma"]);
    }
  });
});

describe("Conversazione di un Annuncio Nascosto", () => {
  it("la leggono solo l'Autore e i Referenti, nessuno scrive; mostrato di nuovo, tutto torna come prima", async () => {
    const p = await pubblica(bruno);
    const r = await richiesta(bruno, "esperto", p);
    await aderisci(carla, p);
    await aderisci(carla, r);
    for (const [annuncio, conv] of [
      [p, await conversazioneDi(p)],
      [r, (await privataDi(r, carla))!],
    ] as const) {
      await scrivi(carla, conv, "Prima");
      await rpc(anna, "nascondi_annuncio", annuncio, true);

      expect(await messaggi(bruno, conv)).toEqual(["Prima"]);
      expect(await messaggi(anna, conv)).toEqual(["Prima"]);
      expect(await db.as(carla, (q) => q("select id from conversazioni where id = $1", [conv]))).toEqual([]);
      expect(await messaggi(carla, conv)).toEqual([]);
      for (const chi of [bruno, carla, anna]) {
        await expect(scrivi(chi, conv, "Durante")).rejects.toThrow(/row-level security/);
      }

      await rpc(anna, "nascondi_annuncio", annuncio, false);
      await scrivi(carla, conv, "Dopo");
      await scrivi(bruno, conv, "Bentornati");
      expect(await messaggi(carla, conv)).toEqual(["Prima", "Dopo", "Bentornati"]);
    }
  });

  it("Richiesta collegata Nascosta: la privata la leggono il suo Autore e i Referenti, non l'Autore della Proposta; nessuno scrive", async () => {
    const p = await pubblica(carla);
    const r = await richiesta(bruno, "esperto", p);
    await aderisci(anna, r); // Anna si offre ed è anche Referente.
    const conv = (await privataDi(r, anna))!;
    await scrivi(anna, conv, "Prima");
    await scrivi(carla, conv, "Anch'io ci sono");
    await rpc(anna, "nascondi_annuncio", r, true);

    expect(await messaggi(bruno, conv)).toEqual(["Prima", "Anch'io ci sono"]);
    expect(await messaggi(anna, conv)).toEqual(["Prima", "Anch'io ci sono"]);
    expect(await privata(carla, r, anna)).toBeUndefined();
    expect(await messaggi(carla, conv)).toEqual([]);
    for (const chi of [anna, bruno, carla]) {
      await expect(scrivi(chi, conv, "Durante")).rejects.toThrow(/row-level security/);
    }
  });
});
