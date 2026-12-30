import { describe, expect, it } from "vitest";
import { avatarHTML, elencoHTML, nomeElencoMembri, nomeHTML, nomeTesto, quantiPersonale, utenteRimosso } from "../src/membro";

const membri = [
  { id: "anna", nome: "Anna", cognome: "Verdi", personale: true, referente: true },
  { id: "bruno", nome: "Bruno", cognome: "De Luca", personale: true, referente: false },
  { id: "carla", nome: "Carla", cognome: "<b>", personale: false, referente: false },
];

const esterni = [
  { id: 7, nome: "Gaia N.", scuola: "Liceo <b>Galvani", personale: true },
  { id: 8, nome: "Gino B.", scuola: "Liceo Galvani", personale: false },
];
/** Un'Adesione: di un Utente, di una persona di un'altra Scuola o di nessuno dei due. */
const di = (utente_id: string | null, persona_id: number | null = null, id = 1) => ({ id, utente_id, persona_id });

describe("Nome di un Utente sulla bacheca", () => {
  it("accanto al nome di chi è Personale si legge «personale»", () => {
    expect(nomeHTML("bruno", membri, "carla")).toBe('Bruno De Luca <span class="personale">personale</span>');
    expect(nomeTesto("bruno", membri, "carla")).toBe("Bruno De Luca (personale)");
  });

  it("vale anche per i Referenti e per sé", () => {
    expect(nomeTesto("anna", membri, "carla")).toBe("Anna Verdi (personale)");
    expect(nomeTesto("bruno", membri, "bruno")).toBe("Tu (personale)");
  });

  it("il nome di uno studente resta da solo, reso innocuo nella pagina", () => {
    expect(nomeHTML("carla", membri, "anna")).toBe("Carla &lt;b&gt;");
    expect(nomeTesto("carla", membri, "anna")).toBe("Carla <b>");
  });

  it("chi non c'è più è «Utente rimosso», senza etichetta", () => {
    expect(nomeHTML(null, membri, "anna")).toBe("Utente rimosso");
    expect(nomeTesto("uscito", membri, "anna")).toBe("Utente rimosso");
  });

  it("conta chi è Personale tra le Adesioni", () => {
    expect(quantiPersonale(["anna", "carla", null, "uscito", "bruno"].map((id) => di(id)), membri, [])).toBe(2);
    expect(quantiPersonale([di("carla"), di(null, 7), di(null, 8)], membri, esterni)).toBe(1);
  });
});

describe("Elenco di chi ha un'Adesione", () => {
  it("ci sono tutti, anche oltre il sesto, con «personale» scritto accanto al nome", () => {
    const tanti = ["Ada", "Bea", "Ciro", "Dina", "Elio", "Fabio", "Gina", "Ugo"].map((nome) => ({
      id: nome.toLowerCase(), nome, cognome: "Neri", personale: nome === "Ugo", referente: false,
    }));
    // Il testo visibile di ogni riga, dopo le iniziali: i tooltip non contano.
    const righe = elencoHTML(tanti.map((m) => di(m.id)), tanti, [], "bea", false).split('<div class="li">').slice(1)
      .map((r) => r.replace(/<[^>]+>/g, "|").split("|").map((x) => x.trim()).filter(Boolean).slice(1).join(" "));
    expect(righe).toEqual(["Ada Neri", "Tu", "Ciro Neri", "Dina Neri", "Elio Neri", "Fabio Neri", "Gina Neri", "Ugo Neri personale"]);
  });

  it("chi ha eliminato l'account resta come «Utente rimosso»", () => {
    expect(elencoHTML([di(null)], membri, [], "anna", false)).toContain('<span class="grow">Utente rimosso</span>');
  });

  it("chi viene da un'altra Scuola ha accanto la Scuola, e i Referenti possono toglierlo", () => {
    const righe = (puo: boolean) => elencoHTML([di("anna"), di(null, 7, 42), di(null, 99)], membri, esterni, "anna", puo);
    expect(righe(true)).toContain('<span class="grow">Gaia N. <span class="personale">personale</span> · Liceo &lt;b&gt;Galvani</span>');
    expect(righe(true).match(/data-togli="\d+"/g)).toEqual(['data-togli="42"', 'data-togli="1"']);
    expect(righe(false)).not.toContain("data-togli");
    expect(righe(true)).toContain("Persona di un'altra Scuola");
    expect(righe(true)).not.toContain("Utente rimosso");
    expect(righe(true)).not.toContain("<b>Galvani");
  });

  it("30 giorni dopo la chiusura è \"Utente di\" seguito dalla Scuola, che non si ripete", () => {
    const anonima = [{ id: 9, nome: null, scuola: "Liceo <b>Galvani", personale: false }];
    const riga = elencoHTML([di(null, 9)], membri, anonima, "anna", false);
    expect(riga).toContain('<span class="grow">Utente di Liceo &lt;b&gt;Galvani</span>');
    expect(riga).toContain('title="Utente di Liceo &lt;b&gt;Galvani"');
  });
});

describe("Utente rimosso", () => {
  const omonimo = { id: "luca", nome: "Utente", cognome: "rimosso", personale: false, referente: false };

  it("è chi non è più tra i Membri, non chi si chiama così", () => {
    expect(utenteRimosso(null, [omonimo])).toBe(true);
    expect(utenteRimosso("uscito", [omonimo])).toBe(true);
    expect(utenteRimosso("luca", [omonimo])).toBe(false);
  });

  it("solo chi è rimosso ha l'avatar con il punto interrogativo", () => {
    expect(avatarHTML(null, [omonimo], "anna")).toContain(">?<");
    expect(avatarHTML("luca", [omonimo], "anna")).toContain(">UR<");
  });

  it("il proprio avatar ha le iniziali del proprio nome", () => {
    expect(avatarHTML("bruno", membri, "bruno")).toContain(">BD<");
  });
});

describe("Nome nell'elenco dei Membri", () => {
  it("accanto al proprio nome c'è «(tu)», e «personale» per chi lo è", () => {
    expect(nomeElencoMembri(membri[0], "anna")).toBe('Anna Verdi (tu) <span class="personale">personale</span>');
    expect(nomeElencoMembri(membri[0], "bruno")).toBe('Anna Verdi <span class="personale">personale</span>');
    expect(nomeElencoMembri(membri[2], "anna")).toBe("Carla &lt;b&gt;");
  });
});
