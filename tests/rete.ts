// Una rete di Scuole: ognuna ha un database vero e il vero codice del server, su tutti e due gli
// ingressi. Di simulato ci sono solo la rete, l'orologio e il sito dell'associazione.
//
//   const rete = await creaRete("Volta", "Galvani");
//   const [volta, galvani] = rete.scuole;
//   const anna = await volta.referente("Anna");
//   await volta.chiede(anna, "scuole_raggiungibili");   // come fa l'app di Anna
//   rete.spegni(galvani);
//   rete.prossima(perdi);
//   rete.avanza({ giorni: 7 });
//   expect(rete.uscito(volta)).not.toContain("@");
//
// Un orologio solo: quello della rete. Lo seguono i server (adesso) e i database, perché PGlite prende now()
// da Date.now. Così un'ora scritta con now() da una RPC di un Utente e una con p_adesso dal server si
// confrontano come in produzione, dove p_adesso è l'ora del server o il now() del lavoro pianificato.
import { vi } from "vitest";
import { type ScuolaInElenco, firmaElenco } from "../supabase/functions/_shared/elenco.ts";
import { creaChiavi } from "../supabase/functions/_shared/firma.ts";
import { gestisciLavori } from "../supabase/functions/_shared/lavori.ts";
import { PERCORSO_SCUOLE } from "../supabase/functions/_shared/richieste.ts";
import { gestisciScuole } from "../supabase/functions/_shared/scuole.ts";
import { gestisciUtente } from "../supabase/functions/_shared/utente.ts";
import { createDb } from "./db";

const URL_ELENCO = "https://associazione.test/elenco.json";

/** Ciò che succede a una richiesta in viaggio. `consegna` la fa arrivare e restituisce la risposta. */
export type Disturbo = (richiesta: Request, consegna: (r: Request) => Promise<Response>) => Promise<Response>;

const conCorpo = (r: Request, body: string) =>
  new Request(r.url, { method: r.method, headers: r.headers, body, redirect: r.redirect, signal: r.signal });

/** La richiesta non arriva. */
export const perdi: Disturbo = async () => { throw new TypeError("richiesta persa"); };
/** La richiesta arriva e viene eseguita, ma chi l'ha mandata non lo sa. */
export const perdiRisposta: Disturbo = async (r, consegna) => {
  await consegna(r);
  throw new TypeError("risposta persa");
};
/** La richiesta arriva due volte. Chi l'ha mandata vede la prima risposta. */
export const ripeti: Disturbo = async (r, consegna) => {
  const corpo = await r.text();
  const prima = await consegna(conCorpo(r, corpo));
  await consegna(conCorpo(r, corpo));
  return prima;
};
/** Il corpo cambia lungo la strada; la firma no. */
export const altera = (cambia: (corpo: string) => string): Disturbo => async (r, consegna) =>
  consegna(conCorpo(r, cambia(await r.text())));
/** L'altra Scuola risponde così, qualunque cosa le si chieda. */
export const rispondi = (risposta: () => Response): Disturbo => async () => risposta();
/** Non risponde mai: si esce solo quando chi chiama si stanca. */
export const muta: Disturbo = (r) =>
  new Promise((_, no) => r.signal.addEventListener("abort", () => no(r.signal.reason)));

/** Una richiesta tra server, o la sua risposta, come è uscita da una Scuola. */
export interface Passaggio {
  da: string;
  a: string;
  /** Stato HTTP della risposta. null = è una richiesta. */
  stato: number | null;
  operazione: string | null;
  /** Il contenuto della richiesta, o il corpo della risposta. */
  contenuto: any;
  /** Tutto ciò che è uscito: indirizzo, intestazioni e corpo. */
  testo: string;
}

export type Rete = Awaited<ReturnType<typeof creaRete>>;
export type Scuola = Awaited<ReturnType<typeof creaScuola>>;

/** Ciò che le Scuole di una rete hanno in comune. */
interface Intorno {
  chiaveAssociazione: string;
  adesso: () => number;
  eSpenta: (scuola: Scuola) => boolean;
  manda: (da: Scuola, richiesta: Request) => Promise<Response>;
}

async function creaScuola(nome: string, intorno: Intorno) {
  const [db, chiavi] = await Promise.all([createDb(), creaChiavi()]);
  const indirizzo = `https://${nome.toLowerCase()}.test`;
  const segretoLavori = crypto.randomUUID();
  const sessioni = new Map<string, string>();
  await db.admin("update scuola set nome = $1", [nome]);
  await db.admin("insert into vault.decrypted_secrets values ('lavori_url', $1), ('lavori_segreto', $2)",
    [`${indirizzo}/functions/v1/lavori`, segretoLavori]);

  const scuola = {
    id: crypto.randomUUID() as string,
    nome,
    indirizzo,
    chiavi,
    db,
    /** Di quanti millisecondi il suo orologio è avanti (o indietro, se negativo) rispetto agli altri. */
    scarto: 0,
    /** La configurazione della sua installazione: i test possono cambiarla. */
    server: {
      db: db.server,
      fetch: ((url, init) => intorno.manda(scuola, new Request(url, init))) as typeof fetch,
      adesso: () => new Date(intorno.adesso() + scuola.scarto),
      idScuola: "",
      chiavePrivata: chiavi.privata,
      chiaveAssociazione: intorno.chiaveAssociazione,
      urlElenco: URL_ELENCO,
      segretoLavori,
      utenteDellaSessione: async (token: string) => sessioni.get(token) ?? null,
    },

    /** Un Membro della Scuola. Per agire nel suo database: `scuola.db.as(utente, (q) => q("…"))`. */
    utente: db.utente,
    async referente(nomeUtente: string, cognome?: string) {
      const id = await db.utente(nomeUtente, cognome);
      await db.primoReferente(id);
      return id;
    },
    sessione(utente: string): string {
      const token = crypto.randomUUID();
      sessioni.set(token, utente);
      return token;
    },

    /** Manda una richiesta a uno degli ingressi, senza passare dalla rete simulata. */
    async riceve(funzione: "utente" | "scuole" | "lavori", init: RequestInit): Promise<Response> {
      const r = new Request(`${indirizzo}/functions/v1/${funzione}`, { method: "POST", ...init });
      if (funzione === "utente") return gestisciUtente(r, scuola.server);
      return funzione === "scuole" ? gestisciScuole(r, scuola.server) : gestisciLavori(r, scuola.server);
    },

    /** Ciò che l'app chiede al proprio server. Se il server rifiuta, lancia un errore con il suo codice. */
    async chiede<T = any>(utente: string, operazione: string, dati?: unknown): Promise<T> {
      if (intorno.eSpenta(scuola)) throw new TypeError(`${nome} è spenta`);
      const r = await scuola.riceve("utente", {
        headers: { authorization: `Bearer ${scuola.sessione(utente)}` },
        body: JSON.stringify({ operazione, dati }),
      });
      const corpo = await r.json();
      if (!r.ok) throw new Error(corpo.errore);
      return corpo.risposta;
    },

    /**
     * Fa partire un lavoro pianificato, con il nome che ha in cron.job, e lo porta a termine. Il now()
     * scritto nella pianificazione diventa l'orologio della rete. Restituisce gli stati HTTP, se è un
     * lavoro che passa dal server.
     */
    async lavoro(nomeLavoro: string): Promise<number[]> {
      const [l] = await db.admin("select command from cron.job where jobname = $1", [nomeLavoro]);
      if (!l) throw new Error(`Nessun lavoro ${nomeLavoro}`);
      const adesso = `'${scuola.server.adesso().toISOString()}'::timestamptz`;
      await db.pg.exec(l.command.replaceAll("now()", adesso));
      return scuola.svuotaCoda();
    },

    /** Esegue ciò che il database ha chiesto al proprio server con pg_net, come i segnali. */
    async svuotaCoda(): Promise<number[]> {
      const coda = await db.admin("delete from net.http_request_queue returning headers, body");
      return Promise.all(coda.map(async ({ headers, body }) =>
        (await scuola.riceve("lavori", { headers, body: JSON.stringify(body) })).status));
    },
  };
  scuola.server.idScuola = scuola.id;
  return scuola;
}

/** Le Scuole sono tutte Ammesse e hanno già letto l'elenco. L'orologio parte da adesso e sta fermo. */
export async function creaRete(...nomi: string[]) {
  const associazione = await creaChiavi();
  let ora = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => ora);
  let numero = 0;
  const disturbi: Disturbo[] = [];
  const spente = new Set<string>();
  const traffico: Passaggio[] = [];

  function annota(da: string, a: string, r: Request | Response, corpo: string, richiesta?: Passaggio) {
    let letto: any = null;
    try { letto = JSON.parse(corpo); } catch { /* resta in `testo` */ }
    const passaggio: Passaggio = {
      da, a,
      stato: r instanceof Response ? r.status : null,
      operazione: richiesta ? richiesta.operazione : (letto?.operazione ?? null),
      contenuto: richiesta ? letto : letto?.contenuto,
      testo: [r.url, ...[...r.headers].map((h) => h.join(": ")), corpo].join("\n"),
    };
    traffico.push(passaggio);
    return passaggio;
  }

  async function rete(da: Scuola, richiesta: Request): Promise<Response> {
    if (spente.has(da.id)) throw new TypeError(`${da.nome} è spenta`);
    if (richiesta.url === URL_ELENCO) {
      if (esposto.elencoPubblicato === null) throw new TypeError("sito dell'elenco spento");
      return new Response(esposto.elencoPubblicato);
    }
    const a = scuole.find((s) => richiesta.url === s.indirizzo + PERCORSO_SCUOLE);
    const uscita = annota(da.nome, a?.nome ?? richiesta.url, richiesta, await richiesta.clone().text());
    const consegna = async (r: Request) => {
      if (!a || spente.has(a.id)) throw new TypeError("nessuna risposta");
      const risposta = await a.riceve("scuole", { headers: r.headers, body: await r.text() });
      annota(a.nome, da.nome, risposta, await risposta.clone().text(), uscita);
      return risposta;
    };
    const disturbo = disturbi.shift();
    const risposta = disturbo ? await disturbo(richiesta, consegna) : await consegna(richiesta);
    // Come fa fetch, se chi chiama non lo impedisce.
    if (risposta.status >= 300 && risposta.status < 400 && richiesta.redirect === "follow")
      return rete(da, new Request(risposta.headers.get("location")!));
    return risposta;
  }

  const scuole: Scuola[] = await Promise.all(nomi.map((nome) => creaScuola(nome, {
    chiaveAssociazione: associazione.pubblica,
    adesso: () => ora,
    eSpenta: (s) => spente.has(s.id),
    manda: rete,
  })));
  const iniziale = ({ id, nome, indirizzo, chiavi }: Scuola): ScuolaInElenco =>
    ({ id, nome, indirizzo, chiave: chiavi.pubblica, stato: "ammessa", sospensioni: 0 });
  const voci = new Map(scuole.map((s) => [s.id, iniziale(s)]));

  const esposto = {
    scuole,

    // ── Orologio
    adesso: () => new Date(ora),
    avanza({ secondi = 0, minuti = 0, ore = 0, giorni = 0 }) {
      ora += (((giorni * 24 + ore) * 60 + minuti) * 60 + secondi) * 1000;
    },

    // ── Rete
    /** Spenta: non risponde, non chiama nessuno e i suoi Utenti non la raggiungono. */
    spegni: (scuola: Scuola) => void spente.add(scuola.id),
    accendi: (scuola: Scuola) => void spente.delete(scuola.id),
    /** Disturba la prossima richiesta tra Scuole. Più chiamate si mettono in fila. */
    prossima: (disturbo: Disturbo) => void disturbi.push(disturbo),
    /** Tutto ciò che è passato tra i server, in ordine. Per ricominciare: `rete.traffico.length = 0`. */
    traffico,
    /** Tutto ciò che è uscito dal server di una Scuola verso le altre, richieste e risposte. */
    uscito: (scuola: Scuola) => traffico.filter((p) => p.da === scuola.nome).map((p) => p.testo).join("\n\n"),

    // ── Associazione
    /** Il file sul sito dell'associazione. I test possono sostituirlo con uno falso, o con null (sito spento). */
    elencoPubblicato: null as string | null,
    /**
     * Pubblica un elenco in cui una Scuola è cambiata, o non c'è più (null: si rimette con {}). Vale per
     * una Scuola solo quando lo legge. Le sospensioni le conta da solo, come lo strumento dell'associazione.
     */
    async cambiaElenco(scuola: Scuola, cambio: Partial<ScuolaInElenco> | null): Promise<void> {
      const voce = voci.get(scuola.id) ?? iniziale(scuola);
      const sospensioni = voce.sospensioni + (voce.stato === "ammessa" && cambio?.stato === "sospesa" ? 1 : 0);
      if (cambio) voci.set(scuola.id, { ...voce, sospensioni, ...cambio });
      else voci.delete(scuola.id);
      await pubblica();
    },
    sospendi: (scuola: Scuola) => esposto.cambiaElenco(scuola, { stato: "sospesa" }),
    riammetti: (scuola: Scuola) => esposto.cambiaElenco(scuola, { stato: "ammessa" }),
    /** Le Scuole indicate (tutte, se non se ne indica nessuna) leggono l'elenco con il loro lavoro pianificato. */
    async leggiElenco(...quali: Scuola[]) {
      const accese = (quali.length ? quali : scuole).filter((s) => !spente.has(s.id));
      await Promise.all(accese.map((s) => s.lavoro("federazione-elenco")));
    },
  };
  async function pubblica() {
    esposto.elencoPubblicato = await firmaElenco(
      { numero: ++numero, data: new Date(ora).toISOString(), scuole: [...voci.values()] }, associazione.privata);
  }

  await pubblica();
  await esposto.leggiElenco();
  return esposto;
}
