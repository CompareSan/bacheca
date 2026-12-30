// La scheda di un Annuncio, i Messaggi della sua Conversazione e il foglio della Scuola.
import { describe, expect, it } from "vitest";
import type { Annuncio, ChiLegge } from "../src/bacheca";
import type { Messaggio } from "../src/conversazione";
import { messaggiHTML } from "../src/messaggi";
import { schedaHTML } from "../src/scheda";
import { scuolaHTML } from "../src/scuola";

const membri = [
  { id: "anna", nome: "Anna", cognome: "Verdi", personale: true, referente: true },
  { id: "bruno", nome: "Bruno", cognome: "De Luca", personale: false, referente: false },
  { id: "carla", nome: "Carla", cognome: "Rossi", personale: false, referente: false },
];
const esterni = [{ id: 5, nome: "Gino B.", scuola: "Galvani", personale: false }];
const chi = (me: string): ChiLegge => ({ membri, esterni, me, referente: me === "anna" });
const annuncio = (altro: Partial<Annuncio> = {}): Annuncio => ({
  id: "p1", tipo: "proposta", titolo: "Orto <b>", testo: "", autore_id: "bruno", proposta_id: null, stato: "aperto", racconto: null,
  luogo: null, quando: null, nascosto: false, created_at: "2026-12-21T10:00:00Z", chiuso_il: null, adesioni: [], condivisioni: [], ...altro,
});
const azioni = (html: string) => [...html.matchAll(/data-act="(\w+)"/g)].map((m) => m[1]);
const testo = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("La scheda di un Annuncio", () => {
  it("mostra a ognuno solo ciò che può fare", () => {
    const di = (me: string) => azioni(schedaHTML(annuncio(), [], chi(me), false, []));
    expect(di("bruno")).toEqual(["done", "ritira", "dettagli"]);
    expect(di("carla")).toEqual(["join", "dettagli"]);
    expect(di("anna")).toEqual(["join", "ritira", "dettagli", "hide"]);
  });

  it("senza Referenti propone solo di togliere e di leggere", () => {
    const senza = (me: string): ChiLegge => ({ membri: membri.slice(1), esterni, me, referente: false });
    const di = (p: Annuncio, me: string) => azioni(schedaHTML(p, [], senza(me), false, []));
    expect(di(annuncio(), "bruno")).toEqual(["ritira", "dettagli"]);
    expect(di(annuncio(), "carla")).toEqual(["dettagli"]);
    expect(schedaHTML(annuncio(), [], senza("carla"), false, [])).not.toContain("sii il primo");
    expect(di(annuncio({ adesioni: [{ id: 1, utente_id: "carla", persona_id: null }] }), "carla")).toEqual(["adesioni", "join", "dettagli"]);
    expect(di(annuncio({ tipo: "esperto" }), "bruno")).toEqual(["ritira"]);
  });

  it("se è Condiviso lo dice e si può segnalare, solo nella Federazione", () => {
    const condivisa = annuncio({ condivisioni: [
      { id: 1, stato: "approvata", chiesta_il: "2026-12-21T10:00:00Z", decisa_da: "anna", decisa_il: "2026-12-21T10:00:00Z", motivo: null },
    ] });
    expect(schedaHTML(condivisa, [], chi("carla"), true, [])).toContain('data-segnala="annuncio"');
    expect(testo(schedaHTML(condivisa, [], chi("carla"), true, []))).toContain("Condiviso");
    expect(schedaHTML(condivisa, [], chi("carla"), false, [])).not.toContain("data-segnala");
  });

  it("dice cosa cerca una Proposta e per quale Proposta è una Richiesta", () => {
    const p = annuncio(), r = annuncio({ id: "r1", tipo: "esperto", titolo: "Agronomo", proposta_id: "p1" });
    expect(testo(schedaHTML(p, [p, r], chi("carla"), false, []))).toContain("Cerca 🧑‍🔬 1 esperto");
    const html = schedaHTML(r, [p, r], chi("carla"), false, []);
    expect(html).toContain("Orto &lt;b&gt;");
    expect(html).not.toContain("<b>Orto <b>");
  });
});

describe("I Messaggi di una Conversazione", () => {
  const m = (altro: Partial<Messaggio>): Messaggio =>
    ({ id: 1, autore_id: "bruno", persona_id: null, testo: "Ciao <i>", nascosto: false, created_at: "2026-12-21T10:00:00Z", ...altro });
  it("solo chi viene da fuori si segnala, solo i Referenti Nascondono", () => {
    const messaggi = [m({}), m({ id: 2, autore_id: null, persona_id: 5 })];
    const carla = messaggiHTML(messaggi, chi("carla"));
    expect(carla.match(/data-segnala="messaggio" data-id="(\d)"/g)).toEqual(['data-segnala="messaggio" data-id="2"']);
    expect(carla).not.toContain("data-nascondi");
    expect(testo(carla)).toContain("Gino B. · Galvani");
    expect(carla).toContain("Ciao &lt;i&gt;");
    expect(messaggiHTML(messaggi, chi("anna"))).toContain('data-msg="2" data-nascondi="true"');
  });
});

describe("Il foglio della Scuola", () => {
  it("la gestione dei Membri e la Federazione le vedono solo i Referenti", () => {
    const di = (me: string) => [...scuolaHTML("Volta", chi(me), "ELENCO").matchAll(/data-c="(\w+)"/g)].map((x) => x[1]);
    expect(di("carla")).toEqual(["password", "logout", "delete", "close"]);
    expect(di("anna")).toEqual(["personale", "remove", "personale", "remove", "persone", "password", "logout", "delete", "close"]);
    expect(scuolaHTML("Volta", chi("carla"), "ELENCO")).not.toContain("ELENCO");
  });

  it("l'unico Referente non può lasciare l'incarico, ed è avvisato prima di eliminare l'account", () => {
    const sola = scuolaHTML("Volta", chi("anna"), "");
    expect(sola).not.toContain('data-c="lascia"');
    expect(testo(sola)).toMatch(/devi prima nominarne un altro.*Se elimini l'account la bacheca diventa in sola lettura/);
    const due = scuolaHTML("Volta", { ...chi("anna"), membri: membri.map((m) => (m.id === "bruno" ? { ...m, personale: true, referente: true } : m)) }, "");
    expect(due.match(/data-c="lascia"/g)).toHaveLength(1);
    expect(testo(due)).not.toContain("unico Referente");
    expect(testo(scuolaHTML("Volta", chi("carla"), ""))).not.toContain("unico Referente");
  });
});
