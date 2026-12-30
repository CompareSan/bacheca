// Un Referente Nasconde una Copia sulla bacheca della propria Scuola.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Rete, type Scuola, creaRete } from "./rete";

let rete: Rete, volta: Scuola, galvani: Scuola, curie: Scuola;
let anna: string, gaia: string, gino: string, carla: string, orto: string;
// Anna, Referente del Volta, ha Condiviso "Coro" e "Orto", già arrivati al Galvani e al Curie.
// Gaia è Referente del Galvani e Gino uno studente; Carla è una studentessa del Curie.

beforeEach(async () => {
  vi.restoreAllMocks();
  rete = await creaRete("Volta", "Galvani", "Curie");
  // Anche il now() dei database (PGlite) segue l'orologio della rete.
  [volta, galvani, curie] = rete.scuole;
  [anna, gaia, gino, carla] = await Promise.all([
    volta.referente("Anna"), galvani.referente("Gaia"), galvani.utente("Gino"), curie.utente("Carla"),
  ]);
  await condividi(await pubblica("Coro"));
  orto = await pubblica("Orto");
  await condividi(orto);
  await aggiorna();
});

const pubblica = async (titolo: string): Promise<string> => (await volta.db.as(anna, (q) =>
  q("insert into annunci (tipo, titolo, autore_id) values ('proposta', $1, $2) returning id", [titolo, anna])))[0].id;
const condividi = (id: string) => volta.db.as(anna, async (q) => {
  await q("select chiedi_condivisione($1)", [id]);
  await q("select approva_condivisione(id) from condivisioni where annuncio_id = $1 and stato = 'in_attesa'", [id]);
});
const interrompi = (id: string) => volta.db.as(anna, (q) => q("select interrompi_condivisione($1)", [id]));
const aggiorna = () => Promise.all([galvani, curie].map((s) => s.lavoro("federazione-copie")));
const nascondi = (chi: string, nascosta = true) =>
  galvani.db.as(chi, (q) => q("select nascondi_copia($1, $2, $3)", [volta.id, orto, nascosta]));
/** Le Copie che un Membro legge chiamando direttamente il server: titolo e se è Nascosta. */
const viste = async (scuola: Scuola, chi: string) => Object.fromEntries(
  (await scuola.db.as(chi, (q) => q("select titolo, nascosta from copie"))).map((c) => [c.titolo, c.nascosta]));

const TUTTE = { Coro: false, Orto: false };
const ORTO_NASCOSTA = { Coro: false, Orto: true };

describe("Nascondere una Copia", () => {
  it("la toglie ai Membri e non ai Referenti, che possono mostrarla di nuovo", async () => {
    await nascondi(gaia);
    expect(await viste(galvani, gino)).toEqual({ Coro: false });
    expect(await viste(galvani, gaia)).toEqual(ORTO_NASCOSTA);
    await nascondi(gaia, false);
    expect(await viste(galvani, gino)).toEqual(TUTTE);
    expect(await viste(galvani, gaia)).toEqual(TUTTE);
    await aggiorna();
    expect(await viste(galvani, gino)).toEqual(TUTTE);
  });

  it("non cambia niente per l'originale e per le altre Scuole, che non lo vengono a sapere", async () => {
    rete.traffico.length = 0;
    await nascondi(gaia);
    await galvani.svuotaCoda();
    expect(rete.traffico).toEqual([]);
    await aggiorna();
    expect(await viste(curie, carla)).toEqual(TUTTE);
    expect(await volta.db.as(anna, (q) => q("select nascosto from annunci where id = $1", [orto]))).toEqual([{ nascosto: false }]);
  });

  it("possono farlo solo i Referenti", async () => {
    await expect(nascondi(gino)).rejects.toThrow("Solo un Referente può nascondere una Copia");
    await nascondi(gaia);
    await expect(nascondi(gino, false)).rejects.toThrow("Solo un Referente può nascondere una Copia");
    expect(await viste(galvani, gino)).toEqual({ Coro: false });
    for (const sql of ["update copie set nascosta = false", "delete from copie_nascoste", "select * from copie_nascoste"])
      await expect(galvani.db.as(gaia, (q) => q(sql)), sql).rejects.toThrow(/permission denied/);
  });

  it("una Copia che intanto è sparita non si può Nascondere", async () => {
    await interrompi(orto);
    await aggiorna();
    await expect(nascondi(gaia)).rejects.toThrow("Questa Copia non c'è più");
  });
});

describe("Una Copia Nascosta lo resta", () => {
  beforeEach(() => nascondi(gaia));
  const ancoraNascosta = async () => {
    expect(await viste(galvani, gaia)).toEqual(ORTO_NASCOSTA);
    expect(await viste(galvani, gino)).toEqual({ Coro: false });
  };

  it("quando la Copia si aggiorna", async () => {
    await volta.db.as(anna, (q) => q("select modifica_luogo_quando($1, 'Aula 3', null)", [orto]));
    await aggiorna();
    expect(await galvani.db.as(gaia, (q) => q("select luogo from copie where id = $1", [orto]))).toEqual([{ luogo: "Aula 3" }]);
    await ancoraNascosta();
  });

  it("se smette di essere Condivisa e poi torna; intanto qui non ne resta il contenuto", async () => {
    await interrompi(orto);
    await aggiorna();
    expect(await viste(galvani, gaia)).toEqual({ Coro: false });
    expect(await galvani.db.admin("select * from copie_nascoste")).toEqual([{ scuola_id: volta.id, id: orto }]);
    await condividi(orto);
    await aggiorna();
    await ancoraNascosta();
  });

  it("se scade perché la Scuola di origine è spenta da 7 giorni, e poi torna", async () => {
    rete.spegni(volta);
    rete.avanza({ giorni: 8 });
    await rete.leggiElenco();
    await galvani.lavoro("federazione-copie-scadute");
    expect(await viste(galvani, gaia)).toEqual({});
    rete.accendi(volta);
    await rete.leggiElenco();
    await aggiorna();
    await ancoraNascosta();
  });

  it("dopo una sospensione della Scuola di origine", async () => {
    await rete.sospendi(volta);
    await rete.leggiElenco();
    expect(await viste(galvani, gaia)).toEqual({});
    await rete.riammetti(volta);
    await rete.leggiElenco();
    await aggiorna();
    await ancoraNascosta();
  });

  it("se la Scuola di origine esce dall'elenco e poi torna", async () => {
    await rete.cambiaElenco(volta, null);
    await rete.leggiElenco();
    expect(await viste(galvani, gaia)).toEqual({});
    await rete.cambiaElenco(volta, {});
    await rete.leggiElenco();
    await aggiorna();
    await ancoraNascosta();
  });
});
