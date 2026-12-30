// Il nome di chi ha scritto un Messaggio segnalato non sopravvive al suo account, e una Segnalazione non resta
// per sempre (ADR 0004, "Segnalazioni" e "Dati personali").
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Rete, type Scuola, creaRete } from "./rete";

let rete: Rete, volta: Scuola, galvani: Scuola;
let anna: string, bruno: string, gino: string, gaia: string, guido: string;
// Il Volta ospita gli Annunci di Bruno; Anna è sua Referente. Gino e Guido sono studenti del Galvani, Gaia una
// sua Referente.

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  rete = await creaRete("Volta", "Galvani");
  [volta, galvani] = rete.scuole;
  [anna, bruno, gino, gaia, guido] = await Promise.all([
    volta.referente("Anna", "Verdi"), volta.utente("Bruno", "De Luca"),
    galvani.utente("Gino", "Bianchi"), galvani.referente("Gaia", "Neri"), galvani.utente("Guido", "Sala"),
  ]);
});

const sql = (scuola: Scuola, chi: string, testo: string, ...args: unknown[]) => scuola.db.as(chi, (q) => q(testo, args));
async function condiviso(tipo = "proposta"): Promise<string> {
  const [{ id }] = await sql(volta, bruno,
    "insert into annunci (tipo, titolo, autore_id) values ($1, 'Robotica', $2) returning id", tipo, bruno);
  await sql(volta, bruno, "select chiedi_condivisione($1)", id);
  await sql(volta, anna, "select approva_condivisione(id) from condivisioni where annuncio_id = $1", id);
  await galvani.lavoro("federazione-copie");
  return id;
}
const aderisce = async (chi: string, annuncio: string) =>
  expect((await galvani.chiede(chi, "aderisci_altrove", { scuola: volta.id, annuncio })).esito).toBe("ok");
const scriveDaFuori = async (chi: string, annuncio: string, testo: string) =>
  (await galvani.chiede(chi, "scrivi_altrove", { scuola: volta.id, annuncio, gruppo: false, invio: crypto.randomUUID(), testo })).id as number;
const scriveNelVolta = async (annuncio: string, testo: string) => (await sql(volta, bruno,
  `insert into messaggi (conversazione_id, autore_id, testo)
   select id, $2, $3 from conversazioni where proposta_id = $1 returning id`, annuncio, bruno, testo))[0].id as number;
/** Come i Referenti leggono l'autore in "Da vedere": un Membro, nome con Scuola, "Utente di" o "Utente rimosso". */
const autori = async (scuola: Scuola, chi: string) =>
  (await sql(scuola, chi, "select autore_id, autore, autore_scuola from segnalazioni order by id")).map((s) =>
    s.autore_id ?? (s.autore ? `${s.autore} · ${s.autore_scuola}` : s.autore_scuola ? `Utente di ${s.autore_scuola}` : "Utente rimosso"));
async function eliminaAccount(chi: string) {
  await sql(galvani, chi, "select elimina_account()");
  rete.avanza({ minuti: 10 });
  await galvani.lavoro("federazione-adesioni");
}

describe("Chi ha scritto un Messaggio segnalato", () => {
  it("se elimina l'account diventa \"Utente rimosso\" in entrambe le Scuole", async () => {
    const r = await condiviso("esperto");
    await aderisce(gino, r);
    const m = await scriveDaFuori(gino, r, "Insulto");
    await sql(volta, bruno, "select segnala_messaggio($1, 'Offensivo')", m);
    await volta.svuotaCoda();
    expect(await autori(volta, anna)).toEqual([`Gino B. · ${galvani.id}`]);
    // Nella sua Scuola è un Membro: lì si sa chi è.
    expect(await autori(galvani, gaia)).toEqual([gino]);
    await eliminaAccount(gino);
    expect(await autori(volta, anna)).toEqual(["Utente rimosso"]);
    expect(await autori(galvani, gaia)).toEqual(["Utente rimosso"]);
  });

  it("letto da fuori: la Scuola di chi segnala ne conserva il nome solo se è un suo Membro", async () => {
    const p = await condiviso();
    await Promise.all([aderisce(gino, p), aderisce(guido, p)]);
    const [di, delVolta] = [await scriveDaFuori(guido, p, "Insulto"), await scriveNelVolta(p, "Altro insulto")];
    for (const m of [di, delVolta])
      await sql(galvani, gino, "select segnala_messaggio_altrove($1, $2, false, $3, 'No')", volta.id, p, m);
    await galvani.lavoro("federazione-segnalazioni");
    // Che Bruno elimini l'account il Galvani non lo saprebbe: il suo nome non lo conserva.
    expect(await autori(galvani, gaia)).toEqual([guido, `Utente di ${volta.id}`]);
    await eliminaAccount(guido);
    expect(await autori(galvani, gaia)).toEqual(["Utente rimosso", `Utente di ${volta.id}`]);
  });

  it("30 giorni dopo la chiusura diventa \"Utente di\" anche nella Segnalazione", async () => {
    const r = await condiviso("esperto");
    await aderisce(gino, r);
    const m = await scriveDaFuori(gino, r, "Insulto");
    await sql(volta, bruno, "select segnala_messaggio($1, 'Offensivo')", m);
    await sql(volta, bruno, "select ritira_annuncio($1)", r);
    rete.avanza({ giorni: 31 });
    await volta.lavoro("federazione-scadenze-adesioni");
    expect(await autori(volta, anna)).toEqual([`Utente di ${galvani.id}`]);
  });
});

describe("Una Segnalazione mai gestita", () => {
  it("si cancella 90 giorni dopo, anche se non è arrivata all'altra Scuola", async () => {
    const p = await condiviso();
    rete.spegni(volta);
    await sql(galvani, gino, "select segnala_copia($1, $2, 'No')", volta.id, p);
    rete.avanza({ giorni: 89 });
    await galvani.lavoro("federazione-segnalazioni-vecchie");
    expect(await autori(galvani, gaia)).toHaveLength(1);
    rete.avanza({ giorni: 2 });
    await galvani.lavoro("federazione-segnalazioni-vecchie");
    expect(await autori(galvani, gaia)).toEqual([]);
  });
});
