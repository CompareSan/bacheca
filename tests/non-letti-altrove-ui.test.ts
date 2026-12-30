// Il numero dei Messaggi non letti dalle altre Scuole nell'app: quando chiede e cosa conta.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pulsantiConversazioneHTML } from "../src/conversazione-altrove";
import {
  type NonLettiAltrove, type RispostaNonLetti, avviaNonLettiAltrove, quantiNonLettiAltrove,
} from "../src/non-letti-altrove";

const conv = (scuola: string, non_letti: number, ...dove: [string, boolean][]): NonLettiAltrove =>
  ({ scuola, non_letti, dove: dove.map(([annuncio, gruppo]) => ({ annuncio, gruppo })) });
const risposta = (conversazioni: NonLettiAltrove[], spente: string[] = []): RispostaNonLetti => ({ conversazioni, spente });

describe("Quando l'app chiede", () => {
  let visibile: boolean, chiedi: ReturnType<typeof vi.fn>, ultimo: NonLettiAltrove[];
  beforeEach(() => {
    vi.useFakeTimers();
    visibile = true;
    ultimo = [];
    chiedi = vi.fn(async () => risposta([]));
  });
  afterEach(() => { vi.useRealTimers(); });
  const avvia = () => avviaNonLettiAltrove({ chiedi: chiedi as any, visibile: () => visibile, aggiorna: (e) => { ultimo = e; } });

  it("all'apertura della bacheca e poi ogni minuto", async () => {
    avvia();
    await vi.advanceTimersByTimeAsync(0);
    expect(chiedi).toHaveBeenCalledTimes(1);
    expect(chiedi).toHaveBeenCalledWith("non_letti_altrove", {});
    await vi.advanceTimersByTimeAsync(59_999);
    expect(chiedi).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(chiedi).toHaveBeenCalledTimes(2);
  });

  it("con la bacheca in secondo piano non parte niente; al ritorno chiede subito se è passato il minuto", async () => {
    visibile = false;
    const n = avvia();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(chiedi).not.toHaveBeenCalled();
    visibile = true;
    n.riprendi();
    await vi.advanceTimersByTimeAsync(0);
    expect(chiedi).toHaveBeenCalledTimes(1);
    // Tornando di nuovo prima del minuto, non si richiede.
    n.riprendi();
    await vi.advanceTimersByTimeAsync(0);
    expect(chiedi).toHaveBeenCalledTimes(1);
  });

  it("fermato, non chiede più", async () => {
    const n = avvia();
    await vi.advanceTimersByTimeAsync(0);
    n.ferma();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(chiedi).toHaveBeenCalledTimes(1);
  });

  it("una Scuola che non risponde tiene il numero di prima; le altre si aggiornano", async () => {
    chiedi.mockResolvedValueOnce(risposta([conv("s2", 3, ["a1", false]), conv("s3", 1, ["b1", false])]));
    chiedi.mockResolvedValueOnce(risposta([conv("s2", 5, ["a1", false])], ["s3"]));
    avvia();
    await vi.advanceTimersByTimeAsync(0);
    expect(quantiNonLettiAltrove(ultimo)).toBe(4);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(quantiNonLettiAltrove(ultimo)).toBe(6);
  });

  it("se non risponde il server della propria Scuola, resta il numero di prima", async () => {
    chiedi.mockResolvedValueOnce(risposta([conv("s2", 3, ["a1", false])]));
    chiedi.mockResolvedValueOnce(null);
    avvia();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(chiedi).toHaveBeenCalledTimes(2);
    expect(quantiNonLettiAltrove(ultimo)).toBe(3);
  });

  it("aprire una Conversazione la azzera subito, anche se una risposta partita prima arriva dopo", async () => {
    let rispondi!: (r: RispostaNonLetti) => void;
    chiedi.mockResolvedValueOnce(risposta([conv("s2", 3, ["p1", false], ["r1", true]), conv("s2", 2, ["r1", false])]));
    chiedi.mockImplementationOnce(() => new Promise((ok) => { rispondi = ok; }));
    const n = avvia();
    await vi.advanceTimersByTimeAsync(60_000);
    // Dalla Richiesta si apre il gruppo: è la stessa Conversazione della Proposta.
    n.azzera({ scuola: "s2", annuncio: "r1", gruppo: true });
    expect(quantiNonLettiAltrove(ultimo)).toBe(2);
    rispondi(risposta([conv("s2", 4, ["p1", false], ["r1", true]), conv("s2", 2, ["r1", false])]));
    await vi.advanceTimersByTimeAsync(0);
    expect(quantiNonLettiAltrove(ultimo)).toBe(2);
    expect(quantiNonLettiAltrove(ultimo, { scuola: "s2", annuncio: "p1", gruppo: false })).toBe(0);
  });
});

describe("Quanti", () => {
  const elenco = [conv("s2", 3, ["p1", false], ["r1", true]), conv("s2", 2, ["r1", false]), conv("s3", 1, ["p1", false])];
  it("in tutto, o per la Conversazione che si apre da un pulsante", () => {
    expect(quantiNonLettiAltrove(elenco)).toBe(6);
    expect(quantiNonLettiAltrove(elenco, { scuola: "s2", annuncio: "r1", gruppo: true })).toBe(3);
    expect(quantiNonLettiAltrove(elenco, { scuola: "s2", annuncio: "r1", gruppo: false })).toBe(2);
    expect(quantiNonLettiAltrove(elenco, { scuola: "s3", annuncio: "p1", gruppo: false })).toBe(1);
    expect(quantiNonLettiAltrove(elenco, { scuola: "s3", annuncio: "r1", gruppo: false })).toBe(0);
  });
  it("la Conversazione aperta non conta: chi la legge vede già i Messaggi", () => {
    expect(quantiNonLettiAltrove(elenco, undefined, { scuola: "s2", annuncio: "p1", gruppo: false })).toBe(3);
  });
});

describe("Dove si vede", () => {
  it("ogni pulsante di una Conversazione di un'altra Scuola ha il suo badge, nascosto finché non serve", () => {
    const html = pulsantiConversazioneHTML("s2", "r1", { tipo: "esperto", proposta_id: "p1" });
    expect(html.match(/<button[^>]*data-conversazione[^>]*>[^<]*<span class="badge" hidden><\/span><\/button>/g)).toHaveLength(2);
  });
});
