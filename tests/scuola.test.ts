// La Scuola dell'installazione, chi ne è Membro e chi la amministra.
import { beforeEach, describe, expect, it } from "vitest";
import { createDb, type Db } from "./db";

let db: Db;
let anna: string, bruno: string, dario: string;

beforeEach(async () => {
  db = await createDb();
  [anna, bruno] = await Promise.all(["Anna", "Bruno"].map((n) => db.utente(n)));
  dario = await db.account("Dario"); // ha fatto l'accesso, ma non ha un profilo
});

const sql = (chi: string | null, testo: string, ...args: unknown[]) => db.as(chi, (q) => q(testo, args));
const configura = (nome: string) => db.admin("select configura_scuola($1)", [nome]);
const nominaDaEmail = (email: string) => db.admin("select nomina_referente_da_email($1)", [email]);
const annulla = (email: string) => db.admin("select annulla_nomina_referente($1)", [email]);
const completa = (chi: string) => sql(chi, "select completa_profilo('Dario', 'Rossi', '2000-01-01')");
const referenti = async () =>
  (await db.admin("select nome from profili where referente order by nome")).map((r) => r.nome);
const personale = async () =>
  (await db.admin("select nome from profili where personale order by nome")).map((r) => r.nome);
const segna = (chi: string | null, utente: string, si = true) => sql(chi, "select imposta_personale($1, $2)", utente, si);
const nomina = (chi: string, utente: string) => sql(chi, "select nomina_referente($1)", utente);

describe("Configurazione della Scuola", () => {
  it("l'amministrazione imposta il nome; un Membro lo legge", async () => {
    await configura("  Liceo Volta ");
    expect(await sql(bruno, "select nome from scuola")).toEqual([{ nome: "Liceo Volta" }]);
  });

  it("configurarla di nuovo la modifica: la Scuola resta una sola", async () => {
    await configura("Liceo Volta");
    await configura("Liceo Galvani");
    expect(await db.admin("select nome from scuola")).toEqual([{ nome: "Liceo Galvani" }]);
  });

  it("il database rifiuta una seconda Scuola, anche scritta a mano", async () => {
    await expect(db.admin("insert into scuola (nome) values ('Altra')")).rejects.toThrow(/duplicate key/);
    await expect(
      db.admin("insert into scuola (unica, nome) values (false, 'Altra')"),
    ).rejects.toThrow(/check constraint/);
  });

  it("rifiuta una Scuola senza nome", async () => {
    await expect(configura("  ")).rejects.toThrow();
    expect(await db.admin("select nome from scuola")).toEqual([{ nome: "Scuola di prova" }]);
  });

  it("nessun client la scrive, nemmeno un Referente", async () => {
    await db.primoReferente(anna);
    for (const chi of [anna, bruno, dario, null]) {
      for (const testo of [
        "insert into scuola (nome) values ('Mia')",
        "update scuola set nome = 'Mia'",
        "delete from scuola",
        "select configura_scuola('Mia')",
      ]) {
        await expect(sql(chi, testo), testo).rejects.toThrow(/permission denied/);
      }
    }
    expect(await db.admin("select nome from scuola")).toEqual([{ nome: "Scuola di prova" }]);
  });
});

describe("Nomina di un Referente dall'amministrazione", () => {
  it("nomina il Membro con quell'email, senza badare a maiuscole e spazi", async () => {
    await nominaDaEmail("  bRUNO@Scuola.TEST ");
    expect(await referenti()).toEqual(["Bruno"]);
  });

  it("rende la persona Personale e Referente", async () => {
    expect(await personale()).toEqual([]);
    await nominaDaEmail("Bruno@scuola.test");
    expect(await personale()).toEqual(["Bruno"]);
    expect(await referenti()).toEqual(["Bruno"]);
  });

  it("ripeterla non dà errore", async () => {
    await nominaDaEmail("Bruno@scuola.test");
    await nominaDaEmail("Bruno@scuola.test");
    expect(await referenti()).toEqual(["Bruno"]);
  });

  it("la riga del runbook elenca i Referenti con la loro email", async () => {
    await nominaDaEmail("Bruno@scuola.test");
    expect(
      await db.admin("select p.nome, u.email from profili p join auth.users u on u.id = p.id where p.referente"),
    ).toEqual([{ nome: "Bruno", email: "Bruno@scuola.test" }]);
  });

  it("dice se la nomina vale già o resta in attesa", async () => {
    expect(await nominaDaEmail("Bruno@scuola.test")).toEqual([{ nomina_referente_da_email: "Fatto: ora è Referente." }]);
    expect((await nominaDaEmail("Dario@scuola.test"))[0].nomina_referente_da_email).toMatch(/^In attesa/);
    expect(await referenti()).toEqual(["Bruno"]);
  });

  it("a chi non ha un account lo crea, e la persona è Personale e Referente appena completa il profilo", async () => {
    const [{ nomina_referente_da_email: esito }] = await nominaDaEmail("  eLena@Scuola.TEST ");
    expect(esito).toMatch(/^Account creato: elena@scuola\.test .*\nPassword provvisoria.*: \w{4}-\w{4}-\w{4}$/);
    expect((await nominaDaEmail("elena@scuola.test"))[0].nomina_referente_da_email).toMatch(/^In attesa/); // ripeterla non dà errore
    expect(await referenti()).toEqual([]);
    const [{ id: elena }] = await db.admin("select id from auth.users where email = 'elena@scuola.test'");
    await sql(elena, "select cambia_password($1, 'mare cielo terra')", esito.split(": ").at(-1));
    await sql(elena, "select completa_profilo('Elena', 'Rossi', '2000-01-01')");
    expect(await referenti()).toEqual(["Elena"]);
    expect(await personale()).toEqual(["Elena"]);
    expect(await db.admin("select * from nomine_in_attesa")).toEqual([]);
  });

  it("vale anche per chi ha fatto l'accesso senza completare il profilo, e solo per lui", async () => {
    await nominaDaEmail("Dario@scuola.test");
    await db.utente("Fabio");
    expect(await referenti()).toEqual([]);
    await completa(dario);
    expect(await referenti()).toEqual(["Dario"]);
  });

  it("una nomina in attesa si annulla; annullarne una che non c'è dà errore", async () => {
    await nominaDaEmail("Dario@scuola.test");
    await annulla(" DARIO@scuola.test ");
    await completa(dario);
    expect(await referenti()).toEqual([]);
    await expect(annulla("dario@scuola.test")).rejects.toThrow("Nessuna nomina in attesa per dario@scuola.test");
  });

  it("rifiuta ciò che non è un'email", async () => {
    for (const email of ["", "  ", "Bruno"]) await expect(nominaDaEmail(email)).rejects.toThrow(/Non è un'email/);
  });

  it("non è eseguibile dai client, nemmeno da un Referente", async () => {
    await db.primoReferente(anna);
    for (const chi of [anna, bruno, dario, null]) {
      await expect(sql(chi, "select nomina_referente_da_email('Bruno@scuola.test')")).rejects.toThrow(/permission denied/);
      await expect(sql(chi, "select annulla_nomina_referente('Bruno@scuola.test')")).rejects.toThrow(/permission denied/);
      await expect(sql(chi, "select * from nomine_in_attesa")).rejects.toThrow(/permission denied/);
      await expect(sql(chi, "insert into nomine_in_attesa (email) values ('dario@scuola.test')")).rejects.toThrow(/permission denied/);
    }
    expect(await referenti()).toEqual(["Anna"]);
  });
});

describe("Personale", () => {
  beforeEach(() => db.primoReferente(anna));

  it("un nuovo Utente è uno studente; un Referente lo segna come Personale e può togliere il segno", async () => {
    expect(await personale()).toEqual(["Anna"]);
    await segna(anna, bruno);
    await segna(anna, bruno); // ripeterlo non dà errore
    expect(await sql(bruno, "select nome, personale from profili order by nome")).toEqual([
      { nome: "Anna", personale: true },
      { nome: "Bruno", personale: true },
    ]);
    await segna(anna, bruno, false);
    expect(await personale()).toEqual(["Anna"]);
  });

  it("chi non è Referente non lo segna né lo toglie, né a sé né agli altri", async () => {
    const carla = await db.utente("Carla");
    await segna(anna, carla);
    for (const chi of [bruno, carla, dario]) // studente, Personale non Referente, senza profilo
      for (const utente of [bruno, carla])
        for (const si of [true, false])
          await expect(segna(chi, utente, si)).rejects.toThrow("Solo un Referente può segnare o togliere Personale");
    await expect(segna(null, bruno)).rejects.toThrow(/permission denied/);
    expect(await personale()).toEqual(["Anna", "Carla"]);
  });

  it("si segna solo chi è Membro", async () => {
    await expect(segna(anna, dario)).rejects.toThrow(/Non è un Membro/);
  });

  it("nessuno cambia Personale o Referente scrivendo nella tabella, nemmeno un Referente", async () => {
    const carla = await db.utente("Carla");
    await segna(anna, carla);
    for (const chi of [anna, bruno, carla, dario])
      for (const valori of ["personale = true", "personale = false", "referente = true", "referente = false", "personale = true, referente = true", "nome = 'X', personale = true"])
        await expect(sql(chi, `update profili set ${valori} where id = $1`, chi), valori).rejects.toThrow(/permission denied/);
    await expect(
      sql(dario, "insert into profili (id, nome, cognome, personale, referente) values ($1, 'Dario', 'Rossi', true, true)", dario),
    ).rejects.toThrow(/permission denied/);
    expect(await personale()).toEqual(["Anna", "Carla"]);
    expect(await referenti()).toEqual(["Anna"]);
  });

  it("rifare il profilo non cambia Personale né Referente", async () => {
    await segna(anna, bruno);
    for (const chi of [anna, bruno]) await sql(chi, "select completa_profilo('Nuovo', 'Rossi', '2000-01-01')");
    expect(await db.admin("select personale, referente from profili order by referente")).toEqual([
      { personale: true, referente: false },
      { personale: true, referente: true },
    ]);
  });

  it("solo chi è Personale può diventare Referente", async () => {
    await expect(nomina(anna, bruno)).rejects.toThrow("Solo chi è Personale può diventare Referente");
    expect(await referenti()).toEqual(["Anna"]);
    await segna(anna, bruno);
    await nomina(anna, bruno);
    expect(await referenti()).toEqual(["Anna", "Bruno"]);
  });

  it("a un Referente non si toglie Personale, nemmeno da solo", async () => {
    await segna(anna, bruno);
    await nomina(anna, bruno);
    for (const utente of [anna, bruno])
      await expect(segna(anna, utente, false)).rejects.toThrow("È un Referente: resta Personale finché ha l'incarico");
    expect(await personale()).toEqual(["Anna", "Bruno"]);
  });

  it("il database rifiuta un Referente che non è Personale, anche scritto a mano", async () => {
    await expect(db.admin("update profili set referente = true where id = $1", [bruno])).rejects.toThrow(/referente_e_personale/);
    await expect(db.admin("update profili set personale = false where id = $1", [anna])).rejects.toThrow(/referente_e_personale/);
    await expect(
      db.admin("insert into profili (id, nome, cognome, referente) values ($1, 'Dario', 'Rossi', true)", [dario]),
    ).rejects.toThrow(/referente_e_personale/);
  });
});

describe("Referenti e rimozione", () => {
  beforeEach(() => db.primoReferente(anna));

  it("si nomina solo chi è Membro; si toglie anche chi non è ancora entrato", async () => {
    await expect(sql(anna, "select nomina_referente($1)", dario)).rejects.toThrow(/Non è un Membro/);
    await sql(anna, "select rimuovi_membro($1)", dario);
    expect(await db.admin("select id from auth.users where id = $1", [dario])).toEqual([]);
    await expect(sql(anna, "select rimuovi_membro($1)", dario)).rejects.toThrow(/Non è un Membro/);
  });

  it("chi è rimosso perde subito l'accesso e i suoi dati; rientrando riparte da un profilo nuovo", async () => {
    await segna(anna, bruno);
    await nomina(anna, bruno);
    await sql(anna, "select rimuovi_membro($1)", bruno);
    expect(await db.admin("select id from auth.users where id = $1", [bruno])).toEqual([]);
    // Con la sessione ancora aperta non si rifà il profilo: l'account non c'è più.
    expect(await sql(bruno, "select nome from profili")).toEqual([]);
    await expect(sql(bruno, "select completa_profilo('Bruno', 'Rossi', '2000-01-01')")).rejects.toThrow(/accedi di nuovo/);

    const tornato = await db.utente("Bruno");
    expect(await sql(tornato, "select nome, personale, referente from profili where id = $1", tornato)).toEqual([
      { nome: "Bruno", personale: false, referente: false },
    ]);
  });

  it("se l'ultimo Referente elimina l'account, nessuno ne prende il posto", async () => {
    await sql(anna, "select elimina_account()");
    expect(await referenti()).toEqual([]);
  });

  it("le regole di uscita valgono anche se l'account è cancellato dal pannello di Supabase", async () => {
    const [{ id }] = await sql(bruno, "insert into annunci (tipo, titolo, autore_id) values ('proposta', 'Semina', $1) returning id", bruno);
    await db.admin("delete from auth.users where id = $1", [bruno]);
    expect(await db.admin("select stato, autore_id from annunci where id = $1", [id])).toEqual([
      { stato: "ritirato", autore_id: null },
    ]);
    expect(await db.admin("select id from adesioni where annuncio_id = $1", [id])).toEqual([]);
  });
});

// Avere un profilo è essere Membro: senza, la bacheca non esiste. Le tabelle si leggono dal catalogo,
// così una tabella nuova senza dati di prova o senza protezione fa fallire questi test.
describe("Senza profilo", () => {
  let proposta: string, richiesta: string, conclusa: string, conv: string, messaggio: string, domanda: number;
  let copia: { scuola: string; id: string };

  beforeEach(async () => {
    await db.primoReferente(anna);
    const pubblica = async (tipo: string) =>
      (await sql(anna, "insert into annunci (tipo, titolo, autore_id) values ($1, 'Semina', $2) returning id", tipo, anna))[0].id;
    proposta = await pubblica("proposta");
    richiesta = await pubblica("materiale");
    conclusa = await pubblica("proposta");
    await sql(anna, "select concludi_proposta($1, 'Fatto', true)", conclusa);
    await sql(anna, "insert into storage.objects (bucket_id, name) values ('racconti', $1)", `${conclusa}/1.webp`);
    await sql(bruno, "insert into adesioni (annuncio_id, utente_id) values ($1, $2)", richiesta, bruno);
    conv = (await sql(anna, "select id from conversazioni where proposta_id = $1", proposta))[0].id;
    messaggio = (await sql(anna, "insert into messaggi (conversazione_id, testo) values ($1, 'Ciao') returning id", conv))[0].id;
    await sql(anna, "select segna_conversazione_letta($1)", conv);
    const { altra } = await db.entraInFederazione();
    await sql(anna, "select chiedi_condivisione($1)", proposta);
    domanda = (await sql(anna, "select id from condivisioni where annuncio_id = $1", proposta))[0].id;
    copia = { scuola: altra, id: crypto.randomUUID() };
    const condiviso = {
      id: copia.id, tipo: "proposta", titolo: "Coro", testo: "", luogo: null, quando: null,
      autore: "Ada L.", personale: false, adesioni: 1, proposta: null,
    };
    await db.server.rpc("sostituisci_copie", { p_scuola: altra, p_annunci: [condiviso], p_chiesto_il: new Date().toISOString() });
    await db.server.rpc("registra_richiesta", { p_mittente: altra, p_id: crypto.randomUUID(), p_scade: new Date().toISOString() });
    const p_adesso = new Date().toISOString();
    await db.server.rpc("ricevi_segnale", { p_scuola: altra, p_adesso });
    await db.admin("select segnala_cambiamento()");
    await db.server.rpc("prendi_cambiamenti", { p_adesso });
    await db.admin("select segnala_cambiamento()");
    await sql(anna, "select approva_condivisione($1)", domanda);
    const gino = crypto.randomUUID();
    await sql(anna, "select segnala_annuncio($1, 'Spam')", proposta);
    await db.server.rpc("registra_adesione_da_fuori", {
      p_scuola: altra, p_annuncio: proposta, p_persona: gino, p_nome: "Gino", p_cognome: "Bianchi", p_personale: false,
      p_adesso: new Date().toISOString(),
    });
    // Gino legge la Conversazione: ne resta il segno "letto fino a".
    await db.server.rpc("messaggi_per", {
      p_scuola: altra, p_annuncio: proposta, p_persona: gino, p_gruppo: false, p_dopo: 0, p_adesso: new Date().toISOString(),
    });
    await db.server.rpc("prepara_adesione_altrove", {
      p_utente: bruno, p_scuola: altra, p_annuncio: copia.id, p_adesso: new Date().toISOString(),
    });
    await db.admin("select chiudi_adesioni_altrove($1)", [altra]);
    await sql(anna, "select nascondi_copia($1, $2, true)", altra, copia.id);
    await nominaDaEmail("elena@scuola.test");
    await sql(anna, "select registra_utilizzo()");
  });

  it("non si legge nessuna tabella, né con l'accesso né senza", async () => {
    const tabelle = (await db.admin("select tablename from pg_tables where schemaname = 'public' order by tablename")).map(
      (r) => r.tablename as string,
    );
    expect(tabelle).toContain("annunci");
    for (const t of tabelle) {
      expect((await db.admin(`select * from ${t}`)).length, `${t}: servono dati di prova`).toBeGreaterThan(0);
      // Vuota per le policy, oppure vietata del tutto se nessun client la usa.
      const righe = await sql(dario, `select * from ${t}`).catch((e: Error) => {
        if (!/permission denied/.test(e.message)) throw e;
        return [];
      });
      expect(righe, t).toEqual([]);
      await expect(sql(null, `select * from ${t}`), t).rejects.toThrow(/permission denied/);
    }
    expect(await sql(dario, "select * from messaggi_non_letti()")).toEqual([]);
    expect(await sql(dario, "select * from aderenti_da_fuori()")).toEqual([]);
    expect(await sql(dario, "select * from account_della_scuola()")).toEqual([]);
    expect(await sql(dario, "select stato_scambi() as s")).toEqual([{ s: "fuori" }]);
  });

  it("le foto dei Racconti le vede un Membro, non chi è senza profilo o senza accesso", async () => {
    const foto = "select name from storage.objects";
    expect(await sql(bruno, foto)).toEqual([{ name: `${conclusa}/1.webp` }]);
    expect(await sql(dario, foto)).toEqual([]);
    await expect(sql(null, foto)).rejects.toThrow(/permission denied/);
    await expect(
      sql(dario, "insert into storage.objects (bucket_id, name) values ('racconti', $1)", `${conclusa}/2.webp`),
    ).rejects.toThrow(/row-level security/);
  });

  it("non si scrive nulla nelle tabelle", async () => {
    const scritture: [string, unknown[]][] = [
      ["insert into annunci (tipo, titolo, autore_id) values ('proposta', 'Intruso', $1)", [dario]],
      ["insert into annunci (tipo, titolo, autore_id) values ('proposta', 'Intruso', null)", []],
      ["insert into adesioni (annuncio_id, utente_id) values ($1, $2)", [proposta, dario]],
      ["insert into adesioni (annuncio_id, utente_id) values ($1, null)", [proposta]],
      ["insert into messaggi (conversazione_id, testo) values ($1, 'Intruso')", [conv]],
    ];
    for (const [testo, args] of scritture) {
      await expect(sql(dario, testo, ...args), testo).rejects.toThrow(/row-level security/);
      await expect(sql(null, testo, ...args), testo).rejects.toThrow(/permission denied/);
    }
  });

  it("nessuna funzione della bacheca risponde", async () => {
    const chiamate: [string, unknown[]][] = [
      ["accetta_termini('0.1')", []],
      ["nomina_referente($1)", [bruno]],
      ["imposta_personale($1, true)", [bruno]],
      ["rimuovi_membro($1)", [bruno]],
      ["aggiungi_persone('[]')", []],
      ["nuova_password($1)", [bruno]],
      ["modifica_luogo_quando($1, 'X', 'Y')", [proposta]],
      ["concludi_proposta($1, 'X')", [proposta]],
      ["segna_soddisfatta($1)", [richiesta]],
      ["ritira_annuncio($1)", [proposta]],
      ["nascondi_annuncio($1, true)", [proposta]],
      ["nascondi_messaggio($1, true)", [messaggio]],
      ["nascondi_copia($1, $2, false)", [copia.scuola, copia.id]],
      ["segna_conversazione_letta($1)", [conv]],
      ["chiedi_condivisione($1)", [proposta]],
      ["annulla_condivisione($1)", [proposta]],
      ["interrompi_condivisione($1)", [proposta]],
      ["approva_condivisione($1)", [domanda]],
      ["rifiuta_condivisione($1, 'No')", [domanda]],
      ["togli_adesione_da_fuori(1)", []],
      ["togli_adesione_altrove(1)", []],
      ["adesioni_da_chiudere($1)", [proposta]],
      ["togli_adesione_membro(1)", []],
      ["segna_adesione_vista(1)", []],
      ["segnala_annuncio($1, 'No')", [proposta]],
      ["segnala_copia($1, $2, 'No')", [copia.scuola, copia.id]],
      ["segnala_messaggio($1, 'No')", [messaggio]],
      ["segnala_messaggio_altrove($1, $2, false, 1, 'No')", [copia.scuola, copia.id]],
      ["segna_segnalazione_gestita(1)", []],
    ];
    for (const [f, args] of chiamate) {
      await expect(sql(dario, `select ${f}`, ...args), f).rejects.toThrow(/Solo|Completa prima|non disponibile|Non c'è una tua domanda|non c'è più|non è Condiviso|non si può segnalare/);
      await expect(sql(null, `select ${f}`, ...args), f).rejects.toThrow(/permission denied/);
    }
    expect(await db.admin("select stato, nascosto from annunci where id = $1", [proposta])).toEqual([
      { stato: "aperto", nascosto: false },
    ]);
  });

  it("senza accesso non si esegue nessuna funzione, salvo il controllo sulle foto che risponde no", async () => {
    const eseguibili = await db.admin(`
      select p.proname from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.prorettype <> 'trigger'::regtype
        and has_function_privilege('anon', p.oid, 'execute')`);
    expect(eseguibili).toEqual([{ proname: "puo_caricare_foto" }]);
    expect(await sql(null, "select puo_caricare_foto($1) as si", `${conclusa}/2.webp`)).toEqual([{ si: false }]);
  });

  it("completare il profilo basta per vedere la bacheca, da semplice Membro", async () => {
    await sql(dario, "select completa_profilo('Dario', 'Rossi', '2000-01-01')");
    expect(await sql(dario, "select nome from scuola")).toEqual([{ nome: "Scuola di prova" }]);
    expect(await sql(dario, "select id from annunci")).toHaveLength(3);
    expect(await sql(dario, "select nome, referente from profili order by nome")).toEqual([
      { nome: "Anna", referente: true },
      { nome: "Bruno", referente: false },
      { nome: "Dario", referente: false },
    ]);
  });
});
