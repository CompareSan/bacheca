import { describe, expect, it } from "vitest";
import { conversazioniPrivate, motivoSolaLettura, orarioMessaggio, unisciMessaggi } from "../src/conversazione";

describe("Orario di un Messaggio", () => {
  const adesso = new Date(2026, 11, 3, 18, 30); // 3 dicembre 2026, 18:30 locali

  it("di oggi mostra solo l'ora", () => {
    expect(orarioMessaggio(new Date(2026, 11, 3, 9, 5).toISOString(), adesso)).toBe("09:05");
  });

  it("di ieri mostra «ieri» e l'ora", () => {
    expect(orarioMessaggio(new Date(2026, 11, 2, 23, 59).toISOString(), adesso)).toBe("ieri 23:59");
  });

  it("più vecchio mostra giorno, mese e ora", () => {
    expect(orarioMessaggio(new Date(2026, 10, 28, 14, 0).toISOString(), adesso)).toBe("28 nov, 14:00");
  });

  it("di un altro anno mostra anche l'anno", () => {
    expect(orarioMessaggio(new Date(2025, 11, 28, 14, 0).toISOString(), adesso)).toBe("28 dic 2025, 14:00");
  });
});

describe("Conversazione di sola lettura", () => {
  it("si scrive se il database lo permette", () => {
    expect(motivoSolaLettura({ tipo: "proposta", stato: "aperto", nascosto: false }, true)).toBeNull();
  });

  it("spiega perché non si può scrivere", () => {
    expect(motivoSolaLettura({ tipo: "proposta", stato: "concluso", nascosto: false }, false)).toMatch(/Conclusa/);
    expect(motivoSolaLettura({ tipo: "proposta", stato: "ritirato", nascosto: false }, false)).toMatch(/Ritirata/);
    expect(motivoSolaLettura({ tipo: "proposta", stato: "aperto", nascosto: true }, false)).toMatch(/Nascosta/);
    expect(motivoSolaLettura({ tipo: "proposta", stato: "aperto", nascosto: false }, false)).toMatch(/partecipa/);
    expect(motivoSolaLettura({ tipo: "proposta", stato: "aperto", nascosto: false }, false, true)).toMatch(/non ha Referenti/);
    expect(motivoSolaLettura({ tipo: "proposta", stato: "concluso", nascosto: false }, false, true)).toMatch(/Conclusa/);
  });

  it("su una Richiesta parla della Richiesta", () => {
    expect(motivoSolaLettura({ tipo: "esperto", stato: "soddisfatta", nascosto: false }, false)).toMatch(/Richiesta è Soddisfatta/);
    expect(motivoSolaLettura({ tipo: "materiale", stato: "ritirato", nascosto: false }, false)).toMatch(/Richiesta è stata Ritirata/);
    expect(motivoSolaLettura({ tipo: "esperto", stato: "aperto", nascosto: true }, false)).toMatch(/Richiesta è Nascosta/);
    expect(motivoSolaLettura({ tipo: "materiale", stato: "aperto", nascosto: false }, false)).toMatch(/si è offerto/);
  });
});

describe("Elenco dei Messaggi", () => {
  const m = (id: number, nascosto = false) => ({ id, created_at: "", autore_id: null, persona_id: null, testo: `m${id}`, nascosto });

  it("aggiunge i nuovi in ordine, senza doppioni", () => {
    expect(unisciMessaggi([m(1), m(3)], [m(3), m(2), m(4)]).map((x) => x.id)).toEqual([1, 2, 3, 4]);
  });

  it("un Messaggio nascosto o mostrato da un Referente prende il posto del precedente", () => {
    expect(unisciMessaggi([m(1), m(2)], [m(2, true)]).map((x) => x.nascosto)).toEqual([false, true]);
  });
});

describe("Conversazioni private di una Richiesta", () => {
  const richiesta = {
    autore_id: "anna",
    adesioni: [
      { id: 1, utente_id: "bruno" },
      { id: 2, utente_id: "carla" },
      { id: 3, utente_id: null },
    ],
  };

  it("l'Autore della Richiesta le apre tutte, dall'elenco delle Adesioni", () => {
    expect(conversazioniPrivate(richiesta, undefined, "anna").map((a) => a.id)).toEqual([1, 2, 3]);
  });

  it("su una Richiesta collegata le apre tutte anche l'Autore della Proposta", () => {
    expect(conversazioniPrivate(richiesta, { autore_id: "dario" }, "dario").map((a) => a.id)).toEqual([1, 2, 3]);
  });

  it("chi si è offerto apre solo la propria", () => {
    expect(conversazioniPrivate(richiesta, { autore_id: "dario" }, "carla").map((a) => a.id)).toEqual([2]);
  });

  it("un Referente le apre tutte, anche senza un'Adesione", () => {
    expect(conversazioniPrivate(richiesta, { autore_id: "dario" }, "elisa", true).map((a) => a.id)).toEqual([1, 2, 3]);
  });

  it("gli altri nessuna", () => {
    expect(conversazioniPrivate(richiesta, { autore_id: "dario" }, "elisa")).toEqual([]);
  });
});
