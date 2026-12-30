// Segnalare una Copia o un Annuncio Condiviso; l'invio all'altra Scuola e la gestione.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chiamaScuola } from "../supabase/functions/_shared/richieste.ts";
import { type Rete, type Scuola, creaRete, perdiRisposta } from "./rete";

let rete: Rete, volta: Scuola, galvani: Scuola;
let anna: string, bruno: string, carla: string, gino: string, gaia: string;
// Anna è Referente del Volta, che condivide gli Annunci di Bruno; Carla è una studentessa del Volta.
// Gino è uno studente del Galvani e Gaia una sua Referente.

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  rete = await creaRete("Volta", "Galvani");
  [volta, galvani] = rete.scuole;
  [anna, bruno, carla, gino, gaia] = await Promise.all([
    volta.referente("Anna", "Verdi"), volta.utente("Bruno", "De Luca"), volta.utente("Carla", "Rossi"),
    galvani.utente("Gino", "Bianchi"), galvani.referente("Gaia", "Neri"),
  ]);
});

const sql = (scuola: Scuola, chi: string, testo: string, ...args: unknown[]) => scuola.db.as(chi, (q) => q(testo, args));
async function condiviso(titolo = "Robotica"): Promise<string> {
  const [{ id }] = await sql(volta, bruno,
    "insert into annunci (tipo, titolo, testo, autore_id) values ('proposta', $1, 'Il giovedì', $2) returning id", titolo, bruno);
  await sql(volta, bruno, "select chiedi_condivisione($1)", id);
  await sql(volta, anna, "select approva_condivisione(id) from condivisioni where annuncio_id = $1", id);
  await galvani.lavoro("federazione-copie");
  return id;
}
const segnalaCopia = (chi: string, copia: string, motivo = "Contenuto offensivo") =>
  sql(galvani, chi, "select segnala_copia($1, $2, $3)", volta.id, copia, motivo);
/** "Da vedere" di un Referente: ciò che l'app legge. */
const segnalazioni = (scuola: Scuola, chi: string) =>
  sql(scuola, chi, "select oggetto, titolo, testo, motivo, segnalante, autore_id, autore, gestita_il from segnalazioni order by id");

describe("Segnalare una Copia", () => {
  it("la Segnalazione arriva ai Referenti di entrambe le Scuole, con contenuto e motivo", async () => {
    const p = await condiviso();
    await segnalaCopia(gino, p);
    await galvani.svuotaCoda();
    expect(await segnalazioni(galvani, gaia)).toEqual([expect.objectContaining({
      oggetto: "copia", titolo: "Robotica", testo: "Il giovedì", motivo: "Contenuto offensivo", segnalante: gino, autore: "Bruno D.",
    })]);
    expect(await segnalazioni(volta, anna)).toEqual([expect.objectContaining({
      oggetto: "annuncio", titolo: "Robotica", testo: "Il giovedì", motivo: "Contenuto offensivo", segnalante: null, autore_id: bruno,
    })]);
  });

  it("il nome di chi segnala non lascia la sua Scuola, e gli altri Membri non vedono le Segnalazioni", async () => {
    const p = await condiviso();
    await segnalaCopia(gino, p);
    await galvani.svuotaCoda();
    const uscito = rete.uscito(galvani);
    expect(uscito).toContain("Contenuto offensivo");
    expect(uscito).not.toContain(gino);
    expect(uscito).not.toContain("Gino");
    expect(await segnalazioni(galvani, gino)).toEqual([]);
    expect(await segnalazioni(volta, bruno)).toEqual([]);
  });

  it("si segnala solo una Copia che si vede", async () => {
    const p = await condiviso();
    await sql(galvani, gaia, "select nascondi_copia($1, $2, true)", volta.id, p);
    await expect(segnalaCopia(gino, p)).rejects.toThrow("Questa Copia non c'è più");
    await expect(segnalaCopia(gino, crypto.randomUUID())).rejects.toThrow("Questa Copia non c'è più");
    // Una Referente vede anche quelle Nascoste.
    await segnalaCopia(gaia, p);
    await expect(segnalaCopia(gino, p, " ")).rejects.toThrow("Il motivo");
  });

  it("se l'altra Scuola è spenta resta nella propria, e l'invio si ripete finché non arriva, una volta sola", async () => {
    const p = await condiviso();
    rete.spegni(volta);
    await segnalaCopia(gino, p);
    await galvani.svuotaCoda();
    expect(await segnalazioni(galvani, gaia)).toHaveLength(1);
    rete.accendi(volta);
    // La risposta si perde: l'altra Scuola l'ha ricevuta, ma chi la manda non lo sa e riprova.
    rete.avanza({ minuti: 10 });
    rete.prossima(perdiRisposta);
    await galvani.lavoro("federazione-segnalazioni");
    expect(await segnalazioni(volta, anna)).toHaveLength(1);
    rete.avanza({ minuti: 10 });
    await galvani.lavoro("federazione-segnalazioni");
    expect(await segnalazioni(volta, anna)).toHaveLength(1);
    // Arrivata: non si manda più.
    rete.traffico.length = 0;
    rete.avanza({ minuti: 10 });
    await galvani.lavoro("federazione-segnalazioni");
    expect(rete.traffico).toEqual([]);
  });

  it("con la sospensione dell'altra Scuola non la si manda più, nemmeno dopo la riammissione", async () => {
    const p = await condiviso();
    rete.spegni(volta);
    await segnalaCopia(gino, p);
    await galvani.svuotaCoda();
    await rete.sospendi(volta);
    await rete.leggiElenco(galvani);
    await rete.riammetti(volta);
    rete.accendi(volta);
    await rete.leggiElenco();
    rete.avanza({ minuti: 10 });
    await galvani.lavoro("federazione-segnalazioni");
    expect(await segnalazioni(volta, anna)).toEqual([]);
    expect(await sql(galvani, gaia, "select invio_stato from segnalazioni")).toEqual([{ invio_stato: "annullata" }]);
  });

  it("una Segnalazione falsa da un'altra Scuola non entra: Annuncio mai Condiviso, motivo troppo lungo", async () => {
    const [{ id: privato }] = await sql(volta, bruno,
      "insert into annunci (tipo, titolo, autore_id) values ('proposta', 'Privato', $1) returning id", bruno);
    const manda = (contenuto: unknown) => chiamaScuola(galvani.server, volta.id, "segnalazione", contenuto);
    const invio = () => crypto.randomUUID();
    expect(await manda({ invio: invio(), oggetto: "annuncio", annuncio: privato, motivo: "No" })).toEqual({ esito: "rifiutata" });
    const p = await condiviso();
    expect(await manda({ invio: invio(), oggetto: "annuncio", annuncio: p, motivo: "x".repeat(501) })).toEqual({ esito: "rifiutata" });
    expect(await manda({ invio: invio(), oggetto: "annuncio", annuncio: p, motivo: "" })).toEqual({ esito: "rifiutata" });
    expect(await manda({ invio: invio(), oggetto: "altro", annuncio: p, motivo: "No" })).toEqual({ esito: "rifiutata" });
    expect(await segnalazioni(volta, anna)).toEqual([]);
    expect(await manda({ invio: invio(), oggetto: "annuncio", annuncio: p, motivo: "x".repeat(500) })).toEqual({ esito: "ok" });
    expect(await segnalazioni(volta, anna)).toHaveLength(1);
  });
});

describe("Segnalare un Annuncio Condiviso della propria Scuola", () => {
  it("la vedono i Referenti della Scuola, e non esce niente", async () => {
    const p = await condiviso();
    await sql(volta, carla, "select segnala_annuncio($1, 'Spam')", p);
    await volta.svuotaCoda();
    expect(await segnalazioni(volta, anna)).toEqual([expect.objectContaining({ oggetto: "annuncio", motivo: "Spam", segnalante: carla })]);
    expect(rete.traffico.filter((t) => t.operazione === "segnalazione")).toEqual([]);
  });

  it("solo se è Condiviso", async () => {
    const [{ id }] = await sql(volta, bruno,
      "insert into annunci (tipo, titolo, autore_id) values ('proposta', 'Privato', $1) returning id", bruno);
    await expect(sql(volta, carla, "select segnala_annuncio($1, 'Spam')", id)).rejects.toThrow("non è Condiviso");
  });
});

describe("Gestire una Segnalazione", () => {
  it("ogni Scuola segna la propria come gestita; si cancella 30 giorni dopo", async () => {
    const p = await condiviso();
    await segnalaCopia(gino, p);
    await galvani.svuotaCoda();
    await expect(sql(galvani, gino, "select segna_segnalazione_gestita(id) from segnalazioni")).resolves.toEqual([]);
    const [{ id }] = await galvani.db.admin("select id from segnalazioni");
    await expect(sql(galvani, gino, "select segna_segnalazione_gestita($1)", id)).rejects.toThrow("Solo un Referente");
    await sql(galvani, gaia, "select segna_segnalazione_gestita($1)", id);
    expect((await segnalazioni(galvani, gaia))[0].gestita_il).not.toBeNull();
    expect((await segnalazioni(volta, anna))[0].gestita_il).toBeNull();

    rete.avanza({ giorni: 29 });
    await galvani.lavoro("federazione-segnalazioni-vecchie");
    expect(await segnalazioni(galvani, gaia)).toHaveLength(1);
    rete.avanza({ giorni: 2 });
    await Promise.all([galvani.lavoro("federazione-segnalazioni-vecchie"), volta.lavoro("federazione-segnalazioni-vecchie")]);
    expect(await segnalazioni(galvani, gaia)).toEqual([]);
    expect(await segnalazioni(volta, anna)).toHaveLength(1);
  });

  it("i 30 giorni partono da quando è stata gestita, anche settimane dopo", async () => {
    const p = await condiviso();
    await segnalaCopia(gino, p);
    await galvani.svuotaCoda();
    rete.avanza({ giorni: 40 });
    await sql(galvani, gaia, "select segna_segnalazione_gestita(id) from segnalazioni");
    rete.avanza({ giorni: 29 });
    await galvani.lavoro("federazione-segnalazioni-vecchie");
    expect(await segnalazioni(galvani, gaia)).toHaveLength(1);
    rete.avanza({ giorni: 2 });
    await galvani.lavoro("federazione-segnalazioni-vecchie");
    expect(await segnalazioni(galvani, gaia)).toEqual([]);
  });

  it("una non ancora arrivata all'altra Scuola resta finché non arriva", async () => {
    const p = await condiviso();
    rete.spegni(volta);
    await segnalaCopia(gino, p);
    await galvani.svuotaCoda();
    await sql(galvani, gaia, "select segna_segnalazione_gestita(id) from segnalazioni");
    rete.avanza({ giorni: 31 });
    await galvani.lavoro("federazione-segnalazioni-vecchie");
    expect(await segnalazioni(galvani, gaia)).toHaveLength(1);
    rete.accendi(volta);
    await rete.leggiElenco();
    await galvani.lavoro("federazione-segnalazioni");
    expect(await segnalazioni(volta, anna)).toHaveLength(1);
    await galvani.lavoro("federazione-segnalazioni-vecchie");
    expect(await segnalazioni(galvani, gaia)).toEqual([]);
  });
});
