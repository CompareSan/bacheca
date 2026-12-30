import { describe, expect, it } from "vitest";
import { nuovoAnnuncio } from "../src/nuovo-annuncio";

const base = { autore_id: "u1", titolo: "Club di scacchi", testo: "" };

describe("Dati di un nuovo Annuncio", () => {
  it("una Proposta porta Luogo e Quando inseriti", () => {
    expect(
      nuovoAnnuncio({ ...base, tipo: "proposta", proposta_id: null, luogo: "Biblioteca", quando: "ogni martedì 17–19" }),
    ).toEqual({ ...base, tipo: "proposta", proposta_id: null, luogo: "Biblioteca", quando: "ogni martedì 17–19" });
  });

  it("Luogo e Quando vuoti o di soli spazi diventano da definire", () => {
    expect(nuovoAnnuncio({ ...base, tipo: "proposta", proposta_id: null, luogo: "   ", quando: "" })).toMatchObject({
      luogo: null,
      quando: null,
    });
  });

  it("una Richiesta non invia mai Luogo né Quando", () => {
    for (const tipo of ["esperto", "materiale"] as const) {
      const r = nuovoAnnuncio({ ...base, tipo, proposta_id: "p1", luogo: "Biblioteca", quando: "sabato" });
      expect(r).toEqual({ ...base, tipo, proposta_id: "p1" });
      expect("luogo" in r || "quando" in r).toBe(false);
    }
  });

  it("una Proposta non è mai collegata a un'altra Proposta", () => {
    expect(nuovoAnnuncio({ ...base, tipo: "proposta", proposta_id: "p1", luogo: "", quando: "" }).proposta_id).toBeNull();
  });
});
