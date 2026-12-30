import { describe, expect, it } from "vitest";
import { aderentiAltroveHTML, confermaAdesioneHTML, messaggioEsito } from "../src/aderire-altrove";
import type { Copia } from "../src/altre-scuole";

const copia = (altro: Partial<Copia> = {}): Copia => ({
  scuola_id: "s2", id: "a1", tipo: "proposta", titolo: "Orto", testo: "", luogo: null, quando: null,
  autore: "Ada L.", personale: false, adesioni: 1, proposta_id: null, nascosta: false, ...altro,
});
const bruno = { id: "b", nome: "Bruno", cognome: "De Luca", personale: false, referente: false };
const testo = (html: string) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
const avviso = (c = copia(), esito = "") => testo(confermaAdesioneHTML(c, "Galvani", bruno, esito));

describe("L'avviso prima di aderire", () => {
  it("dice quali dati riceve l'altra Scuola e chi vede il nome intero", () => {
    expect(avviso()).toContain("A Galvani arrivano il tuo nome e cognome, Bruno De Luca, che sei uno studente e un identificativo casuale");
    expect(avviso()).toContain("Il nome intero lo vedono solo i Referenti di Galvani");
    expect(testo(confermaAdesioneHTML(copia(), "Galvani", { ...bruno, personale: true }, ""))).toContain("che sei Personale");
  });

  it("dice chi legge ciò che si scrive, secondo il tipo di Annuncio", () => {
    const gruppo = "chi partecipa alla Proposta e i Referenti di Galvani";
    const collegata = { proposta_id: "p" };
    expect(avviso()).toContain(gruppo);
    expect(avviso()).not.toContain("entrambe le Scuole");
    expect(avviso(copia({ tipo: "esperto" }))).toContain("l'Autore della Richiesta e i Referenti di entrambe le Scuole");
    expect(avviso(copia({ tipo: "esperto" }))).not.toContain(gruppo);
    expect(avviso(copia({ tipo: "esperto", ...collegata }))).toMatch(/l'Autore della Proposta e i Referenti di entrambe le Scuole.*chi partecipa alla Proposta/);
    // Chi mette a disposizione un materiale non entra nella Conversazione di gruppo.
    expect(avviso(copia({ tipo: "materiale", ...collegata }))).not.toContain(gruppo);
  });

  it("c'è anche quando si riprova, con il motivo", () => {
    const a = avviso(copia(), messaggioEsito("non_raggiungibile"));
    expect(a).toContain("altra Scuola non risponde");
    expect(a).toContain("identificativo casuale");
    expect(a).toContain("Riprova");
  });

  it("ogni esito ha il suo messaggio, anche uno sconosciuto", () => {
    expect(messaggioEsito("ok")).toBe("");
    expect(messaggioEsito("chiuso")).toContain("non è più disponibile");
    expect(messaggioEsito("senza_referenti")).toContain("non accetta Adesioni");
    expect(messaggioEsito("sola_lettura")).toContain("la tua Scuola ora non ha Referenti");
    for (const e of [null, "boh" as never]) expect(messaggioEsito(e)).toContain("non è riuscita");
  });

  it("i testi dell'altra Scuola sono resi innocui", () => {
    const male = "<img src=x>";
    expect(confermaAdesioneHTML(copia({ titolo: male }), male, { ...bruno, nome: male }, "")).not.toContain("<img");
  });
});

describe("Chi ha aderito, visto da fuori", () => {
  const scuole = [
    { id: "s1", nome: "Volta", stato: "ammessa" as const, questa: true }, { id: "s2", nome: "Galvani", stato: "ammessa" as const, questa: false },
  ];
  const con = (r: Parameters<typeof aderentiAltroveHTML>[2]) => testo(aderentiAltroveHTML(copia(), scuole, r));

  it("ogni nome ha accanto la Scuola e, se serve, «personale»", () => {
    const t = con({ esito: "ok", persone: [
      { nome: "Ada L.", scuola: "s2", personale: true, tu: false }, { nome: "Bruno D.", scuola: "s1", personale: false, tu: true },
      { nome: null, scuola: "s2", personale: false, tu: false }, { nome: "Ugo F.", scuola: "s9", personale: false, tu: false },
      { nome: null, scuola: null, personale: false, tu: false },
    ] });
    for (const x of ["Ada L. personale · Galvani", "Tu · Volta", "Utente di Galvani ", "Ugo F. · Altra Scuola", "Utente rimosso "])
      expect(t).toContain(x);
    expect(t).not.toContain("Utente di Galvani ·");
  });

  it("se i nomi non arrivano dice perché", () => {
    expect(con("attesa")).toContain("Carico");
    expect(con({ esito: "non_aderito" })).toContain("Non risulti più");
    expect(con({ esito: "non_raggiungibile" })).toContain("non risponde");
    expect(con(null)).toContain("non risponde");
  });
});
