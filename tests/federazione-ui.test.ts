import { expect, it } from "vitest";
import { type EsitoScuola, scuoleFederazioneHTML } from "../src/federazione";

const volta = { id: "1", nome: "Liceo <b>Volta", stato: "ammessa" as const, questa: true };
const galvani = { id: "2", nome: "Liceo Galvani", stato: "sospesa" as const, questa: false };
const curie = { id: "3", nome: "Liceo Curie", stato: "ammessa" as const, questa: false };

it("un Referente legge le Scuole della Federazione, qual è la sua e quali sono Sospese", () => {
  const righe = scuoleFederazioneHTML([volta, galvani], [], "attivi").split('<div class="li">');
  expect(righe[0]).toContain("Scuole della Federazione (2)");
  expect(righe[1]).toContain("Liceo &lt;b&gt;Volta");
  expect(righe[1]).toContain("La tua Scuola");
  expect(righe[1]).not.toContain("Sospesa");
  expect(righe[2]).toContain("Liceo Galvani");
  expect(righe[2]).toContain("Sospesa");
});

it("di ogni altra Scuola si legge se è raggiungibile", () => {
  const casi: [EsitoScuola["esito"], string][] = [
    ["raggiungibile", ">Raggiungibile<"],
    ["non_raggiungibile", ">Non raggiungibile<"],
    ["versione", ">Versione diversa<"],
    ["rifiutata", ">Non ci riconosce<"],
  ];
  for (const [esito, testo] of casi) expect(scuoleFederazioneHTML([curie], [{ id: "3", esito }], "attivi")).toContain(testo);
});

it("si legge che il controllo è in corso, o che non è riuscito", () => {
  expect(scuoleFederazioneHTML([curie], "in_corso", "attivi")).toContain("Controllo se le altre Scuole");
  expect(scuoleFederazioneHTML([curie], "non_riuscito", "attivi")).toContain("Non riesco a controllare");
  expect(scuoleFederazioneHTML([curie], [], "attivi")).not.toContain("hint");
});

it("senza un elenco non si vede niente", () => {
  expect(scuoleFederazioneHTML([], "in_corso", "attivi")).toBe("");
});

it("un Referente legge perché gli scambi sono fermi", () => {
  expect(scuoleFederazioneHTML([volta], [], "sospesa")).toMatch(/Sospesa.*rivolgetevi all'associazione/);
  expect(scuoleFederazioneHTML([volta], [], "elenco_vecchio")).toMatch(/24 ore.*avvisa chi gestisce/);
  expect(scuoleFederazioneHTML([volta], [], "attivi")).not.toContain('class="note"');
});

it("se una Scuola usa una versione diversa si legge che bisogna aggiornare", () => {
  expect(scuoleFederazioneHTML([curie], [{ id: "3", esito: "versione" }], "attivi")).toMatch(/finché una delle due non aggiorna/);
  expect(scuoleFederazioneHTML([curie], [{ id: "3", esito: "rifiutata" }], "attivi")).not.toContain("aggiorna");
});
