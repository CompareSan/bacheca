// I comandi dell'associazione per tenere l'elenco delle Scuole. Istruzioni: docs/runbook.md, sezione 10.
import { parseArgs } from "node:util";
import {
  type Elenco, type ScuolaInElenco, firmaElenco, leggiElenco, testoFirmato,
} from "../../supabase/functions/_shared/elenco.ts";
import { creaChiavi, daBase64, inBase64 } from "../../supabase/functions/_shared/firma.ts";

export const VARIABILE_CHIAVE = "FEDERAZIONE_CHIAVE_PRIVATA_ASSOCIAZIONE";

const USO = `Comandi:
  chiavi                                                crea una coppia di chiavi
  crea      <file>                                      crea un elenco vuoto
  mostra    <file> <chiave pubblica dell'associazione>  controlla la firma e mostra le Scuole
  aggiungi  <file> <nome> <indirizzo> <chiave pubblica della Scuola>
  modifica  <file> <id> [--nome …] [--indirizzo …] [--chiave …]
  sospendi  <file> <id>
  riammetti <file> <id>
  rifirma   <file> <chiave pubblica precedente>         passa a una nuova chiave dell'associazione
Tranne chiavi e mostra, serve la chiave privata dell'associazione nella variabile ${VARIABILE_CHIAVE}.`;

export interface Ambiente {
  /** Chiave privata dell'associazione. Arriva dall'ambiente, mai da un argomento: resterebbe nella cronologia. */
  privata: string | undefined;
  adesso: () => Date;
  /** undefined = il file non esiste. */
  leggi: (file: string) => string | undefined;
  scrivi: (file: string, testo: string) => void;
}

/** Esegue un comando e restituisce il testo da mostrare. In caso di errore il file non cambia. */
export async function esegui(argomenti: string[], ambiente: Ambiente): Promise<string> {
  const [comando, file, ...resto] = argomenti;
  const servono = (n: number) => {
    if (!file || resto.length !== n) throw new Error(USO);
  };
  switch (comando) {
    case "chiavi": {
      const { pubblica, privata } = await creaChiavi();
      return `Chiave pubblica: ${pubblica}\nChiave privata:  ${privata}\n\n` +
        "La privata va subito nel gestore delle password e in nessun altro posto. La pubblica si può dare a chiunque.";
    }
    case "crea": {
      servono(0);
      if (ambiente.leggi(file) !== undefined) throw new Error(`${file} esiste già`);
      return salva(file, { numero: 1, data: "", scuole: [] }, ambiente);
    }
    case "mostra": {
      servono(1);
      return descrivi(await apri(file, resto[0], ambiente));
    }
    case "aggiungi": {
      servono(3);
      const [nome, indirizzo, chiave] = resto;
      const nuova: ScuolaInElenco =
        { id: crypto.randomUUID(), nome: nome.trim(), indirizzo: pulito(indirizzo), chiave, stato: "ammessa", sospensioni: 0 };
      return modifica(file, ambiente, (scuole) => [...scuole, nuova]);
    }
    case "modifica": {
      const [id, ...opzioni] = resto;
      const values = leggiOpzioni(opzioni);
      if (!file || !id || !Object.keys(values).length) throw new Error(USO);
      return modifica(file, ambiente, (scuole) => cambia(scuole, id, (s) => ({
        ...s,
        nome: values.nome?.trim() ?? s.nome,
        indirizzo: values.indirizzo === undefined ? s.indirizzo : pulito(values.indirizzo),
        chiave: values.chiave ?? s.chiave,
      })));
    }
    case "sospendi":
    case "riammetti": {
      servono(1);
      const stato = comando === "sospendi" ? "sospesa" : "ammessa";
      return modifica(file, ambiente, (scuole) => cambia(scuole, resto[0], (s) => {
        if (s.stato === stato) throw new Error(`${s.nome} è già ${stato}`);
        return { ...s, stato, sospensioni: s.sospensioni + (stato === "sospesa" ? 1 : 0) };
      }));
    }
    case "rifirma": {
      servono(1);
      const elenco = await apri(file, resto[0], ambiente);
      return salva(file, { ...elenco, numero: elenco.numero + 1 }, ambiente);
    }
    default:
      throw new Error(USO);
  }
}

function leggiOpzioni(args: string[]) {
  const testo = { type: "string" } as const;
  try {
    return parseArgs({ args, options: { nome: testo, indirizzo: testo, chiave: testo } }).values;
  } catch {
    throw new Error(`Opzione sconosciuta o senza valore: ${args.join(" ")}\n\n${USO}`);
  }
}

const pulito = (indirizzo: string) => indirizzo.trim().replace(/\/$/, "");

function cambia(scuole: ScuolaInElenco[], id: string, fn: (s: ScuolaInElenco) => ScuolaInElenco): ScuolaInElenco[] {
  if (!scuole.some((s) => s.id === id)) throw new Error(`Nessuna Scuola con identificativo ${id}`);
  return scuole.map((s) => (s.id === id ? fn(s) : s));
}

async function modifica(
  file: string, ambiente: Ambiente, fn: (scuole: ScuolaInElenco[]) => ScuolaInElenco[],
): Promise<string> {
  // Anche l'elenco di partenza deve essere firmato da noi: altrimenti firmeremmo modifiche fatte da altri.
  const elenco = await apri(file, await pubblicaDi(ambiente.privata), ambiente);
  return salva(file, { ...elenco, numero: elenco.numero + 1, scuole: fn(elenco.scuole) }, ambiente);
}

async function apri(file: string, pubblica: string, { leggi }: Ambiente): Promise<Elenco> {
  const testo = leggi(file);
  if (testo === undefined) throw new Error(`${file} non esiste`);
  return leggiElenco(await testoFirmato(testo, pubblica));
}

async function salva(file: string, elenco: Elenco, { privata, adesso, scrivi }: Ambiente): Promise<string> {
  const pubblica = await pubblicaDi(privata);
  const firmato = await firmaElenco({ ...elenco, data: adesso().toISOString() }, privata!);
  // Lo rileggiamo come farebbe una Scuola: un elenco che rifiuterebbe non va scritto.
  const riletto = leggiElenco(await testoFirmato(firmato, pubblica));
  scrivi(file, firmato);
  return descrivi(riletto);
}

async function pubblicaDi(privata: string | undefined): Promise<string> {
  if (!privata) throw new Error(`Manca la chiave privata dell'associazione nella variabile ${VARIABILE_CHIAVE}`);
  try {
    const chiave = await crypto.subtle.importKey("pkcs8", daBase64(privata), "Ed25519", true, ["sign"]);
    const { x } = await crypto.subtle.exportKey("jwk", chiave);
    return inBase64(daBase64(x!.replace(/-/g, "+").replace(/_/g, "/")).buffer);
  } catch {
    throw new Error("La chiave privata dell'associazione non è leggibile: copiala di nuovo dal gestore delle password");
  }
}

const descrivi = ({ numero, data, scuole }: Elenco) =>
  [
    `Elenco n. ${numero} del ${data}, Scuole: ${scuole.length}`,
    ...scuole.map((s) => `${s.id}  ${s.nome}  ${s.indirizzo}  ${s.stato === "sospesa" ? "SOSPESA" : s.stato}`),
  ].join("\n");
