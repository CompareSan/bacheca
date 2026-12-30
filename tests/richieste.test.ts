// Due Scuole si riconoscono dalla firma e rifiutano tutto il resto.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { creaChiavi, firma } from "../supabase/functions/_shared/firma.ts";
import { type Richiesta, PROTOCOLLO, firmaRichiesta } from "../supabase/functions/_shared/richieste.ts";
import { type Rete, type Scuola, altera, creaRete, muta, perdi, perdiRisposta, ripeti, rispondi } from "./rete";

let rete: Rete, volta: Scuola, galvani: Scuola, curie: Scuola;
let anna: string, bruno: string;

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  rete = await creaRete("Volta", "Galvani", "Curie");
  [volta, galvani, curie] = rete.scuole;
  anna = await volta.referente("Anna");
});

/** Come Anna, Referente del Volta, vede un'altra Scuola. */
async function esito(scuola = galvani) {
  const esiti = await volta.chiede<{ id: string; esito: string }[]>(anna, "scuole_raggiungibili");
  return esiti.find((e) => e.id === scuola.id)?.esito;
}

/** Una richiesta del Volta al Galvani, scritta a mano per poterla falsificare. */
const richiesta = (cambio: Partial<Richiesta> = {}): Richiesta => ({
  protocollo: PROTOCOLLO, mittente: volta.id, destinatario: galvani.id, operazione: "raggiungibile",
  contenuto: null, inviata: rete.adesso().toISOString(), id: crypto.randomUUID(), ...cambio,
});
async function consegna(r: { corpo: string | Uint8Array<ArrayBuffer>; firma?: string }, a = galvani) {
  const risposta = await a.riceve("scuole", { headers: r.firma === undefined ? {} : { "x-firma": r.firma }, body: r.corpo });
  return [risposta.status, await risposta.json()];
}
const manda = async (cambio: Partial<Richiesta> = {}, chiavi = volta.chiavi) =>
  consegna(await firmaRichiesta(richiesta(cambio), chiavi.privata));

const ACCETTATA = [200, { risposta: true }];
const NON_RICONOSCIUTA = [401, { errore: "non_riconosciuta" }];

describe("Una richiesta tra due Scuole in elenco", () => {
  it("riesce, e un Referente vede quali Scuole sono raggiungibili", async () => {
    rete.spegni(curie);
    expect(await esito(galvani)).toBe("raggiungibile");
    expect(await esito(curie)).toBe("non_raggiungibile");
    expect(await esito(volta)).toBeUndefined();
    rete.accendi(curie);
    expect(await esito(curie)).toBe("raggiungibile");
  });

  it("porta la versione del protocollo, ed esce solo ciò che serve", async () => {
    await esito();
    const uscita = rete.traffico.find((p) => p.da === "Volta" && p.a === "Galvani")!;
    expect(JSON.parse(uscita.testo.split("\n").at(-1)!)).toEqual({
      protocollo: 1, mittente: volta.id, destinatario: galvani.id, operazione: "raggiungibile",
      contenuto: null, inviata: rete.adesso().toISOString(), id: expect.any(String),
    });
    expect(rete.uscito(volta)).not.toMatch(/Anna|@|Bearer/);
    expect(rete.uscito(volta)).not.toContain(anna);
  });

  it("va all'indirizzo dell'elenco: se cambia, si scrive al nuovo", async () => {
    await rete.cambiaElenco(galvani, { indirizzo: "https://galvani-nuovo.test" });
    expect(await esito()).toBe("raggiungibile");
    await rete.leggiElenco(volta);
    rete.traffico.length = 0;
    expect(await esito()).toBe("non_raggiungibile");
    expect(rete.traffico.map((p) => p.a)).toContain("https://galvani-nuovo.test/functions/v1/scuole");
  });

  it("due Scuole che si chiamano nello stesso momento si rispondono, senza altre richieste", async () => {
    await rete.cambiaElenco(curie, null);
    await rete.leggiElenco();
    const gino = await galvani.referente("Gino");
    // Nessuna delle due richieste arriva finché non sono partite entrambe.
    let partite = 0, via = () => {};
    const entrambe = new Promise<void>((si) => { via = si; });
    for (let i = 0; i < 2; i++)
      rete.prossima(async (r, arriva) => {
        if (++partite === 2) via();
        await entrambe;
        return arriva(r);
      });
    const risposte = await Promise.all([
      volta.chiede(anna, "scuole_raggiungibili"), galvani.chiede(gino, "scuole_raggiungibili"),
    ]);
    expect(risposte).toEqual([
      [{ id: galvani.id, esito: "raggiungibile" }], [{ id: volta.id, esito: "raggiungibile" }],
    ]);
    expect(rete.traffico).toHaveLength(4);
  });
});

describe("Una richiesta da rifiutare", () => {
  it("non firmata, o con una firma che non è una firma", async () => {
    const { corpo } = await firmaRichiesta(richiesta(), volta.chiavi.privata);
    for (const f of [undefined, "", "non base64!", "AAAA"]) expect(await consegna({ corpo, firma: f })).toEqual(NON_RICONOSCIUTA);
    expect(await consegna({ corpo, firma: (await firmaRichiesta(JSON.parse(corpo), volta.chiavi.privata)).firma })).toEqual(ACCETTATA);
  });

  it("alterata dopo la firma, in un campo qualunque o anche solo in uno spazio", async () => {
    const vera = await firmaRichiesta(richiesta(), volta.chiavi.privata);
    const altri = richiesta({ operazione: "altro", contenuto: { x: 1 }, mittente: curie.id, inviata: new Date(0).toISOString() });
    for (const campo of ["operazione", "contenuto", "mittente", "inviata", "id"] as const) {
      const corpo = JSON.stringify({ ...JSON.parse(vera.corpo), [campo]: altri[campo] });
      expect(await consegna({ ...vera, corpo }), campo).toEqual(NON_RICONOSCIUTA);
    }
    expect(await consegna({ ...vera, corpo: vera.corpo + " " })).toEqual(NON_RICONOSCIUTA);
    expect(await consegna(vera)).toEqual(ACCETTATA);
  });

  it("alterata lungo la strada: chi l'ha mandata sa che non è riuscita", async () => {
    await rete.cambiaElenco(curie, null);
    await rete.leggiElenco();
    rete.prossima(altera((corpo) => corpo.replace("raggiungibile", "altro")));
    expect(await esito()).toBe("rifiutata");
    expect(await esito()).toBe("raggiungibile");
  });

  it("scaduta: vale 5 minuti, anche con gli orologi non allineati", async () => {
    const vecchia = await firmaRichiesta(richiesta(), volta.chiavi.privata);
    const limite = await firmaRichiesta(richiesta(), volta.chiavi.privata);
    rete.avanza({ minuti: 5 });
    expect(await consegna(limite)).toEqual(ACCETTATA);
    rete.avanza({ secondi: 1 });
    expect(await consegna(vecchia)).toEqual([403, { errore: "scaduta" }]);

    volta.scarto = -4 * 60_000;
    expect(await esito()).toBe("raggiungibile");
    volta.scarto = -6 * 60_000;
    expect(await esito()).toBe("rifiutata");
    volta.scarto = 60_000;
    expect(await esito()).toBe("raggiungibile");
    volta.scarto = 2 * 60_000;
    expect(await esito()).toBe("rifiutata");
  });

  it("ripetuta: vale una volta sola, anche se le copie arrivano insieme", async () => {
    const r = await firmaRichiesta(richiesta(), volta.chiavi.privata);
    const risposte = await Promise.all([consegna(r), consegna(r), consegna(r)]);
    expect(risposte.map(([stato]) => stato).sort()).toEqual([200, 409, 409]);
    expect(await consegna(r)).toEqual([409, { errore: "ripetuta" }]);
  });

  it("ripetuta dalla rete: chi l'ha mandata riceve la sua risposta, la copia è rifiutata", async () => {
    rete.prossima(ripeti);
    rete.prossima(ripeti);
    expect(await esito()).toBe("raggiungibile");
    expect(rete.traffico.filter((p) => p.da === "Galvani").map((p) => p.stato)).toEqual([200, 409]);
  });

  it("ripetuta dopo la pulizia, o dopo che la Scuola è stata tolta e rimessa nell'elenco", async () => {
    // L'orologio del Volta è avanti: la sua richiesta resta valida per 6 minuti.
    const r = await firmaRichiesta(richiesta({ inviata: new Date(rete.adesso().getTime() + 60_000).toISOString() }), volta.chiavi.privata);
    expect(await consegna(r)).toEqual(ACCETTATA);
    for (const cambio of [null, {}]) {
      await rete.cambiaElenco(volta, cambio);
      await rete.leggiElenco(galvani);
    }
    expect(await consegna(r)).toEqual([409, { errore: "ripetuta" }]);
    rete.avanza({ minuti: 6 });
    await galvani.lavoro("federazione-richieste-scadute");
    expect(await consegna(r)).toEqual([409, { errore: "ripetuta" }]);
    expect(await ricevute(galvani)).toBe(1);
    rete.avanza({ ore: 2 });
    await galvani.lavoro("federazione-richieste-scadute");
    expect(await ricevute(galvani)).toBe(0);
    expect(await consegna(r)).toEqual([403, { errore: "scaduta" }]);
  });

  it("destinata a un'altra Scuola", async () => {
    const perCurie = await firmaRichiesta(richiesta({ destinatario: curie.id }), volta.chiavi.privata);
    expect(await consegna(perCurie, galvani)).toEqual([403, { errore: "altro_destinatario" }]);
    expect(await consegna(perCurie, curie)).toEqual(ACCETTATA);
  });

  it("di una Scuola che non è nell'elenco, non ci è più o è Sospesa", async () => {
    const estranea = await creaChiavi();
    expect(await manda({ mittente: crypto.randomUUID() }, estranea)).toEqual(NON_RICONOSCIUTA);
    for (const mittente of ["Volta", "' or true --", null, {}, undefined] as any[])
      expect(await manda({ mittente }), String(mittente)).toEqual(NON_RICONOSCIUTA);

    await rete.sospendi(volta);
    await rete.leggiElenco(galvani);
    expect(await manda()).toEqual(NON_RICONOSCIUTA);
    await rete.riammetti(volta);
    await rete.leggiElenco(galvani);
    expect(await manda()).toEqual(ACCETTATA);
    await rete.cambiaElenco(volta, null);
    await rete.leggiElenco(galvani);
    expect(await manda()).toEqual(NON_RICONOSCIUTA);
  });

  it("firmata da una Scuola che si presenta come un'altra: conta solo la firma", async () => {
    expect(await manda({ mittente: volta.id }, curie.chiavi)).toEqual(NON_RICONOSCIUTA);
    // E nessuno può rimandare a una Scuola ciò che ha firmato lei stessa.
    expect(await manda({ mittente: galvani.id }, galvani.chiavi)).toEqual(NON_RICONOSCIUTA);
  });

  it("firmata con una chiave sostituita nell'elenco", async () => {
    const nuove = await creaChiavi();
    await rete.cambiaElenco(volta, { chiave: nuove.pubblica });
    await rete.leggiElenco();
    expect(await manda()).toEqual(NON_RICONOSCIUTA);
    expect(await esito()).toBe("rifiutata");
    volta.server.chiavePrivata = nuove.privata;
    expect(await esito()).toBe("raggiungibile");
  });

  it("firmata per altro: la stessa chiave su un testo che non è una richiesta tra Scuole", async () => {
    const corpo = JSON.stringify(richiesta());
    expect(await consegna({ corpo, firma: await firma(corpo, volta.chiavi.privata) })).toEqual(NON_RICONOSCIUTA);
  });

  it("di un'altra versione del protocollo: lo dice, anche se la firma non si può controllare", async () => {
    expect(await manda({ protocollo: 2 })).toEqual([400, { errore: "versione" }]);
    rete.prossima(altera((corpo) => corpo.replace('"protocollo":1', '"protocollo":2')));
    rete.prossima(altera((corpo) => corpo.replace('"protocollo":1', '"protocollo":2')));
    expect(await esito()).toBe("versione");
  });

  it("che non è una richiesta, è troppo grande o chiede qualcosa che non esiste", async () => {
    const NON_VALIDA = [400, { errore: "non_valida" }];
    for (const corpo of ["", "non JSON", "null", "[]", "{}", '"x"', new Uint8Array([0xff, 0xfe]), " ".repeat(70_000)])
      expect(await consegna({ corpo, firma: "" })).toEqual(NON_VALIDA);
    expect(await manda({ contenuto: "x".repeat(70_000) })).toEqual(NON_VALIDA);
    for (const cambio of [{ inviata: "ieri" }, { inviata: 5 }, { id: "1" }, { id: undefined }, { operazione: null }] as any[])
      expect(await manda(cambio), JSON.stringify(cambio)).toEqual(NON_VALIDA);
    for (const operazione of ["altro", "constructor", "__proto__"])
      expect(await manda({ operazione })).toEqual([404, { errore: "operazione_sconosciuta" }]);
    expect((await galvani.riceve("scuole", { method: "GET" })).status).toBe(405);
  });
});

const ricevute = async (s: Scuola) => (await s.db.admin("select count(*)::int as n from richieste_ricevute"))[0].n;

describe("La risposta di un'altra Scuola", () => {
  beforeEach(async () => {
    await rete.cambiaElenco(curie, null);
    await rete.leggiElenco();
  });

  it("persa, a metà strada o mai arrivata: la Scuola risulta non raggiungibile", async () => {
    rete.prossima(perdi);
    expect(await esito()).toBe("non_raggiungibile");
    expect(await ricevute(galvani)).toBe(0);
    rete.prossima(perdiRisposta);
    expect(await esito()).toBe("non_raggiungibile");
    expect(await ricevute(galvani)).toBe(1);
  });

  it("che non arriva mai non tiene fermo nessuno oltre 10 secondi", async () => {
    const attesa = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const c = new AbortController();
      setTimeout(() => c.abort(), 10);
      return c.signal;
    });
    rete.prossima(muta);
    expect(await esito()).toBe("non_raggiungibile");
    expect(attesa).toHaveBeenCalledWith(10_000);
  });

  it("che rimanda altrove non si segue", async () => {
    rete.prossima(rispondi(() => new Response(null, { status: 307, headers: { location: `${galvani.indirizzo}/functions/v1/scuole` } })));
    expect(await esito()).toBe("non_raggiungibile");
    expect(rete.traffico).toHaveLength(1);
  });

  it("troppo grande si smette di leggere", async () => {
    let letti = 0;
    const infinita = () => new ReadableStream<Uint8Array>({
      pull(c) { letti++; c.enqueue(new Uint8Array(1024 * 1024).fill(32)); },
    });
    rete.prossima(rispondi(() => new Response(infinita())));
    expect(await esito()).toBe("non_raggiungibile");
    expect(letti).toBeLessThan(10);
  });

  it("che non è nostra non passa per buona, e il suo testo non arriva a nessuno", async () => {
    const strane: [() => Response, string][] = [
      [() => new Response("<h1>Progetto in pausa</h1>"), "non_raggiungibile"],
      [() => Response.json({}), "non_raggiungibile"],
      [() => Response.json({ risposta: true }, { status: 500 }), "non_raggiungibile"],
      [() => Response.json({ errore: "testo scelto da altri" }, { status: 403 }), "non_raggiungibile"],
      [() => Response.json({ errore: "scaduta" }, { status: 403 }), "rifiutata"],
    ];
    for (const [r, atteso] of strane) {
      rete.prossima(rispondi(r));
      expect(await esito()).toBe(atteso);
    }
  });
});

describe("Con chi non si parla", () => {
  it("una Scuola Sospesa non viene chiamata, e se lo siamo noi non chiamiamo nessuno", async () => {
    await rete.sospendi(galvani);
    await rete.leggiElenco(volta);
    expect(await esito(galvani)).toBeUndefined();
    expect(await esito(curie)).toBe("raggiungibile");
    await rete.sospendi(volta);
    await rete.leggiElenco(volta);
    expect(await volta.chiede(anna, "scuole_raggiungibili")).toEqual([]);
    // Nemmeno se a chiamare è una Scuola Ammessa che non ha ancora letto l'elenco.
    expect(await consegna(await firmaRichiesta(richiesta({ mittente: curie.id, destinatario: volta.id }), curie.chiavi.privata), volta))
      .toEqual(NON_RICONOSCIUTA);
  });

  it("una Scuola senza identificativo o senza chiave non scambia niente", async () => {
    volta.server.idScuola = "";
    await rete.leggiElenco(volta);
    expect(await volta.chiede(anna, "scuole_raggiungibili")).toEqual([]);
    volta.server.idScuola = volta.id;
    await rete.leggiElenco(volta);
    volta.server.chiavePrivata = "";
    await expect(esito()).rejects.toThrow("errore");
    expect(console.error).toHaveBeenLastCalledWith("Richiesta di un Utente: La chiave privata della Scuola manca o non è valida");
    expect(rete.traffico).toEqual([]);
  });
});

describe("I due ingressi sono separati", () => {
  it("quello per i server non accetta la sessione di un Utente", async () => {
    const authorization = `Bearer ${galvani.sessione(await galvani.referente("Gino"))}`;
    const corpo = JSON.stringify(richiesta());
    const r = await galvani.riceve("scuole", { headers: { authorization }, body: corpo });
    expect([r.status, await r.json()]).toEqual(NON_RICONOSCIUTA);
  });

  it("quello per gli Utenti non accetta una firma", async () => {
    const { corpo, firma } = await firmaRichiesta(richiesta({ operazione: "scuole_raggiungibili" }), volta.chiavi.privata);
    for (const authorization of ["", `Bearer ${firma}`]) {
      const r = await galvani.riceve("utente", { headers: { "x-firma": firma, authorization }, body: corpo });
      expect([r.status, await r.json()]).toEqual([401, { errore: "accesso" }]);
    }
  });

  it("quello per gli Utenti vuole una sessione di questa Scuola, e solo un Referente vede se le altre rispondono", async () => {
    bruno = await volta.utente("Bruno");
    const domanda = (authorization: string, body = '{"operazione":"scuole_raggiungibili"}') =>
      volta.riceve("utente", { headers: { authorization }, body }).then((r) => r.status);
    const gino = await galvani.referente("Gino");
    expect(await domanda("")).toBe(401);
    expect(await domanda("Bearer inventata")).toBe(401);
    expect(await domanda(`Bearer ${galvani.sessione(gino)}`)).toBe(401);
    expect(await domanda(`Bearer ${volta.sessione(anna)}`)).toBe(200);
    expect(await domanda(`Bearer ${volta.sessione(anna)}`, "null")).toBe(400);
    await expect(volta.chiede(anna, "constructor")).rejects.toThrow("operazione_sconosciuta");
    await expect(volta.chiede(bruno, "scuole_raggiungibili")).rejects.toThrow("non_permesso");
    // La sessione resta valida per un po', ma l'account non c'è più.
    await volta.db.admin("delete from auth.users where id = $1", [anna]);
    await expect(volta.chiede(anna, "scuole_raggiungibili")).rejects.toThrow("non_permesso");
  });

  it("nessun client può usare le funzioni del server, nemmeno un Referente", async () => {
    for (const f of ["scuola_collegata(gen_random_uuid(), now())", "registra_richiesta(gen_random_uuid(), gen_random_uuid(), now())",
      "scuole_da_controllare(auth.uid(), now())", "cancella_richieste_scadute(now())"])
      await expect(volta.db.as(anna, (q) => q(`select ${f}`)), f).rejects.toThrow(/permission denied/);
  });
});

it("nei log finiscono solo messaggi nostri", async () => {
  vi.spyOn(galvani.server.db, "rpc").mockRejectedValue(new Error("riga con dati personali"));
  expect(await manda()).toEqual([500, { errore: "errore" }]);
  expect(console.error).toHaveBeenLastCalledWith("Richiesta di un'altra Scuola: Errore imprevisto");
});
