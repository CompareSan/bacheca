// Il pulsante che chiede conferma non si sposta tra il primo e il secondo tocco.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { confermato, vuoto } from "../src/bacheca";

/** Quanto serve di un pulsante: niente DOM nei test. */
function pulsante(testo: string, larghezza: number) {
  const attributi = new Map<string, string>();
  return {
    textContent: testo, offsetWidth: larghezza, isConnected: true,
    dataset: {} as Record<string, string>, style: { width: "", whiteSpace: "" },
    setAttribute: (k: string, v: string) => attributi.set(k, v),
    removeAttribute: (k: string) => attributi.delete(k),
    attributi,
  };
}

describe("Conferma con due tocchi", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("il primo tocco chiede conferma senza cambiare la larghezza; il secondo esegue", () => {
    const b = pulsante("Rimuovi", 61);
    const avvisi: string[] = [];
    expect(confermato(b as never, (t) => avvisi.push(t))).toBe(false);
    expect(b.style).toEqual({ width: "61px", whiteSpace: "nowrap" });
    expect(b.textContent).toBe("Sicuro?");
    expect(avvisi).toEqual(['Tocca ancora "Rimuovi" per confermare']);
    expect(b.attributi.get("aria-label")).toMatch(/Tocca ancora "Rimuovi"/);
    expect(confermato(b as never, () => {})).toBe(true);
  });

  it("dopo 3 secondi torna com'era", () => {
    const b = pulsante("Lascia l'incarico", 120);
    confermato(b as never, () => {});
    vi.advanceTimersByTime(3000);
    expect(b.textContent).toBe("Lascia l'incarico");
    expect(b.style).toEqual({ width: "", whiteSpace: "" });
    expect(b.attributi.size).toBe(0);
    expect(confermato(b as never, () => {})).toBe(false);
  });
});

it("in sola lettura una lista vuota non invita a pubblicare", () => {
  const k = { empty: "Nessuna proposta ancora.", invito: " Lancia tu la prima idea!" };
  expect(vuoto(k, false)).toBe("Nessuna proposta ancora. Lancia tu la prima idea!");
  expect(vuoto(k, true)).toBe("Nessuna proposta ancora.");
});
