import { describe, expect, it } from "vitest";
import { dataNascita } from "../src/data-nascita";

const oggi = new Date(2026, 10, 20); // 20 novembre 2026

describe("Data di nascita da gg / mm / aaaa", () => {
  it("diventa una data ISO per il database", () => {
    expect(dataNascita("15", "03", "1990", oggi)).toBe("1990-03-15");
  });

  it("accetta giorno e mese con una cifra sola, e spazi intorno", () => {
    expect(dataNascita(" 5", "3 ", "1990", oggi)).toBe("1990-03-05");
  });

  it("rifiuta un giorno che non esiste in quel mese", () => {
    expect(dataNascita("31", "04", "1990", oggi)).toBeNull();
    expect(dataNascita("29", "02", "2023", oggi)).toBeNull();
  });

  it("accetta il 29 febbraio di un anno bisestile", () => {
    expect(dataNascita("29", "02", "2008", oggi)).toBe("2008-02-29");
  });

  it("rifiuta mese o giorno fuori intervallo", () => {
    expect(dataNascita("0", "05", "1990", oggi)).toBeNull();
    expect(dataNascita("10", "13", "1990", oggi)).toBeNull();
  });

  it("rifiuta campi vuoti, lettere e anni non a quattro cifre", () => {
    expect(dataNascita("", "05", "1990", oggi)).toBeNull();
    expect(dataNascita("1a", "05", "1990", oggi)).toBeNull();
    expect(dataNascita("10", "05", "90", oggi)).toBeNull();
  });

  it("rifiuta date nel futuro e anni prima del 1900", () => {
    expect(dataNascita("21", "11", "2026", oggi)).toBeNull();
    expect(dataNascita("01", "01", "1899", oggi)).toBeNull();
  });

  it("accetta oggi: l'età minima la controlla il database", () => {
    expect(dataNascita("20", "11", "2026", oggi)).toBe("2026-11-20");
  });
});
