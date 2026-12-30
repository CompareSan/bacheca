// Realtime non ripete i cambiamenti persi: dopo una pausa la Bacheca rilegge tutto e si riabbona.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dopoUnaPausa } from "../src/dopo-una-pausa";

/** Quanto serve di document e window: niente DOM nei test. */
function pagina() {
  const ascoltatori = new Map<string, () => void>();
  const p = {
    visibilityState: "visible" as DocumentVisibilityState,
    addEventListener: (ev: string, f: () => void) => ascoltatori.set(ev, f),
    emetti: (ev: string) => ascoltatori.get(ev)?.(),
    mostra(stato: DocumentVisibilityState) { p.visibilityState = stato; p.emetti("visibilitychange"); },
  };
  return p;
}

describe("Dopo una pausa la Bacheca si rimette in pari", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("torna visibile dopo almeno 30 secondi nascosta: riprende una volta", () => {
    const p = pagina();
    const riprendi = vi.fn();
    dopoUnaPausa(riprendi, p as never, p as never);
    p.mostra("hidden");
    vi.advanceTimersByTime(31_000);
    p.mostra("visible");
    expect(riprendi).toHaveBeenCalledTimes(1);
  });

  it("un cambio di scheda veloce non rilegge niente", () => {
    const p = pagina();
    const riprendi = vi.fn();
    dopoUnaPausa(riprendi, p as never, p as never);
    p.mostra("hidden");
    vi.advanceTimersByTime(5_000);
    p.mostra("visible");
    expect(riprendi).not.toHaveBeenCalled();
  });

  it("la rete torna: riprende", () => {
    const p = pagina();
    const riprendi = vi.fn();
    dopoUnaPausa(riprendi, p as never, p as never);
    p.emetti("online");
    expect(riprendi).toHaveBeenCalledTimes(1);
  });

  it("il computer si risveglia con la pagina in vista: l'orologio salta, riprende", () => {
    const p = pagina();
    const riprendi = vi.fn();
    dopoUnaPausa(riprendi, p as never, p as never);
    vi.advanceTimersByTime(60_000); // pagina aperta e sveglia: nessuna pausa
    expect(riprendi).not.toHaveBeenCalled();
    vi.setSystemTime(Date.now() + 8 * 3600_000); // notte in stop: i timer fermi, l'orologio avanti
    vi.advanceTimersByTime(15_000);
    expect(riprendi).toHaveBeenCalledTimes(1);
  });

  it("nascosta, non riprende da sola: aspetta di tornare visibile", () => {
    const p = pagina();
    const riprendi = vi.fn();
    dopoUnaPausa(riprendi, p as never, p as never);
    p.mostra("hidden");
    vi.setSystemTime(Date.now() + 3600_000);
    vi.advanceTimersByTime(15_000);
    expect(riprendi).not.toHaveBeenCalled();
    p.mostra("visible");
    expect(riprendi).toHaveBeenCalledTimes(1);
  });
});
