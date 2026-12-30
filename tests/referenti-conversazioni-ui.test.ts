// L'avviso nelle Conversazioni private tra Scuole, e come le apre un Referente della Scuola di chi ha aderito.
import { afterEach, describe, expect, it, vi } from "vitest";
import { type AdesioneAltrove, type Copia, altreScuoleHTML } from "../src/altre-scuole";
import { apriConversazioneAltrove } from "../src/conversazione-altrove";
import { daVedereHTML } from "../src/da-vedere";
import { AVVISO_REFERENTI, conversazioniMembriHTML, conversazioniSenzaCopiaHTML, privataTraScuole } from "../src/referenti-conversazioni";

const membri = [
  { id: "gaia", nome: "Gaia", cognome: "Neri", personale: true, referente: true },
  { id: "gino", nome: "Gino", cognome: "Bianchi", personale: false, referente: false },
];
const scuole = [{ id: "volta", nome: "Volta", stato: "ammessa" as const, questa: false }];
const adesione = (altro: Partial<AdesioneAltrove> = {}): AdesioneAltrove => ({
  id: 7, utente_id: "gino", scuola_id: "volta", annuncio_id: "drone", tipo: "esperto", stato: "confermata",
  aderito_il: "2026-11-02T10:00:00Z", tolta_da_referente: false, vista: false, proposta_id: null, ...altro,
});
const drone = {
  scuola_id: "volta", id: "drone", tipo: "esperto", titolo: "Drone", testo: "", luogo: null, quando: null,
  autore: "Bruno D.", personale: false, adesioni: 1, proposta_id: null, nascosta: false,
} as Copia;
const testo = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("L'avviso che i Referenti di entrambe le Scuole leggono", () => {
  it("dice chi può leggere", () => {
    expect(AVVISO_REFERENTI).toMatch(/Referenti di entrambe le Scuole/);
  });

  it("vale per la Conversazione privata di una Richiesta, non per quelle di gruppo", () => {
    expect(privataTraScuole("esperto", false)).toBe(true);
    expect(privataTraScuole("materiale", false)).toBe(true);
    expect(privataTraScuole("esperto", true)).toBe(false);
    expect(privataTraScuole("proposta", false)).toBe(false);
  });
});

describe("Un Referente apre la Conversazione privata di un Membro", () => {
  it("un pulsante per ogni altro Membro che si è offerto, mai per una Proposta, una propria o una tolta", () => {
    const tutte = [
      adesione(), adesione({ id: 8, stato: "chiusa" }), adesione({ id: 9, utente_id: "gaia" }),
      adesione({ id: 10, stato: "tolta" }), adesione({ id: 11, stato: "incerta" }),
      adesione({ id: 12, annuncio_id: "orto", tipo: "proposta" }), adesione({ id: 13, annuncio_id: "altro" }),
    ];
    const html = conversazioniMembriHTML(drone, tutte, membri, "gaia");
    expect([...html.matchAll(/data-conversazione-membro="(\d+)"/g)].map((m) => m[1])).toEqual(["7", "8"]);
    expect(testo(html)).toContain("Conversazione privata di Gino Bianchi");
  });

  it("dalla Copia, solo per i Referenti", () => {
    const html = (referente: boolean) =>
      altreScuoleHTML([drone], scuole, "", "attivi", [], referente, (c) => conversazioniMembriHTML(c, [adesione()], membri, "gaia"));
    expect(html(true)).toContain('data-conversazione-membro="7"');
    expect(html(false)).not.toContain("data-conversazione-membro");
  });

  it("da Da vedere, anche senza la Copia", () => {
    expect(daVedereHTML([], [adesione()], [drone], scuole, membri, "gaia", null)).toContain('data-conversazione-membro="7"');
    expect(daVedereHTML([], [adesione()], [], scuole, membri, "gaia", null)).toContain('data-conversazione-membro="7"');
    expect(daVedereHTML([], [adesione({ tipo: "proposta" })], [], scuole, membri, "gaia", null)).not.toContain("data-conversazione-membro");
  });

  describe("chiede i Messaggi come per i propri, ma solo da leggere", () => {
    afterEach(() => { vi.useRealTimers(); });
    it("con l'Adesione del Membro, e non scrive", async () => {
      vi.useFakeTimers();
      const chiedi = vi.fn(async () => ({ esito: "ok", scrivere: false, messaggi: [], nascosti: [], altri: false }));
      const conv = apriConversazioneAltrove({ adesione: 7 }, { chiedi: chiedi as any, visibile: () => true, aggiorna: () => {} });
      await vi.advanceTimersByTimeAsync(0);
      expect(chiedi.mock.calls).toEqual([["conversazione_membro_altrove", { adesione: 7, dopo: 0 }]]);
      expect(await conv.invia("Ciao")).toBe("sola_lettura");
      expect(chiedi).toHaveBeenCalledTimes(1);
      conv.chiudi();
    });
  });
});

describe("Quando la Copia non c'è più", () => {
  it("su \"Altre scuole\" un Referente apre ancora le Conversazioni private dei Membri, anche già viste", () => {
    const tutte = [adesione({ vista: true, stato: "chiusa" }), adesione({ id: 8, annuncio_id: "altro" }), adesione({ id: 9, utente_id: "gaia" })];
    const html = conversazioniSenzaCopiaHTML(tutte, [{ ...drone, id: "altro" }], scuole, membri, "gaia");
    expect(html).toContain('data-conversazione-membro="7"');
    expect(html).not.toContain('data-conversazione-membro="8"');
    expect(html).not.toContain('data-conversazione-membro="9"');
    expect(testo(html)).toContain("Volta");
    expect(conversazioniSenzaCopiaHTML([adesione()], [drone], scuole, membri, "gaia")).toBe("");
  });
});
