import { describe, expect, it } from "vitest";
import { type AdesioneAltrove, type Copia, altreScuoleHTML, nellaFederazione } from "../src/altre-scuole";

const volta = { id: "s1", nome: "Liceo Volta", stato: "ammessa" as const, questa: true };
const galvani = { id: "s2", nome: "Liceo <b>Galvani", stato: "ammessa" as const, questa: false };
const curie = { id: "s3", nome: "Liceo Curie", stato: "ammessa" as const, questa: false };
const scuole = [volta, galvani, curie];
const copia = (altro: Partial<Copia> = {}): Copia => ({
  scuola_id: "s2", id: "a1", tipo: "proposta", titolo: "Orto", testo: "Seminiamo", luogo: "Cortile", quando: "lunedì",
  autore: "Bruno D.", personale: false, adesioni: 3, proposta_id: null, nascosta: false, ...altro,
});
const testo = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("Fa parte della Federazione", () => {
  it("solo se è in elenco e non è Sospesa", () => {
    expect(nellaFederazione(scuole)).toBe(true);
    expect(nellaFederazione([])).toBe(false);
    expect(nellaFederazione([galvani, curie])).toBe(false);
    expect(nellaFederazione([{ ...volta, stato: "sospesa" }, galvani])).toBe(false);
  });
});

describe("Altre scuole", () => {
  it("di una Copia si leggono titolo, testo, Luogo, Quando, Autore, Scuola e quante Adesioni", () => {
    const t = testo(altreScuoleHTML([copia()], scuole, "", "attivi", []));
    for (const atteso of ["Proposta", "Orto", "Seminiamo", "Luogo: Cortile", "Quando: lunedì", "di Bruno D.", "Galvani", "3 Adesioni"])
      expect(t).toContain(atteso);
    expect(t).not.toContain("personale");
    expect(testo(altreScuoleHTML([copia({ adesioni: 1 })], scuole, "", "attivi", []))).toContain("1 Adesione ");
    expect(testo(altreScuoleHTML([copia({ adesioni: 0 })], scuole, "", "attivi", []))).toContain("Ancora nessuna Adesione");
  });

  it("accanto all'Autore che è Personale si legge", () => {
    expect(testo(altreScuoleHTML([copia({ personale: true })], scuole, "", "attivi", []))).toMatch(/di Bruno D\. personale/);
  });

  it("una Richiesta collegata dice per quale Proposta della stessa Scuola", () => {
    const r = copia({ id: "r", tipo: "esperto", titolo: "Un agronomo", luogo: null, quando: null, proposta_id: "a1" });
    const altrui = copia({ scuola_id: "s3", titolo: "Estranea" });
    expect(testo(altreScuoleHTML([r, altrui, copia()], scuole, "agronomo", "attivi", []))).toMatch(/per 💡 Orto/);
    expect(testo(altreScuoleHTML([r, altrui], scuole, "agronomo", "attivi", []))).not.toContain("per 💡");
  });

  it("tutto ciò che arriva da un'altra Scuola è reso innocuo", () => {
    const male = `<img src=x onerror="alert(1)">`;
    const p = copia({ titolo: male, testo: male, luogo: male, quando: male, autore: male });
    const html = altreScuoleHTML([p, copia({ id: "r", tipo: "esperto", proposta_id: "a1" })], scuole, "", "attivi", []);
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>Galvani");
  });

  it("solo un Referente ha il pulsante per Nascondere, e vede quali sono Nascoste", () => {
    expect(altreScuoleHTML([copia()], scuole, "", "attivi", [], false)).not.toContain("data-nascondi-copia");
    const visibile = altreScuoleHTML([copia()], scuole, "", "attivi", [], true);
    expect(visibile).toMatch(/<button[^>]* data-nascondi-copia="true" data-scuola="s2" data-id="a1"[^>]*>Nascondi</);
    expect(testo(visibile)).not.toContain("Nascosta");
    const nascosta = altreScuoleHTML([copia({ nascosta: true })], scuole, "", "attivi", [], true);
    expect(nascosta).toMatch(/<button[^>]* data-nascondi-copia="false" data-scuola="s2" data-id="a1"[^>]*>Mostra a tutti</);
    expect(testo(nascosta)).toContain("Nascosta");
    // A una Copia Nascosta non si aderisce.
    expect(visibile).toContain('data-altrove="aderisci"');
    expect(nascosta).not.toContain('data-altrove="aderisci"');
  });

  it("si cerca anche per nome della Scuola", () => {
    const copie = [copia(), copia({ scuola_id: "s3", id: "a2", titolo: "Scacchi" })];
    const t = testo(altreScuoleHTML(copie, scuole, "curie", "attivi", []));
    expect(t).toContain("Scacchi");
    expect(t).not.toContain("Orto");
    expect(altreScuoleHTML(copie, scuole, "zzz", "attivi", [])).toContain("Niente trovato");
  });

  it("se gli scambi sono fermi spiega perché, invece di mostrare una vista vuota", () => {
    const membro = altreScuoleHTML([], scuole, "", "fermi", []);
    expect(membro).toContain("Per ora non puoi vedere gli Annunci delle altre Scuole");
    expect(membro).toContain("La bacheca della tua Scuola funziona come sempre");
    expect(membro).not.toContain("Sospesa");
    expect(altreScuoleHTML([], scuole, "", "sospesa", [])).toContain("La tua Scuola è Sospesa");
    expect(altreScuoleHTML([copia()], scuole, "", "elenco_vecchio", [])).toMatch(/24 ore.*riprendono da soli/);
  });

  it("si può aderire finché non lo si è fatto; dopo si vede chi ha aderito", () => {
    const con = (stato?: AdesioneAltrove["stato"], scuola_id = "s2") =>
      altreScuoleHTML([copia()], scuole, "", "attivi", stato ? [{ id: 1, scuola_id, annuncio_id: "a1", tipo: "proposta" as const, stato, aderito_il: "", utente_id: "me", tolta_da_referente: false, vista: false, proposta_id: null }] : []);
    expect(con()).toMatch(/data-altrove="aderisci" data-scuola="s2" data-annuncio="a1"[^>]*>Partecipo!/);
    expect(con()).not.toContain("Chi ha aderito");
    expect(con("confermata")).toMatch(/Ci sei ✓.*data-altrove="nomi"[^>]*>Chi ha aderito/);
    expect(con("confermata")).not.toContain('"aderisci"');
    expect(con("confermata")).toMatch(/data-conversazione="false"[^>]*>💬 Conversazione/);
    expect(con("chiusa")).not.toContain("data-conversazione");
    // Lo stesso identificativo in un'altra Scuola è un altro Annuncio.
    expect(con("confermata", "s3")).toContain("Partecipo!");
  });

  it("un'Adesione che non vale dice perché", () => {
    const con = (stato: AdesioneAltrove["stato"]) => altreScuoleHTML([copia()], scuole, "", "attivi", [{ id: 1, scuola_id: "s2", annuncio_id: "a1", tipo: "proposta" as const, stato, aderito_il: "", utente_id: "me", tolta_da_referente: false, vista: false, proposta_id: null }]);
    expect(testo(con("incerta"))).toMatch(/non è riuscita.*Riprova/);
    expect(con("incerta")).not.toContain("Ci sei");
    // Tolta dall'altra Scuola si può aderire di nuovo; chiusa no.
    expect(testo(con("tolta"))).toMatch(/l'ha tolta o chiusa.*Partecipo!/);
    expect(testo(con("chiusa"))).toContain("non è più Aperto o Condiviso");
    expect(con("chiusa")).not.toContain("data-altrove");
  });

  it("senza Copie lo dice", () => {
    expect(altreScuoleHTML([], scuole, "", "attivi", [])).toContain("Ancora niente");
    // Senza Referenti si legge soltanto.
    expect(altreScuoleHTML([copia()], scuole, "", "attivi", [])).toContain('data-altrove="aderisci"');
    expect(altreScuoleHTML([copia()], scuole, "", "attivi", [], false, undefined, true)).not.toContain('data-altrove="aderisci"');
  });
});
