// La Conversazione di un'altra Scuola nell'app: quando chiede, cosa manda e cosa mostra.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type MessaggioAltrove, type StatoConversazione, apriConversazioneAltrove, esitoInvio, messaggiAltroveHTML, pulsantiConversazioneHTML, unisciLettura,
} from "../src/conversazione-altrove";

const scuole = [
  { id: "s1", nome: "Volta", stato: "ammessa" as const, questa: true },
  { id: "s2", nome: "Galvani", stato: "ammessa" as const, questa: false },
];
const dove = { scuola: "s2", annuncio: "a1", gruppo: false };
const msg = (id: number, altro: Partial<MessaggioAltrove> = {}): MessaggioAltrove => ({
  id, nome: "Bruno D.", scuola: "s2", personale: false, tu: false, testo: `M${id}`, nascosto: false,
  created_at: "2020-03-05T10:00:00", ...altro,
});
const letti = (...messaggi: MessaggioAltrove[]) => ({ esito: "ok", scrivere: true, messaggi, nascosti: [], altri: false });
const testo = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("Quando l'app chiede i Messaggi", () => {
  let visibile: boolean, chiedi: ReturnType<typeof vi.fn>, ultimo: StatoConversazione;
  beforeEach(() => {
    vi.useFakeTimers();
    visibile = true;
    chiedi = vi.fn(async () => letti());
  });
  afterEach(() => { vi.useRealTimers(); });
  const apri = () => apriConversazioneAltrove(dove, { chiedi: chiedi as any, visibile: () => visibile, aggiorna: (s) => { ultimo = s; } });
  const letture = () => chiedi.mock.calls.filter(([op]) => op === "conversazione_altrove").map(([, d]) => d.dopo);

  it("subito all'apertura e poi ogni 5 secondi, solo dopo l'ultimo arrivato", async () => {
    chiedi.mockResolvedValueOnce(letti(msg(3), msg(7)));
    apri();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(letture()).toEqual([0]);
    await vi.advanceTimersByTimeAsync(1);
    expect(letture()).toEqual([0, 7]);
    expect(ultimo.messaggi.map((m) => m.id)).toEqual([3, 7]);
  });

  it("con la pagina in secondo piano o la Conversazione chiusa non parte niente", async () => {
    const c = apri();
    await vi.advanceTimersByTimeAsync(0);
    visibile = false;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(letture()).toEqual([0]);
    visibile = true;
    c.riprendi();
    await vi.advanceTimersByTimeAsync(0);
    expect(letture()).toEqual([0, 0]);
    c.chiudi();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(letture()).toEqual([0, 0]);
  });

  it("se ce ne sono altri, li chiede subito", async () => {
    chiedi.mockResolvedValueOnce({ ...letti(msg(1)), altri: true });
    apri();
    await vi.advanceTimersByTimeAsync(0);
    expect(letture()).toEqual([0, 1]);
  });

  it("un Messaggio che non parte si riprova con lo stesso invio; uno nuovo ne ha un altro", async () => {
    const c = apri();
    chiedi.mockResolvedValueOnce({ esito: "non_raggiungibile" }).mockResolvedValueOnce(null);
    expect(await c.invia("Ciao")).toBe("non_raggiungibile");
    expect(await c.invia("Ciao")).toBe(null);
    chiedi.mockResolvedValueOnce({ esito: "ok", id: 9 });
    expect(await c.invia("Ciao")).toBe("ok");
    chiedi.mockResolvedValueOnce({ esito: "ok", id: 10 });
    await c.invia("Ciao");
    const invii = chiedi.mock.calls.filter(([op]) => op === "scrivi_altrove").map(([, d]) => d);
    expect(invii.map((d) => d.testo)).toEqual(["Ciao", "Ciao", "Ciao", "Ciao"]);
    expect(new Set(invii.slice(0, 3).map((d) => d.invio)).size).toBe(1);
    expect(invii[3].invio).not.toBe(invii[0].invio);
    expect(invii[0]).toMatchObject(dove);
  });

  it("partito il Messaggio, lo rilegge subito", async () => {
    const c = apri();
    await vi.advanceTimersByTimeAsync(0);
    chiedi.mockResolvedValueOnce({ esito: "ok", id: 4 }).mockResolvedValueOnce(letti(msg(4, { tu: true })));
    await c.invia("Ciao");
    expect(ultimo.messaggi.map((m) => m.id)).toEqual([4]);
  });

  it("chi non partecipa più non vede più niente; se la rete non va resta ciò che c'era", async () => {
    chiedi.mockResolvedValueOnce(letti(msg(1))).mockResolvedValueOnce(null);
    apri();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ultimo).toMatchObject({ esito: "non_raggiungibile", scrivere: false });
    expect(ultimo.messaggi).toHaveLength(1);
    chiedi.mockResolvedValueOnce({ esito: "non_disponibile" });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ultimo).toMatchObject({ esito: "non_disponibile", messaggi: [] });
  });
});

describe("Cosa si vede", () => {
  it("i Messaggi Nascosti spariscono, tranne i propri, che restano con l'etichetta", () => {
    const elenco = [msg(1), msg(2, { tu: true }), msg(3)];
    expect(unisciLettura(elenco, [msg(4)], [1, 2]).map(({ id, nascosto }) => [id, nascosto]))
      .toEqual([[2, true], [3, false], [4, false]]);
  });

  it("nome abbreviato, Scuola e personale per chi è di un'altra Scuola; Tu e Utente rimosso", () => {
    const html = messaggiAltroveHTML({ esito: "ok", scrivere: true, messaggi: [
      msg(1, { personale: true }), msg(2, { nome: "Gino B.", scuola: "s1" }), msg(3, { tu: true, scuola: "s1" }),
      msg(4, { nome: null, scuola: null }), msg(5, { nome: null }),
    ] }, scuole);
    expect(testo(html)).toMatch(/Bruno D\. personale · Galvani .*M1 Gino B\. \d.*M2 Tu .*M3 Utente rimosso .*M4 Utente di Galvani .*M5/);
  });

  it("i testi dell'altra Scuola sono resi innocui", () => {
    const html = messaggiAltroveHTML({ esito: "ok", scrivere: true, messaggi: [msg(1, { testo: "<img src=x>", nome: "<b>." })] }, scuole);
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>.");
  });

  it("se un Messaggio non parte lo dice, e dice che è ancora nel campo", () => {
    expect(esitoInvio("ok")).toBe("");
    expect(esitoInvio(null)).toMatch(/ancora nel campo/);
    expect(esitoInvio("sola_lettura")).toMatch(/sola lettura/);
  });
});

describe("Dove si apre", () => {
  const copia = (tipo: string, proposta_id: string | null = null) => ({ tipo, proposta_id });
  const pulsanti = (html: string) => [...html.matchAll(/data-conversazione="(\w+)"/g)].map((m) => m[1]);
  it("la Conversazione dell'Adesione, e il gruppo per chi si offre come esperto per una Proposta", () => {
    expect(pulsanti(pulsantiConversazioneHTML("s2", "a1", copia("proposta")))).toEqual(["false"]);
    expect(pulsanti(pulsantiConversazioneHTML("s2", "a1", copia("materiale", "p1")))).toEqual(["false"]);
    expect(pulsanti(pulsantiConversazioneHTML("s2", "a1", copia("esperto", "p1")))).toEqual(["false", "true"]);
    expect(pulsanti(pulsantiConversazioneHTML("s2", "a1"))).toEqual(["false"]);
  });
});
