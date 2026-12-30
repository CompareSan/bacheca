// Ciò che vedono i Referenti delle Adesioni dei Membri altrove, e chi le perde.
import { describe, expect, it } from "vitest";
import { type AdesioneAltrove, type Copia, altreScuoleHTML } from "../src/altre-scuole";
import { adesioniDaVedere, daVedereHTML } from "../src/da-vedere";
import { mieAdesioniHTML } from "../src/mie-adesioni";
import { aderentiDellaCopia, nascondiCopiaHTML } from "../src/nascondere-copia";

const membri = [
  { id: "gaia", nome: "Gaia", cognome: "Neri", personale: true, referente: true },
  { id: "gino", nome: "Gino", cognome: "Bianchi", personale: false, referente: false },
  { id: "sara", nome: "Sara", cognome: "Gialli", personale: false, referente: false },
];
const scuole = [{ id: "volta", nome: "Volta", stato: "ammessa" as const, questa: false }];
const adesione = (altro: Partial<AdesioneAltrove> = {}): AdesioneAltrove => ({
  id: 1, utente_id: "gino", scuola_id: "volta", annuncio_id: "orto", tipo: "proposta", stato: "confermata",
  aderito_il: "2026-11-02T10:00:00Z", tolta_da_referente: false, vista: false, proposta_id: null, ...altro,
});
const orto = {
  scuola_id: "volta", id: "orto", tipo: "proposta", titolo: "Orto <b>", testo: "", luogo: null, quando: null,
  autore: "Bruno D.", personale: false, adesioni: 2, proposta_id: null, nascosta: false,
} as Copia;
const testo = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("Da vedere: le Adesioni dei Membri altrove", () => {
  it("quelle degli altri Membri non ancora viste, dalla più vecchia", () => {
    const tutte = [
      adesione({ id: 1, aderito_il: "2026-11-03T10:00:00Z" }),
      adesione({ id: 2, utente_id: "sara", aderito_il: "2026-11-01T10:00:00Z" }),
      adesione({ id: 3, vista: true }), adesione({ id: 4, stato: "incerta" }),
      adesione({ id: 5, stato: "tolta" }), adesione({ id: 6, utente_id: "gaia" }), adesione({ id: 7, stato: "chiusa" }),
    ];
    expect(adesioniDaVedere(tutte, "gaia").map((a) => a.id)).toEqual([2, 7, 1]);
  });

  it("dice chi, a cosa e dove, e si può togliere o segnare come vista", () => {
    const html = daVedereHTML([], adesioniDaVedere([adesione()], "gaia"), [orto], scuole, membri, "gaia", null);
    expect(testo(html)).toMatch(/Orto &lt;b&gt; .*Gino Bianchi · Volta · Adesione in un'altra Scuola/);
    expect(html).toContain('data-dv="togli" data-id="1"');
    expect(html).toContain('data-dv="vista" data-id="1"');
  });

  it("senza Copia lo dice", () => {
    const html = daVedereHTML([], [adesione()], [], scuole, membri, "gaia", null);
    expect(testo(html)).toContain("Un Annuncio che non si vede più");
  });

  it("senza niente lo dice", () => {
    expect(testo(daVedereHTML([], [], [], scuole, membri, "gaia", null))).toContain("Niente da vedere");
  });
});

describe("Chi ha tolto l'Adesione", () => {
  const tolta = (tolta_da_referente: boolean) => adesione({ stato: "tolta", tolta_da_referente });

  it("in Le mie Adesioni", () => {
    const html = (a: AdesioneAltrove) => testo(mieAdesioniHTML([a], [orto], scuole, { spente: [], titoli: {} }));
    expect(html(tolta(true))).toContain("L'ha tolta un Referente della tua Scuola");
    expect(html(tolta(false))).toContain("l'altra Scuola l'ha tolta o chiusa");
  });

  it("sulla Copia", () => {
    const html = (a: AdesioneAltrove) => testo(altreScuoleHTML([orto], scuole, "", "attivi", [a]));
    expect(html(tolta(true))).toContain("L'ha tolta un Referente della tua Scuola");
    expect(html(tolta(false))).toContain("l'altra Scuola l'ha tolta o chiusa");
  });
});

describe("Nascondere una Copia a cui dei Membri hanno aderito", () => {
  const tutte = [
    adesione(), adesione({ id: 2, utente_id: "gaia" }), adesione({ id: 3, stato: "tolta" }),
    adesione({ id: 4, annuncio_id: "coro" }), adesione({ id: 5, scuola_id: "galvani" }),
  ];

  it("mostra chi ha aderito e chiede se togliere le Adesioni", () => {
    const aderenti = aderentiDellaCopia(orto, tutte);
    expect(aderenti.map((a) => a.id)).toEqual([1, 2]);
    const html = nascondiCopiaHTML(orto, aderenti, membri, "gaia");
    expect(testo(html)).toMatch(/Orto &lt;b&gt;.*Gino Bianchi.*Tu/);
    expect(html).toContain('data-nc="togli"');
    expect(html).toContain('data-nc="lascia"');
    expect(html).toContain('data-nc="chiudi"');
  });
});
