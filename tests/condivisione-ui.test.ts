import { describe, expect, it } from "vitest";
import { type Condivisione, condivisioneHTML, etichettaCondivisione, statoCondivisione } from "../src/condivisione";
import { domandeInAttesa, daVedereHTML } from "../src/da-vedere";

const membri = [
  { id: "anna", nome: "Anna", cognome: "Verdi", personale: true, referente: true },
  { id: "bruno", nome: "Bruno", cognome: "Neri", personale: false, referente: false },
];
const domanda = (id: number, stato: Condivisione["stato"], altro: Partial<Condivisione> = {}): Condivisione => ({
  id, stato, chiesta_il: "2026-11-02T10:00:00Z", decisa_da: null, decisa_il: null, motivo: null, ...altro,
});
const annuncio = (condivisioni: Condivisione[], altro = {}) => ({
  id: "a1", tipo: "proposta" as const, titolo: "Robot & <b>co</b>", testo: "", autore_id: "bruno", proposta_id: null as string | null,
  stato: "aperto" as const, nascosto: false, luogo: null as string | null, quando: null as string | null, condivisioni, ...altro,
});
const testo = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const foglio = (a: ReturnType<typeof annuncio>, me = "bruno", proposta?: ReturnType<typeof annuncio>) =>
  condivisioneHTML(a, proposta, membri, me, true);
const approvata = domanda(1, "approvata", { decisa_da: "anna", decisa_il: "2026-11-03T10:00:00Z" });

describe("Stato della condivisione di un Annuncio", () => {
  it("conta solo l'ultima domanda, in qualunque ordine arrivino", () => {
    expect(statoCondivisione(annuncio([]))).toBeNull();
    expect(statoCondivisione(annuncio([domanda(7, "in_attesa"), domanda(3, "rifiutata", { motivo: "No" })]))).toBe("in_attesa");
  });

  it("annullata o interrotta è come mai chiesta", () => {
    expect(statoCondivisione(annuncio([domanda(1, "annullata")]))).toBeNull();
    expect(statoCondivisione(annuncio([domanda(1, "interrotta")]))).toBeNull();
  });
});

describe("Pulsante sulla scheda", () => {
  it("dice all'Autore a che punto è la domanda", () => {
    const e = (c: Condivisione[]) => etichettaCondivisione(annuncio(c), "bruno", false, true);
    expect(e([])).toBe("Condividi");
    expect(e([domanda(1, "in_attesa")])).toBe("Condivisione in attesa");
    expect(e([domanda(1, "rifiutata", { motivo: "No" })])).toBe("Condivisione rifiutata");
    expect(e([approvata])).toBe("Condivisione");
  });

  it("un Referente lo vede sugli Annunci Condivisi degli altri; chiunque altro mai", () => {
    expect(etichettaCondivisione(annuncio([approvata]), "anna", true, true)).toBe("Condivisione");
    expect(etichettaCondivisione(annuncio([]), "anna", true, true)).toBeNull();
    expect(etichettaCondivisione(annuncio([approvata]), "carla", false, true)).toBeNull();
  });

  it("non c'è su un Annuncio chiuso o Nascosto", () => {
    expect(etichettaCondivisione(annuncio([], { stato: "concluso" }), "bruno", false, true)).toBeNull();
    expect(etichettaCondivisione(annuncio([], { nascosto: true }), "bruno", false, true)).toBeNull();
  });

  it("fuori dalla Federazione non c'è, salvo per interrompere ciò che era già Condiviso", () => {
    for (const c of [[], [domanda(1, "in_attesa")], [domanda(1, "rifiutata", { motivo: "No" })]])
      expect(etichettaCondivisione(annuncio(c), "bruno", false, false)).toBeNull();
    expect(etichettaCondivisione(annuncio([approvata]), "bruno", false, false)).toBe("Condivisione");
    const html = condivisioneHTML(annuncio([approvata]), undefined, membri, "bruno", false);
    expect(html).toContain('data-cond="interrompi"');
    expect(html).not.toContain("Condiviso con le altre Scuole");
  });
});

describe("Foglio della condivisione", () => {
  it("prima della domanda dice che nome, iniziale del cognome e Scuola saranno visibili alle altre Scuole", () => {
    for (const c of [[], [domanda(1, "rifiutata", { motivo: "No" })]]) {
      const html = foglio(annuncio(c));
      expect(html).toContain('data-cond="chiedi"');
      expect(testo(html)).toMatch(/altre Scuole .*il tuo nome, l'iniziale del cognome e la tua Scuola/);
    }
  });

  it("in attesa si può solo annullare", () => {
    const html = foglio(annuncio([domanda(1, "in_attesa")]));
    expect(html).toContain('data-cond="annulla"');
    expect(html).not.toContain('data-cond="chiedi"');
  });

  it("rifiutata mostra il motivo, reso innocuo", () => {
    const html = foglio(annuncio([domanda(1, "rifiutata", { motivo: "<i>Manca</i> il luogo", decisa_da: "anna", decisa_il: "2026-11-03T10:00:00Z" })]));
    expect(html).toContain("&lt;i&gt;Manca&lt;/i&gt; il luogo");
  });

  it("se la Scuola non ha più Referenti si legge che le altre non vedono l'Annuncio", () => {
    const senza = membri.map((m) => ({ ...m, referente: false }));
    const html = condivisioneHTML(annuncio([approvata]), undefined, senza, "bruno", true);
    expect(html).toContain("non ha Referenti");
    expect(html).not.toContain("Condiviso con le altre Scuole");
    expect(html).toContain('data-cond="interrompi"');
  });

  it("prima di interrompere dice quante Adesioni da altre Scuole si chiuderanno", () => {
    const con = (n: number | null) => testo(condivisioneHTML(annuncio([approvata]), undefined, membri, "bruno", true, n));
    expect(con(3)).toContain("Si chiuderanno anche 3 Adesioni da altre Scuole");
    expect(con(1)).toContain("Si chiuderà anche 1 Adesione da un'altra Scuola");
    for (const n of [0, null]) expect(con(n)).not.toMatch(/chiuder/i);
  });

  it("approvata dice chi ha approvato e quando, e si può interrompere", () => {
    for (const me of ["bruno", "anna"]) {
      const html = foglio(annuncio([approvata]), me);
      expect(testo(html)).toMatch(/Approvata da (Anna Verdi|Tu) personale .*3 nov/);
      expect(html).toContain('data-cond="interrompi"');
    }
  });

  it("una Richiesta collegata si chiede solo se è Condivisa la sua Proposta", () => {
    const r = annuncio([], { tipo: "esperto", proposta_id: "p" });
    const senza = foglio(r, "bruno", annuncio([domanda(1, "in_attesa")], { id: "p", titolo: "Orto" }));
    expect(senza).not.toContain('data-cond="chiedi"');
    expect(testo(senza)).toMatch(/solo se è Condivisa la sua Proposta.*Orto/);
    expect(foglio(r, "bruno", annuncio([approvata], { id: "p" }))).toContain('data-cond="chiedi"');
  });
});

describe("Da vedere", () => {
  it("elenca le domande in attesa, dalla più vecchia", () => {
    const annunci = [
      annuncio([domanda(5, "in_attesa", { chiesta_il: "2026-11-05T10:00:00Z" })], { id: "nuova" }),
      annuncio([domanda(1, "rifiutata", { motivo: "No" })], { id: "rifiutata" }),
      annuncio([approvata], { id: "approvata" }),
      annuncio([domanda(4, "in_attesa", { chiesta_il: "2026-11-04T10:00:00Z" })], { id: "vecchia" }),
    ];
    expect(domandeInAttesa(annunci).map((d) => [d.annuncio.id, d.condivisione.id])).toEqual([["vecchia", 4], ["nuova", 5]]);
  });

  it("mostra tutto ciò che uscirebbe, reso innocuo, con Approva e Rifiuta", () => {
    const a = annuncio([domanda(5, "in_attesa")], { testo: "Chiama <me>", luogo: "Aula 3", quando: "lunedì" });
    const html = daVedereHTML(domandeInAttesa([a]), [], [], [], membri, "anna", null);
    for (const t of ["Robot &amp; &lt;b&gt;co&lt;/b&gt;", "Chiama &lt;me&gt;", "Aula 3", "lunedì", "Bruno"]) expect(html).toContain(t);
    expect(html).toMatch(/data-dv="approva" data-id="5"/);
    expect(html).toMatch(/data-dv="rifiuta" data-id="5"/);
    expect(html).not.toContain("<textarea");
  });

  it("chi rifiuta scrive il motivo in un campo con la sua etichetta", () => {
    const d = domandeInAttesa([annuncio([domanda(5, "in_attesa")]), annuncio([domanda(6, "in_attesa")])]);
    const html = daVedereHTML(d, [], [], [], membri, "anna", 6);
    expect(html.match(/<textarea/g)).toHaveLength(1);
    expect(html).toContain('<form data-rifiuta="6">');
    expect(html).toContain('<label for="dvMotivo">');
  });

  it("senza niente da vedere lo dice", () => {
    expect(testo(daVedereHTML([], [], [], [], membri, "anna", null))).toContain("Niente da vedere");
  });
});
