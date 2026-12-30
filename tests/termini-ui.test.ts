import { describe, expect, it } from "vitest";
import { VERSIONE_TERMINI, deveAccettareTermini } from "../src/termini";

describe("Deve accettare le condizioni d'uso?", () => {
  it("la versione corrente è la 0.1, come le bozze dei documenti", () => {
    expect(VERSIONE_TERMINI).toBe("0.1");
  });

  it("sì, se il profilo non ha accettato nessuna versione", () => {
    expect(deveAccettareTermini({ termini_versione: null })).toBe(true);
  });

  it("sì, se il profilo ha accettato una versione precedente", () => {
    expect(deveAccettareTermini({ termini_versione: "0.0" })).toBe(true);
  });

  it("no, se il profilo ha accettato la versione corrente", () => {
    expect(deveAccettareTermini({ termini_versione: "0.1" })).toBe(false);
  });
});
