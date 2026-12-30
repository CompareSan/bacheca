import { describe, expect, it } from "vitest";
import { puoConcludere } from "../src/foto";

describe("Concludere una Proposta con le foto", () => {
  it("senza foto si conclude, senza casella da spuntare", () => {
    expect(puoConcludere(0, false)).toBe(true);
  });

  it("con foto serve la conferma che le persone riconoscibili sono maggiorenni e d'accordo", () => {
    expect(puoConcludere(1, false)).toBe(false);
    expect(puoConcludere(3, false)).toBe(false);
  });

  it("con foto e conferma si conclude", () => {
    expect(puoConcludere(2, true)).toBe(true);
  });
});
