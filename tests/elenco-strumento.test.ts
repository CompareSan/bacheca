// Lo strumento con cui l'associazione tiene l'elenco delle Scuole.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { esegui } from "../scripts/federazione/comandi.ts";
import { leggiElenco, testoFirmato } from "../supabase/functions/_shared/elenco.ts";
import { creaChiavi } from "../supabase/functions/_shared/firma.ts";

type Chiavi = Awaited<ReturnType<typeof creaChiavi>>;
let associazione: Chiavi, altre: Chiavi, volta: Chiavi, galvani: Chiavi;
let file: Map<string, string>;

beforeAll(async () => {
  [associazione, altre, volta, galvani] = await Promise.all([creaChiavi(), creaChiavi(), creaChiavi(), creaChiavi()]);
});
beforeEach(async () => {
  file = new Map();
  await comando("crea", "elenco.json");
});

const conChiave = (privata: string | undefined, ...argomenti: string[]) =>
  esegui(argomenti, {
    privata,
    adesso: () => new Date("2027-01-10T09:00:00Z"),
    leggi: (nome) => file.get(nome),
    scrivi: (nome, testo) => void file.set(nome, testo),
  });
const comando = (...argomenti: string[]) => conChiave(associazione.privata, ...argomenti);

/** L'elenco come lo legge una Scuola, firma compresa. */
const pubblicato = async () => leggiElenco(await testoFirmato(file.get("elenco.json")!, associazione.pubblica));
const aggiungiVolta = async () => {
  await comando("aggiungi", "elenco.json", "Liceo Volta", "https://volta.test/", volta.pubblica);
  return (await pubblicato()).scuole[0].id;
};

describe("Modificare l'elenco", () => {
  it("si parte da un elenco vuoto, già firmato", async () => {
    expect(await pubblicato()).toEqual({ numero: 1, data: "2027-01-10T09:00:00.000Z", scuole: [] });
  });

  it("si aggiunge una Scuola, che riceve un identificativo", async () => {
    const uscita = await comando("aggiungi", "elenco.json", "Liceo Volta", "https://volta.test/", volta.pubblica);
    const { numero, scuole } = await pubblicato();
    expect(numero).toBe(2);
    expect(scuole).toEqual([
      { id: expect.any(String), nome: "Liceo Volta", indirizzo: "https://volta.test", chiave: volta.pubblica, stato: "ammessa", sospensioni: 0 },
    ]);
    expect(uscita).toContain(scuole[0].id);
  });

  it("si cambiano nome, indirizzo e chiave; l'identificativo resta", async () => {
    const id = await aggiungiVolta();
    await comando("modifica", "elenco.json", id, "--nome", "Liceo Alessandro Volta");
    await comando("modifica", "elenco.json", id, "--indirizzo", "https://nuovo.test", "--chiave", galvani.pubblica);
    expect(await pubblicato()).toMatchObject({
      numero: 4,
      scuole: [{ id, nome: "Liceo Alessandro Volta", indirizzo: "https://nuovo.test", chiave: galvani.pubblica, stato: "ammessa" }],
    });
  });

  it("si sospende una Scuola e la si riammette, senza toccare le altre", async () => {
    const id = await aggiungiVolta();
    await comando("aggiungi", "elenco.json", "Liceo Galvani", "https://galvani.test", galvani.pubblica);
    const stati = async () => (await pubblicato()).scuole.map((s) => s.stato);
    await comando("sospendi", "elenco.json", id);
    expect(await stati()).toEqual(["sospesa", "ammessa"]);
    await comando("riammetti", "elenco.json", id);
    expect(await stati()).toEqual(["ammessa", "ammessa"]);
    expect((await pubblicato()).numero).toBe(5);
  });

  it("restano contate le sospensioni, anche dopo la riammissione e le altre modifiche", async () => {
    const id = await aggiungiVolta();
    const sospensioni = async () => (await pubblicato()).scuole[0].sospensioni;
    await comando("sospendi", "elenco.json", id);
    expect(await sospensioni()).toBe(1);
    await comando("riammetti", "elenco.json", id);
    await comando("modifica", "elenco.json", id, "--nome", "Volta");
    expect(await sospensioni()).toBe(1);
    await comando("sospendi", "elenco.json", id);
    expect(await sospensioni()).toBe(2);
  });

  it("si passa a una nuova chiave dell'associazione senza ricominciare da capo", async () => {
    const id = await aggiungiVolta();
    await conChiave(altre.privata, "rifirma", "elenco.json", associazione.pubblica);
    const elenco = leggiElenco(await testoFirmato(file.get("elenco.json")!, altre.pubblica));
    expect(elenco).toMatchObject({ numero: 3, scuole: [{ id, nome: "Liceo Volta" }] });
    await expect(conChiave(altre.privata, "rifirma", "elenco.json", associazione.pubblica)).rejects.toThrow(/firma/);
  });

  it("si controlla un elenco con la sola chiave pubblica", async () => {
    const id = await aggiungiVolta();
    await comando("sospendi", "elenco.json", id);
    const uscita = await conChiave(undefined, "mostra", "elenco.json", associazione.pubblica);
    expect(uscita).toMatch(/n\. 3/);
    expect(uscita).toContain(`${id}  Liceo Volta  https://volta.test  SOSPESA`);
    await expect(conChiave(undefined, "mostra", "elenco.json", altre.pubblica)).rejects.toThrow(/firma/);
  });
});

describe("Errori: il file resta com'era", () => {
  const casi: [string, (id: string) => Promise<string>, RegExp][] = [
    ["sovrascrivere un elenco che c'è già", () => comando("crea", "elenco.json"), /esiste già/],
    ["un file che non c'è", (id) => comando("sospendi", "altro.json", id), /non esiste/],
    ["una Scuola che non c'è", () => comando("sospendi", "elenco.json", crypto.randomUUID()), /Nessuna Scuola/],
    ["riammettere chi non è sospesa", (id) => comando("riammetti", "elenco.json", id), /già/],
    ["una modifica senza modifiche", (id) => comando("modifica", "elenco.json", id), /--nome/],
    ["un'opzione sconosciuta", (id) => comando("modifica", "elenco.json", id, "--stato", "sospesa"), /Opzione sconosciuta/],
    ["un indirizzo non https", (id) => comando("modifica", "elenco.json", id, "--indirizzo", "http://volta.test"), /https/],
    ["una chiave pubblica sbagliata", (id) => comando("modifica", "elenco.json", id, "--chiave", "abc"), /chiave pubblica/],
    ["la chiave privata al posto della pubblica", (id) => comando("modifica", "elenco.json", id, "--chiave", volta.privata), /chiave pubblica/],
    ["la stessa chiave per due Scuole", () => comando("aggiungi", "elenco.json", "Altra", "https://altra.test", volta.pubblica), /stesso valore/],
    ["la chiave privata di un'altra associazione", (id) => conChiave(altre.privata, "sospendi", "elenco.json", id), /firma/],
    ["nessuna chiave privata", (id) => conChiave(undefined, "sospendi", "elenco.json", id), /FEDERAZIONE_CHIAVE_PRIVATA_ASSOCIAZIONE/],
    ["una chiave privata illeggibile", (id) => conChiave("abc", "sospendi", "elenco.json", id), /chiave privata/],
    ["un comando sconosciuto", () => comando("cancella", "elenco.json"), /Comandi/],
  ];
  it.each(casi)("%s", async (_, prova, messaggio) => {
    const id = await aggiungiVolta();
    const prima = new Map(file);
    await expect(prova(id)).rejects.toThrow(messaggio);
    expect(file).toEqual(prima);
  });

  it("un elenco alterato a mano non viene firmato di nuovo", async () => {
    const id = await aggiungiVolta();
    file.set("elenco.json", file.get("elenco.json")!.replace("volta.test", "falso.test"));
    await expect(comando("sospendi", "elenco.json", id)).rejects.toThrow(/firma/);
  });
});

it("la chiave privata non finisce mai nel file", async () => {
  await aggiungiVolta();
  expect(file.get("elenco.json")).not.toContain(associazione.privata);
});

it("dal terminale crea una coppia di chiavi che funziona", async () => {
  const uscita = execFileSync("npm", ["run", "--silent", "federazione", "--", "chiavi"], {
    cwd: join(import.meta.dirname, ".."), encoding: "utf8",
  });
  const [, pubblica, privata] = uscita.match(/pubblica: (\S+)[\s\S]*privata: {2}(\S+)/)!;
  await conChiave(privata, "crea", "nuovo.json");
  expect(await conChiave(undefined, "mostra", "nuovo.json", pubblica)).toMatch(/n\. 1/);
});
