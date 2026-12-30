import { describe, expect, it } from "vitest";
import type { AdesioneAltrove, Copia } from "../src/altre-scuole";
import { avvisoTolte, mieAdesioniHTML } from "../src/mie-adesioni";

const scuole = [
  { id: "s1", nome: "Volta", stato: "ammessa" as const, questa: true }, { id: "s2", nome: "Galvani", stato: "ammessa" as const, questa: false },
];
const adesione = (altro: Partial<AdesioneAltrove> = {}): AdesioneAltrove =>
  ({ id: 1, utente_id: "me", scuola_id: "s2", annuncio_id: "a1", tipo: "proposta", stato: "confermata", aderito_il: "2020-03-05T10:00:00", tolta_da_referente: false, vista: false, proposta_id: null, ...altro });
const orto = { scuola_id: "s2", id: "a1", titolo: "Orto" } as Copia;
const testo = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const niente = { spente: [], titoli: {} };

describe("Le mie Adesioni", () => {
  it("dice quale Annuncio, di quale Scuola e quando, dalla più recente", () => {
    const t = testo(mieAdesioniHTML([adesione(), adesione({ id: 2, annuncio_id: "a2", aderito_il: "2021-01-01T10:00:00" })],
      [orto], scuole, { spente: [], titoli: { 2: "Robotica" } }));
    expect(t).toMatch(/Robotica.*Orto Galvani · hai aderito: 5 mar[a-z]* 2020, 10:00 💬 Conversazione.*Togli l'Adesione/);
    expect(t).not.toContain("raggiungibile");
  });

  it("senza Copia e senza risposta lo dice, e l'Adesione si può togliere", () => {
    const html = mieAdesioniHTML([adesione()], [{ ...orto, scuola_id: "s3" }], scuole, { spente: ["s2"], titoli: {} });
    expect(testo(html)).toMatch(/Un Annuncio che non si vede più Galvani.*Scuola non raggiungibile/);
    expect(html).toContain('data-mie="1"');
  });

  it("senza Copia apre anche la Conversazione di gruppo della Proposta collegata", () => {
    const html = mieAdesioniHTML([adesione({ tipo: "esperto", proposta_id: "p1", stato: "chiusa" })], [], scuole, niente);
    expect(html).toContain('data-conversazione="false"');
    expect(html).toContain('data-conversazione="true"');
    expect(testo(html)).toContain("Conversazione privata");
  });

  it("dice quali sono state tolte o chiuse", () => {
    const con = (stato: AdesioneAltrove["stato"]) => testo(mieAdesioniHTML([adesione({ stato })], [orto], scuole, niente));
    expect(con("tolta")).toMatch(/l'altra Scuola l'ha tolta o chiusa.*Ho capito/);
    expect(con("chiusa")).toMatch(/non è più Aperto o Condiviso.*Togli l'Adesione/);
    expect(con("incerta")).toContain("Nessuna Adesione");
  });

  it("mentre chiede, o se non riesce, mostra ciò che sa", () => {
    expect(testo(mieAdesioniHTML([adesione()], [orto], scuole, "attesa"))).toMatch(/Controllo.*Orto/);
    expect(testo(mieAdesioniHTML([adesione()], [orto], scuole, null))).toMatch(/Non riesco a controllare.*Orto/);
  });

  it("i testi dell'altra Scuola sono resi innocui", () => {
    const male = "<img src=x>";
    const html = mieAdesioniHTML([adesione()], [], [{ ...scuole[1], nome: male }], { spente: [], titoli: { 1: male } });
    expect(html).not.toContain("<img");
  });

  it("l'avviso sulla bacheca conta solo quelle tolte", () => {
    expect(avvisoTolte([adesione(), adesione({ stato: "chiusa" })])).toBe("");
    expect(avvisoTolte([adesione({ stato: "tolta" })])).toBe("1 Adesione tolta");
    expect(avvisoTolte([adesione({ stato: "tolta" }), adesione({ stato: "tolta" })])).toBe("2 Adesioni tolte");
  });
});
