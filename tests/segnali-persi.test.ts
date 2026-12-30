// Cosa succede se un segnale si perde, e la scadenza delle Copie.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Rete, type Scuola, creaRete, perdi } from "./rete";

let rete: Rete, volta: Scuola, galvani: Scuola;
let anna: string, bruno: string, gino: string;
// Anna è Referente del Volta e Bruno uno studente; Gino è uno studente del Galvani.

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  rete = await creaRete("Volta", "Galvani");
  [volta, galvani] = rete.scuole;
  [anna, bruno, gino] = await Promise.all([
    volta.referente("Anna", "Verdi"), volta.utente("Bruno", "De Luca"), galvani.utente("Gino", "Bianchi"),
  ]);
});

const sql = (chi: string, testo: string, ...args: unknown[]) => volta.db.as(chi, (q) => q(testo, args));
async function pubblica(titolo = "Orto", tipo = "proposta", proposta: string | null = null): Promise<string> {
  const [a] = await sql(bruno, "insert into annunci (tipo, titolo, autore_id, proposta_id) values ($1, $2, $3, $4) returning id",
    tipo, titolo, bruno, proposta);
  return a.id;
}
async function condiviso(...dati: Parameters<typeof pubblica>): Promise<string> {
  const id = await pubblica(...dati);
  await sql(bruno, "select chiedi_condivisione($1)", id);
  await sql(anna, "select approva_condivisione(id) from condivisioni where annuncio_id = $1", id);
  return id;
}
const copie = () => galvani.db.as(gino, (q) => q("select titolo, luogo, quando, autore, personale, adesioni from copie order by titolo"));
const titoli = async () => (await copie()).map((c) => c.titolo);

/** Ciò che parte subito dopo un'azione: il segnale del Volta, poi lo scaricamento del Galvani. */
async function subito() {
  await volta.svuotaCoda();
  await galvani.svuotaCoda();
}
/** Passa un minuto, e in ogni Scuola parte il lavoro che riprende ciò che era rimasto indietro. */
async function unMinuto() {
  rete.avanza({ minuti: 1 });
  await volta.lavoro("federazione-segnali");
  await galvani.lavoro("federazione-segnali");
}
/** Le Copie sono aggiornate e non c'è più niente in attesa, come dopo un'ora tranquilla. */
async function tranquillo() {
  await subito();
  await unMinuto();
  rete.avanza({ ore: 1 });
  rete.traffico.length = 0;
}

describe("Se il segnale non arriva", () => {
  it("perso: la Copia si corregge con l'aggiornamento di ogni ora", async () => {
    const orto = await condiviso();
    await tranquillo();
    await sql(bruno, "select interrompi_condivisione($1)", orto);
    rete.prossima(perdi);
    await subito();
    await unMinuto();
    expect(await titoli()).toEqual(["Orto"]);
    await galvani.lavoro("federazione-copie");
    expect(await titoli()).toEqual([]);
  });

  it("la Scuola era spenta: si corregge al primo aggiornamento quando si riaccende", async () => {
    const orto = await condiviso();
    await tranquillo();
    rete.spegni(galvani);
    await sql(bruno, "select modifica_luogo_quando($1, 'Aula 3', null)", orto);
    expect(await volta.svuotaCoda()).toEqual([204]);
    rete.accendi(galvani);
    expect(await copie()).toMatchObject([{ luogo: null }]);
    await galvani.lavoro("federazione-copie");
    expect(await copie()).toMatchObject([{ luogo: "Aula 3" }]);
  });

  it("il lavoro non è partito: lo riprende quello di ogni minuto", async () => {
    const orto = await condiviso();
    await tranquillo();
    await sql(bruno, "select modifica_luogo_quando($1, 'Aula 3', null)", orto);
    await volta.db.admin("truncate net.http_request_queue");
    await unMinuto();
    expect(await copie()).toMatchObject([{ luogo: "Aula 3" }]);
  });

  it.each([
    ["Vault non è configurato", "truncate vault.decrypted_secrets"],
    ["Vault non c'è", "drop schema vault cascade"],
    ["pg_net non c'è", "drop schema net cascade"],
  ])("%s: l'azione dell'Autore riesce lo stesso", async (_, guasto) => {
    const orto = await condiviso();
    await volta.db.pg.exec(`delete from cambiamenti_condivisi; ${guasto}`);
    await sql(bruno, "select modifica_luogo_quando($1, 'Aula 3', null)", orto);
    expect(await sql(anna, "select luogo from annunci")).toEqual([{ luogo: "Aula 3" }]);
    await sql(bruno, "select interrompi_condivisione($1)", orto);
    expect(await sql(anna, "select stato from condivisioni")).toEqual([{ stato: "interrotta" }]);
  });
});

describe("Scadenza delle Copie", () => {
  const scadenza = () => galvani.lavoro("federazione-copie-scadute");

  it("con la Scuola di origine spenta la Copia resta, e sparisce dopo 7 giorni senza conferma", async () => {
    await condiviso();
    await galvani.lavoro("federazione-copie");
    rete.spegni(volta);
    rete.avanza({ giorni: 6, ore: 23 });
    await rete.leggiElenco(galvani);
    await galvani.lavoro("federazione-copie");
    await scadenza();
    expect(await titoli()).toEqual(["Orto"]);
    rete.avanza({ ore: 2 });
    await rete.leggiElenco(galvani);
    await galvani.lavoro("federazione-copie");
    await scadenza();
    expect(await titoli()).toEqual([]);
    // Quando la Scuola torna, torna anche la Copia.
    rete.accendi(volta);
    await rete.leggiElenco(volta);
    await galvani.lavoro("federazione-copie");
    await scadenza();
    expect(await titoli()).toEqual(["Orto"]);
  });

  it("una Copia confermata non scade, anche se non cambia mai; quelle di un'altra Scuola sì", async () => {
    rete = await creaRete("Volta", "Galvani", "Curie");
    [volta, galvani] = rete.scuole;
    const curie = rete.scuole[2];
    [anna, bruno, gino] = await Promise.all([volta.referente("Anna"), volta.utente("Bruno"), galvani.utente("Gino")]);
    await condiviso();
    await galvani.lavoro("federazione-copie");
    await galvani.db.server.rpc("sostituisci_copie", {
      p_scuola: curie.id, p_chiesto_il: rete.adesso().toISOString(),
      p_annunci: [{ id: crypto.randomUUID(), tipo: "proposta", titolo: "Coro", testo: "", luogo: null, quando: null,
        autore: "Ada L.", personale: false, adesioni: 1, proposta: null }],
    });
    expect(await titoli()).toEqual(["Coro", "Orto"]);
    rete.spegni(curie);
    rete.avanza({ giorni: 8 });
    await rete.leggiElenco();
    await galvani.lavoro("federazione-copie");
    await scadenza();
    expect(await titoli()).toEqual(["Orto"]);
  });
});

it("nessun client manda segnali, ne riceve o fa scadere le Copie, nemmeno un Referente", async () => {
  for (const testo of [
    "select segnala_cambiamento()", "select prendi_cambiamenti(now())", "select riprendi_segnali()",
    `select ricevi_segnale('${galvani.id}', now())`, "select prendi_segnali_ricevuti(now())",
    "select prova_lavoro('copie')", "select cancella_copie_scadute(now())", `select e_condiviso('${galvani.id}')`,
    "select * from cambiamenti_condivisi", "select * from segnali_ricevuti", "select * from ultimo_segnale",
  ]) await expect(sql(anna, testo), testo).rejects.toThrow(/permission denied/);
});
