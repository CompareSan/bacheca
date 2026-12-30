// Le regole del dominio (GLOSSARY.md) verificate contro Postgres con RLS attiva.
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

async function pubblica(
  chi: string,
  tipo: "proposta" | "esperto" | "materiale",
  opts: { proposta?: string; luogo?: string; quando?: string } = {},
): Promise<string> {
  return db.as(chi, async (q) => {
    const [r] = await q(
      `insert into annunci (tipo, titolo, autore_id, proposta_id, luogo, quando)
       values ($1, $2, $3, $4, $5, $6) returning id`,
      [tipo, `Annuncio ${tipo}`, chi, opts.proposta ?? null, opts.luogo ?? null, opts.quando ?? null],
    );
    return r.id;
  });
}
const stato = async (id: string) => (await db.admin("select stato from annunci where id = $1", [id]))[0].stato;
const aderenti = async (id: string) =>
  (await db.admin("select utente_id from adesioni where annuncio_id = $1 order by id", [id])).map((r) => r.utente_id);
const aderisci = (chi: string, id: string) =>
  db.as(chi, (q) => q("insert into adesioni (annuncio_id, utente_id) values ($1, $2)", [id, chi]));
const togliAdesione = (chi: string, id: string) =>
  db.as(chi, (q) => q("delete from adesioni where annuncio_id = $1 and utente_id = $2 returning id", [id, chi]));
const rpc = (chi: string, fn: string, ...args: unknown[]) =>
  db.as(chi, (q) => q(`select ${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")})`, args));

const profilo = (id: string) => db.admin("select nome, cognome from profili where id = $1", [id]);

describe("Utenti", () => {
  it("rifiuta chi ha meno di 14 anni", async () => {
    const id = await db.account("Piccolo");
    const quasi14 = new Date();
    quasi14.setFullYear(quasi14.getFullYear() - 14);
    quasi14.setDate(quasi14.getDate() + 1);
    await expect(rpc(id, "completa_profilo", "Piccolo", "Rossi", quasi14.toISOString().slice(0, 10))).rejects.toThrow(
      "Per usare la bacheca servono almeno 14 anni: potrai entrare quando li avrai compiuti",
    );
  });

  it("senza data di nascita il profilo non si completa", async () => {
    const id = await db.account("Senzadata");
    await expect(rpc(id, "completa_profilo", "Senzadata", "Rossi", null)).rejects.toThrow("Indica la data di nascita");
    expect(await db.admin("select id from profili where id = $1", [id])).toEqual([]);
  });

  it("nome e cognome sono obbligatori e separati, al massimo 60 caratteri", async () => {
    const id = await db.account("Luca");
    for (const [nome, cognome] of [["", "Rossi"], ["Luca", "  "], [null, "Rossi"], ["Luca", null]])
      await expect(rpc(id, "completa_profilo", nome, cognome, "2000-01-01")).rejects.toThrow("Indica nome e cognome");
    await expect(rpc(id, "completa_profilo", "L".repeat(61), "Rossi", "2000-01-01")).rejects.toThrow(/check constraint/);
    await expect(rpc(id, "completa_profilo", "Luca", "R".repeat(61), "2000-01-01")).rejects.toThrow(/check constraint/);
    expect(await profilo(id)).toEqual([]);

    await rpc(id, "completa_profilo", " Maria Grazia ", " De Luca ", "2000-01-01");
    expect(await profilo(id)).toEqual([{ nome: "Maria Grazia", cognome: "De Luca" }]);
  });

  it("nome e cognome non possono contenere parentesi tonde: imiterebbero l'etichetta \"(personale)\"", async () => {
    const id = await db.account("Luca");
    const vietati = ["Luca (personale)", "Luca)", "Luca（personale）"];
    for (const x of vietati) {
      await expect(rpc(id, "completa_profilo", x, "Rossi", "2000-01-01")).rejects.toThrow("Nome e cognome non possono contenere parentesi tonde");
      await expect(rpc(id, "completa_profilo", "Luca", x, "2000-01-01")).rejects.toThrow("Nome e cognome non possono contenere parentesi tonde");
    }
    expect(await profilo(id)).toEqual([]);

    await rpc(id, "completa_profilo", "Luca", "Rossi", "2000-01-01");
    for (const campo of ["nome", "cognome"])
      for (const x of vietati)
        await expect(db.as(id, (q) => q(`update profili set ${campo} = $1 where id = $2`, [x, id]))).rejects.toThrow(`${campo}_senza_parentesi`);
    expect(await profilo(id)).toEqual([{ nome: "Luca", cognome: "Rossi" }]);
  });

  it("un Utente corregge il proprio nome e cognome, non quelli di un altro", async () => {
    await db.as(bruno, (q) => q("update profili set nome = 'Bruna', cognome = 'Bianchi' where id = $1", [bruno]));
    await db.as(bruno, (q) => q("update profili set cognome = 'Bianchi' where id = $1", [carla]));
    expect(await profilo(bruno)).toEqual([{ nome: "Bruna", cognome: "Bianchi" }]);
    expect(await profilo(carla)).toEqual([{ nome: "Carla", cognome: "Rossi" }]);
  });

  it.each([
    ["Maria Grazia", "De Luca", "Maria Grazia D."],
    ["Anna", "rossi", "Anna R."],
    ["Paul", "éluard", "Paul É."],
    [" Anna ", "  Verdi", "Anna V."],
  ])("per le altre Scuole «%s» «%s» diventa «%s»", async (nome, cognome, atteso) => {
    expect(await db.admin("select nome_abbreviato($1, $2) as n", [nome, cognome])).toEqual([{ n: atteso }]);
  });
});

describe("Richieste collegate", () => {
  it("una Richiesta si collega solo a una Proposta aperta", async () => {
    await expect(pubblica(anna, "esperto", { proposta: crypto.randomUUID() })).rejects.toThrow(/Proposta aperta/);

    const p = await pubblica(anna, "proposta");
    const r = await pubblica(bruno, "esperto", { proposta: p });
    expect(r).toBeTruthy();

    await rpc(anna, "concludi_proposta", p, "Fatto");
    await expect(pubblica(bruno, "materiale", { proposta: p })).rejects.toThrow(/Proposta aperta/);
    // Una Proposta non si collega a un'altra Proposta
    const p2 = await pubblica(anna, "proposta");
    await expect(pubblica(anna, "proposta", { proposta: p2 })).rejects.toThrow(/solo_richieste_collegate/);
  });
});

describe("Luogo e Quando", () => {
  it("una Proposta ha Luogo e Quando facoltativi, al massimo 80 caratteri", async () => {
    const p = await pubblica(anna, "proposta", { luogo: "Orto di via Roma", quando: "ogni martedì 17–19" });
    const [r] = await db.as(bruno, (q) => q("select luogo, quando from annunci where id = $1", [p]));
    expect(r).toEqual({ luogo: "Orto di via Roma", quando: "ogni martedì 17–19" });

    await pubblica(anna, "proposta", { luogo: "x".repeat(80), quando: "y".repeat(80) });
    await expect(pubblica(anna, "proposta", { luogo: "x".repeat(81) })).rejects.toThrow(/luogo/);
    await expect(pubblica(anna, "proposta", { quando: "y".repeat(81) })).rejects.toThrow(/quando/);
  });

  it("un Membro pubblica una Proposta con Luogo e Quando, o senza", async () => {
    const con = await pubblica(bruno, "proposta", { luogo: "Biblioteca", quando: "sabato 6 dicembre, ore 15" });
    const senza = await pubblica(bruno, "proposta");
    const righe = await db.as(carla, (q) =>
      q("select id, luogo, quando from annunci where id in ($1, $2)", [con, senza]),
    );
    expect(righe).toEqual(
      expect.arrayContaining([
        { id: con, luogo: "Biblioteca", quando: "sabato 6 dicembre, ore 15" },
        { id: senza, luogo: null, quando: null },
      ]),
    );
  });

  it("una Richiesta non ha né Luogo né Quando", async () => {
    for (const tipo of ["esperto", "materiale"] as const) {
      await expect(pubblica(anna, tipo, { luogo: "Orto" })).rejects.toThrow(/luogo_quando_solo_proposte/);
      await expect(pubblica(anna, tipo, { quando: "domani" })).rejects.toThrow(/luogo_quando_solo_proposte/);
      expect(await pubblica(anna, tipo)).toBeTruthy();
    }
  });

  it("Luogo o Quando lasciati vuoti restano da definire", async () => {
    const p = await pubblica(anna, "proposta", { luogo: "   ", quando: "" });
    const [r] = await db.as(bruno, (q) => q("select luogo, quando from annunci where id = $1", [p]));
    expect(r).toEqual({ luogo: null, quando: null });
    // Anche su una Richiesta, un campo vuoto non conta come impostato
    expect(await pubblica(anna, "esperto", { luogo: " " })).toBeTruthy();
  });

  it("anche tab, a capo e spazi non separabili contano come vuoti, e intorno al testo spariscono", async () => {
    const p = await pubblica(anna, "proposta", { luogo: "\t\n\r  ", quando: " \tsabato 10:00\r\n" });
    const luogoQuando = async () => (await db.admin("select luogo, quando from annunci where id = $1", [p]))[0];
    expect(await luogoQuando()).toEqual({ luogo: null, quando: "sabato 10:00" });

    await rpc(anna, "modifica_luogo_quando", p, " Parco\n", "\n\t ");
    expect(await luogoQuando()).toEqual({ luogo: "Parco", quando: null });
  });

  it("l'Autore modifica Luogo e Quando della sua Proposta Aperta; vuoti tornano da definire", async () => {
    const p = await pubblica(bruno, "proposta", { luogo: "Orto", quando: "martedì" });
    await rpc(bruno, "modifica_luogo_quando", p, "Parco Sempione", "sabato 10:00");
    const luogoQuando = async () => (await db.admin("select luogo, quando from annunci where id = $1", [p]))[0];
    expect(await luogoQuando()).toEqual({ luogo: "Parco Sempione", quando: "sabato 10:00" });

    await rpc(bruno, "modifica_luogo_quando", p, "  ", "");
    expect(await luogoQuando()).toEqual({ luogo: null, quando: null });
  });

  it("Luogo e Quando li modifica solo l'Autore, finché la Proposta è Aperta", async () => {
    const p = await pubblica(bruno, "proposta", { luogo: "Orto", quando: "martedì" });
    await expect(rpc(carla, "modifica_luogo_quando", p, "X", "Y")).rejects.toThrow(/Solo l'Autore può modificare Luogo e Quando/); // altro Membro
    await expect(rpc(anna, "modifica_luogo_quando", p, "X", "Y")).rejects.toThrow(/Solo l'Autore può modificare Luogo e Quando/); // Referente
    await expect(rpc(dario, "modifica_luogo_quando", p, "X", "Y")).rejects.toThrow(/Solo l'Autore può modificare Luogo e Quando/); // non Membro
    await expect(
      db.as(null, (q) => q("select modifica_luogo_quando($1, 'X', 'Y')", [p])),
    ).rejects.toThrow(/permission denied/); // senza accesso

    const conclusa = await pubblica(bruno, "proposta", { luogo: "Orto" });
    await rpc(bruno, "concludi_proposta", conclusa, "Fatto");
    await expect(rpc(bruno, "modifica_luogo_quando", conclusa, "X", "Y")).rejects.toThrow(/La Proposta non è più aperta/);

    // Agli altri non si rivela lo stato: per loro vale sempre "solo l'Autore"
    await expect(rpc(carla, "modifica_luogo_quando", conclusa, "X", "Y")).rejects.toThrow(/Solo l'Autore può modificare Luogo e Quando/);

    const ritirata = await pubblica(bruno, "proposta", { luogo: "Orto" });
    await rpc(bruno, "ritira_annuncio", ritirata);
    await expect(rpc(bruno, "modifica_luogo_quando", ritirata, "X", "Y")).rejects.toThrow(/La Proposta non è più aperta/);

    const richiesta = await pubblica(bruno, "esperto");
    await expect(rpc(bruno, "modifica_luogo_quando", richiesta, "X", "Y")).rejects.toThrow(/Autore/);

    await expect(rpc(bruno, "modifica_luogo_quando", p, "x".repeat(81), "Y")).rejects.toThrow(/luogo/);

    const luogoQuando = async (id: string) =>
      (await db.admin("select luogo, quando from annunci where id = $1", [id]))[0];
    expect(await luogoQuando(p)).toEqual({ luogo: "Orto", quando: "martedì" });
    expect(await luogoQuando(conclusa)).toEqual({ luogo: "Orto", quando: null });
    expect(await luogoQuando(ritirata)).toEqual({ luogo: "Orto", quando: null });
    expect(await luogoQuando(richiesta)).toEqual({ luogo: null, quando: null });
  });

  it("titolo e testo non si modificano, da nessun client", async () => {
    const p = await pubblica(bruno, "proposta");
    for (const chi of [bruno, anna]) {
      for (const sql of [
        "update annunci set titolo = 'Altro' where id = $1",
        "update annunci set testo = 'Altro' where id = $1",
        "update annunci set luogo = 'Altro' where id = $1",
      ]) {
        await expect(db.as(chi, (q) => q(sql, [p]))).rejects.toThrow(/permission denied/);
      }
    }
    const [a] = await db.admin("select titolo, testo, luogo from annunci where id = $1", [p]);
    expect(a).toEqual({ titolo: "Annuncio proposta", testo: "", luogo: null });
  });
});

describe("Adesioni", () => {
  it("l'Autore di una Proposta aderisce automaticamente e non può togliersi", async () => {
    const p = await pubblica(anna, "proposta");
    expect(await aderenti(p)).toEqual([anna]);
    expect(await togliAdesione(anna, p)).toHaveLength(0);
    expect(await aderenti(p)).toEqual([anna]);
  });

  it("sulle proprie Richieste l'Autore è solo Autore", async () => {
    const r = await pubblica(anna, "esperto");
    expect(await aderenti(r)).toEqual([]);
    await expect(aderisci(anna, r)).rejects.toThrow(/row-level security/);
    await aderisci(bruno, r);
    expect(await aderenti(r)).toEqual([bruno]);
  });

  it("si può togliere la propria Adesione finché l'Annuncio è Aperto", async () => {
    const p = await pubblica(anna, "proposta");
    await aderisci(bruno, p);
    expect(await togliAdesione(bruno, p)).toHaveLength(1);
    expect(await aderenti(p)).toEqual([anna]);
  });

  it("le Adesioni sono congelate dopo la chiusura", async () => {
    const p = await pubblica(anna, "proposta");
    await aderisci(bruno, p);
    await rpc(anna, "concludi_proposta", p, "Fatto");
    await expect(aderisci(carla, p)).rejects.toThrow(/row-level security/);
    expect(await togliAdesione(bruno, p)).toHaveLength(0);
    expect(await aderenti(p)).toEqual([anna, bruno]);
  });

  it("non si può aderire a nome di un altro", async () => {
    const p = await pubblica(anna, "proposta");
    await expect(
      db.as(bruno, (q) => q("insert into adesioni (annuncio_id, utente_id) values ($1, $2)", [p, carla])),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("Ciclo di vita", () => {
  it("lo stato non si modifica direttamente", async () => {
    const p = await pubblica(anna, "proposta");
    await expect(
      db.as(anna, (q) => q("update annunci set stato = 'concluso' where id = $1", [p])),
    ).rejects.toThrow(/permission denied/);
    expect(await stato(p)).toBe("aperto");
  });

  it("solo l'Autore conclude una Proposta, con il suo Racconto", async () => {
    const p = await pubblica(bruno, "proposta");
    await expect(rpc(carla, "concludi_proposta", p, "x")).rejects.toThrow(/Autore/);
    await expect(rpc(anna, "concludi_proposta", p, "x")).rejects.toThrow(/Autore/); // anche se Referente
    await rpc(bruno, "concludi_proposta", p, "Abbiamo seminato");
    const [a] = await db.admin("select stato, racconto from annunci where id = $1", [p]);
    expect(a).toEqual({ stato: "concluso", racconto: "Abbiamo seminato" });
  });

  it("concludere una Proposta ritira le Richieste collegate ancora Aperte", async () => {
    const p = await pubblica(anna, "proposta");
    const aperta = await pubblica(bruno, "esperto", { proposta: p });
    const soddisfatta = await pubblica(bruno, "materiale", { proposta: p });
    const scollegata = await pubblica(bruno, "materiale");
    await rpc(bruno, "segna_soddisfatta", soddisfatta);

    await rpc(anna, "concludi_proposta", p, "Fatto");
    expect(await stato(aperta)).toBe("ritirato");
    expect(await stato(soddisfatta)).toBe("soddisfatta");
    expect(await stato(scollegata)).toBe("aperto");
  });

  it("ritirare una Proposta ritira le Richieste collegate", async () => {
    const p = await pubblica(anna, "proposta");
    const r = await pubblica(bruno, "esperto", { proposta: p });
    await rpc(anna, "ritira_annuncio", p);
    expect(await stato(r)).toBe("ritirato");
  });

  it("una Richiesta è Soddisfatta per mano del suo Autore o dell'Autore della Proposta collegata", async () => {
    const p = await pubblica(anna, "proposta");
    const r1 = await pubblica(bruno, "esperto", { proposta: p });
    const r2 = await pubblica(bruno, "esperto", { proposta: p });
    const r3 = await pubblica(bruno, "materiale");

    await expect(rpc(carla, "segna_soddisfatta", r1)).rejects.toThrow(/Soddisfatta/);
    await rpc(bruno, "segna_soddisfatta", r1);
    await rpc(anna, "segna_soddisfatta", r2);
    await expect(rpc(anna, "segna_soddisfatta", r3)).rejects.toThrow(/Soddisfatta/); // Referente non basta
    expect([await stato(r1), await stato(r2), await stato(r3)]).toEqual(["soddisfatta", "soddisfatta", "aperto"]);
  });

  it("una Proposta non può essere Soddisfatta", async () => {
    const p = await pubblica(anna, "proposta");
    await expect(rpc(anna, "segna_soddisfatta", p)).rejects.toThrow();
  });

  it("ritira l'Autore o un Referente, nessun altro", async () => {
    const p = await pubblica(bruno, "proposta");
    await expect(rpc(carla, "ritira_annuncio", p)).rejects.toThrow(/Referente/);
    await rpc(anna, "ritira_annuncio", p);
    expect(await stato(p)).toBe("ritirato");
    await expect(rpc(bruno, "ritira_annuncio", p)).rejects.toThrow(); // già chiuso
  });
});

describe("Moderazione", () => {
  it("un Annuncio Nascosto lo vedono solo l'Autore e i Referenti", async () => {
    const p = await pubblica(bruno, "proposta");
    await expect(rpc(carla, "nascondi_annuncio", p, true)).rejects.toThrow(/Referente/);
    await rpc(anna, "nascondi_annuncio", p, true);

    const vede = async (chi: string) => (await db.as(chi, (q) => q("select id from annunci where id = $1", [p]))).length;
    expect(await vede(anna)).toBe(1);
    expect(await vede(bruno)).toBe(1);
    expect(await vede(carla)).toBe(0);
    await expect(aderisci(carla, p)).rejects.toThrow(/row-level security/);

    await rpc(anna, "nascondi_annuncio", p, false);
    expect(await vede(carla)).toBe(1);
  });

  it("anche un Annuncio Concluso può essere Nascosto", async () => {
    const p = await pubblica(bruno, "proposta");
    await rpc(bruno, "concludi_proposta", p, "Fatto");
    await rpc(anna, "nascondi_annuncio", p, true);
    const [a] = await db.admin("select stato, nascosto from annunci where id = $1", [p]);
    expect(a).toEqual({ stato: "concluso", nascosto: true });
  });

  it("un Referente rimuove Membri e nomina Referenti; un Membro no", async () => {
    await expect(rpc(bruno, "rimuovi_membro", carla)).rejects.toThrow(/Referente/);
    await expect(rpc(bruno, "nomina_referente", bruno)).rejects.toThrow(/Referente/);
    await rpc(anna, "imposta_personale", bruno, true);
    await rpc(anna, "nomina_referente", bruno);
    await rpc(bruno, "rimuovi_membro", carla);
    expect(await db.as(carla, (q) => q("select nome from scuola"))).toHaveLength(0);
    expect(await db.as(bruno, (q) => q("select nome, referente from profili order by nome"))).toEqual([
      { nome: "Anna", referente: true },
      { nome: "Bruno", referente: true },
    ]);
  });
});

describe("Uscita e cancellazione", () => {
  it("chi è rimosso perde le Adesioni sugli Annunci Aperti e scompare come nome", async () => {
    const aperta = await pubblica(anna, "proposta");
    const chiusa = await pubblica(anna, "proposta");
    const sua = await pubblica(bruno, "proposta");
    await rpc(bruno, "concludi_proposta", sua, "Che bella giornata");
    await aderisci(bruno, aperta);
    await aderisci(bruno, chiusa);
    await rpc(anna, "concludi_proposta", chiusa, "Fatto");

    await rpc(anna, "rimuovi_membro", bruno);
    expect(await aderenti(aperta)).toEqual([anna]);
    expect(await aderenti(chiusa)).toEqual([anna, null]);
    // Il Racconto resta, senza Autore ("Utente rimosso")
    expect(await db.as(carla, (q) => q("select autore_id, stato, racconto from annunci where id = $1", [sua]))).toEqual([
      { autore_id: null, stato: "concluso", racconto: "Che bella giornata" },
    ]);
    expect(await db.as(carla, (q) => q("select id from profili where id = $1", [bruno]))).toHaveLength(0);
  });

  it("eliminare l'account rende anonima la storia e toglie le Adesioni aperte", async () => {
    const sua = await pubblica(bruno, "esperto");
    const aperta = await pubblica(anna, "proposta");
    const chiusa = await pubblica(anna, "proposta");
    await aderisci(bruno, aperta);
    await aderisci(bruno, chiusa);
    await rpc(anna, "concludi_proposta", chiusa, "Fatto");

    await rpc(bruno, "elimina_account");
    expect(await db.admin("select id from auth.users where id = $1", [bruno])).toHaveLength(0);
    expect((await db.admin("select autore_id from annunci where id = $1", [sua]))[0].autore_id).toBeNull();
    expect(await aderenti(aperta)).toEqual([anna]);
    expect(await aderenti(chiusa)).toEqual([anna, null]);
  });
});

describe("Ritirato all'uscita dell'Autore", () => {
  const chiusura = async (id: string) =>
    (await db.admin("select stato, chiuso_il from annunci where id = $1", [id]))[0];

  it("chi elimina l'account ritira la sua Proposta Aperta, e la Richiesta collegata di un altro Membro diventa Ritirata", async () => {
    const p = await pubblica(bruno, "proposta");
    const r = await pubblica(carla, "materiale", { proposta: p });

    await rpc(bruno, "elimina_account");
    for (const id of [p, r]) {
      const a = await chiusura(id);
      expect(a.stato).toBe("ritirato");
      expect(a.chiuso_il).not.toBeNull();
    }
  });

  it("un Membro Rimosso da un Referente: la sua Proposta Aperta e la Richiesta collegata diventano Ritirate", async () => {
    const p = await pubblica(bruno, "proposta");
    const r = await pubblica(carla, "esperto", { proposta: p });

    await rpc(anna, "rimuovi_membro", bruno);
    for (const id of [p, r]) {
      const a = await chiusura(id);
      expect(a.stato).toBe("ritirato");
      expect(a.chiuso_il).not.toBeNull();
    }
  });

  it("eliminare l'account ritira tutti gli Annunci Aperti, poi resta \"Utente rimosso\"", async () => {
    const p = await pubblica(bruno, "proposta");
    const r = await pubblica(carla, "materiale", { proposta: p });
    const q2 = await pubblica(bruno, "esperto");

    await rpc(bruno, "elimina_account");
    // Come all'uscita: le Adesioni dell'Autore sugli Annunci Aperti spariscono, anche la sua
    expect(await aderenti(p)).toEqual([]);
    for (const id of [p, r, q2]) {
      const a = await chiusura(id);
      expect(a.stato).toBe("ritirato");
      expect(a.chiuso_il).not.toBeNull();
    }
    const autori = await db.admin("select autore_id from annunci where id = any($1)", [[p, q2]]);
    expect(autori.map((a) => a.autore_id)).toEqual([null, null]);
  });

  it("gli Annunci già chiusi (Concluso, Soddisfatta, Ritirato) restano come sono", async () => {
    const conclusa = await pubblica(bruno, "proposta");
    const soddisfatta = await pubblica(bruno, "materiale");
    const ritirata = await pubblica(bruno, "esperto");
    await rpc(bruno, "concludi_proposta", conclusa, "Fatto");
    await rpc(bruno, "segna_soddisfatta", soddisfatta);
    await rpc(bruno, "ritira_annuncio", ritirata);
    const prima = await Promise.all([conclusa, soddisfatta, ritirata].map(chiusura));

    await rpc(anna, "rimuovi_membro", bruno);
    expect(await Promise.all([conclusa, soddisfatta, ritirata].map(chiusura))).toEqual(prima);
    expect(prima.map((a) => a.stato)).toEqual(["concluso", "soddisfatta", "ritirato"]);
  });
});

describe("Foto dei Racconti", () => {
  const carica = (chi: string, nome: string) =>
    db.as(chi, (q) => q("insert into storage.objects (bucket_id, name, owner) values ('racconti', $1, $2)", [nome, chi]));

  it("l'Autore carica fino a 5 foto su una Proposta Conclusa; solo i Membri le vedono", async () => {
    const p = await pubblica(bruno, "proposta");
    const path = (i: number) => `${p}/${i}.webp`;
    await expect(carica(bruno, path(0))).rejects.toThrow(/row-level security/); // non ancora Conclusa
    await rpc(bruno, "concludi_proposta", p, "Fatto", true);
    await expect(carica(carla, path(0))).rejects.toThrow(/row-level security/); // non è l'Autore
    for (let i = 1; i <= 5; i++) await carica(bruno, path(i));
    await expect(carica(bruno, path(6))).rejects.toThrow(/row-level security/);

    expect(await db.as(carla, (q) => q("select name from storage.objects"))).toHaveLength(5);
    expect(await db.as(dario, (q) => q("select name from storage.objects"))).toHaveLength(0);
  });

  const confermateIl = async (id: string) =>
    (await db.admin("select foto_confermate_il from annunci where id = $1", [id]))[0].foto_confermate_il;

  it("Concludere confermando le foto registra l'ora della conferma e permette il caricamento", async () => {
    const p = await pubblica(bruno, "proposta");
    await rpc(bruno, "concludi_proposta", p, "Fatto", true);
    expect(await confermateIl(p)).toBeInstanceOf(Date);
    await carica(bruno, `${p}/1.webp`);
  });

  it("Concludere senza confermare le foto non registra nulla e le foto vengono rifiutate", async () => {
    const p = await pubblica(bruno, "proposta");
    await rpc(bruno, "concludi_proposta", p, "Fatto");
    expect(await confermateIl(p)).toBeNull();
    await expect(carica(bruno, `${p}/1.webp`)).rejects.toThrow(/row-level security/);

    const q = await pubblica(bruno, "proposta");
    await rpc(bruno, "concludi_proposta", q, "Fatto", false);
    expect(await confermateIl(q)).toBeNull();
    await expect(carica(bruno, `${q}/1.webp`)).rejects.toThrow(/row-level security/);
  });

  it("L'ora della conferma la decide il server, non il client", async () => {
    const p = await pubblica(bruno, "proposta");
    await expect(
      db.as(bruno, (q) => q("update annunci set foto_confermate_il = now() where id = $1", [p])),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.as(bruno, (q) =>
        q(
          `insert into annunci (tipo, titolo, autore_id, foto_confermate_il)
           values ('proposta', 'Furba', $1, now())`,
          [bruno],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });
});
