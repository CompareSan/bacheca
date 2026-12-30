// Cosa mostrano il foglio per segnalare e le Segnalazioni in "Da vedere".
import { describe, expect, it } from "vitest";
import { type Copia, altreScuoleHTML } from "../src/altre-scuole";
import { messaggiAltroveHTML } from "../src/conversazione-altrove";
import { daVedereHTML } from "../src/da-vedere";
import type { ScuolaFederazione } from "../src/federazione";
import type { Membro } from "../src/membro";
import { type Segnalazione, pulsanteSegnalaHTML, segnalaHTML, segnalazioniDaVedere } from "../src/segnalazioni";

const membri: Membro[] = [
  { id: "gaia", nome: "Gaia", cognome: "Neri", personale: true, referente: true },
  { id: "gino", nome: "Gino", cognome: "Bianchi", personale: false, referente: false },
];
const scuole: ScuolaFederazione[] = [
  { id: "g", nome: "Galvani", stato: "ammessa", questa: true },
  { id: "v", nome: "Volta", stato: "ammessa", questa: false },
] as ScuolaFederazione[];
const testo = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const segnalazione = (s: Partial<Segnalazione> = {}): Segnalazione => ({
  id: 1, ricevuta_da: null, segnalante: "gino", oggetto: "copia", titolo: "Robotica", testo: "Il giovedì",
  autore_id: null, autore: "Bruno D.", autore_scuola: "v", personale: false, scritto_il: null, altra_scuola: "v",
  invio_stato: "mandata", motivo: "Offensivo", creata_il: "2026-12-21T10:00:00Z", gestita_il: null, ...s,
});
const daVedere = (s: Segnalazione[]) => testo(daVedereHTML([], [], [], scuole, membri, "gaia", null, s));

describe("Il foglio per segnalare", () => {
  it("dice chi la legge e chi sa il nome", () => {
    const fuori = testo(segnalaHTML("copia"));
    expect(fuori).toContain("Referenti della tua Scuola e dell'altra");
    expect(fuori).toContain("Il tuo nome lo sanno solo i Referenti della tua Scuola");
    expect(testo(segnalaHTML("annuncio"))).not.toContain("dell'altra");
    expect(segnalaHTML("copia")).toMatch(/<label for="sgMotivo">/);
    expect(segnalaHTML("copia")).toMatch(/maxlength="500"/);
  });

  it("in una Conversazione privata avvisa che l'altra Scuola può capire chi ha segnalato", () => {
    expect(testo(segnalaHTML("messaggio_altrove", true))).toContain("l'altra Scuola può capire che sei stato tu");
    expect(testo(segnalaHTML("messaggio_altrove"))).not.toContain("capire");
  });

  it("il pulsante porta ciò che serve, passato da esc", () => {
    expect(pulsanteSegnalaHTML("copia", "x\"y", "v")).toContain('data-segnala="copia" data-id="x&quot;y" data-scuola="v"');
  });
});

describe("Dove si segnala", () => {
  it("su ogni Copia, e sui Messaggi di altri letti da fuori", () => {
    const copia = { scuola_id: "v", id: "a1", tipo: "proposta", titolo: "Orto", testo: "", luogo: null, quando: null,
      autore: "Bruno D.", personale: false, adesioni: 0, proposta_id: null, nascosta: false } as Copia;
    expect(altreScuoleHTML([copia], scuole, "", "attivi", [])).toContain('data-segnala="copia" data-id="a1" data-scuola="v"');
    const m = { id: 7, nome: "Bruno D.", scuola: "v", personale: false, tu: false, testo: "Ciao", nascosto: false, created_at: "2026-12-21T10:00:00Z" };
    const html = messaggiAltroveHTML({ esito: "ok", scrivere: true, messaggi: [m, { ...m, id: 8, tu: true }] }, scuole);
    expect(html).toContain('data-segnala="messaggio_altrove" data-id="7"');
    expect(html).not.toContain('data-id="8"');
    // Anche un Referente che legge la Conversazione privata di un Membro (sola lettura).
    expect(messaggiAltroveHTML({ esito: "ok", scrivere: false, messaggi: [m] }, scuole)).toContain("data-segnala");
  });
});

describe("Le Segnalazioni in \"Da vedere\"", () => {
  it("una che non arriverà più perché l'altra Scuola è stata Sospesa lo dice", () => {
    expect(daVedere([segnalazione({ invio_stato: "annullata" })])).toContain("Non arriverà a Volta");
  });

  it("contenuto, motivo, autore con la sua Scuola e chi ha segnalato", () => {
    const t = daVedere([segnalazione()]);
    expect(t).toContain("Robotica");
    expect(t).toContain("Il giovedì");
    expect(t).toContain("Offensivo");
    expect(t).toContain("Bruno D. · Volta");
    expect(t).toContain("Segnalata da Gino Bianchi");
  });

  it("di una ricevuta si sa solo la Scuola di chi ha segnalato", () => {
    const t = daVedere([segnalazione({ ricevuta_da: "v", segnalante: null, oggetto: "annuncio", autore_id: "gaia", autore: null, autore_scuola: null })]);
    expect(t).toContain("Segnalata da un Utente di Volta");
    expect(t).toContain("Tu");
  });

  it("un Messaggio non ancora arrivato o rifiutato dall'altra Scuola", () => {
    const attesa = segnalazione({ oggetto: "messaggio_altrove", titolo: null, testo: null, autore: null, autore_scuola: null, invio_stato: "da_mandare" });
    expect(daVedere([attesa])).toContain("Il Messaggio arriva appena Volta risponde");
    expect(daVedere([{ ...attesa, invio_stato: "rifiutata" }])).toContain("Volta non l'ha accettata");
  });

  it("si nasconde il testo che arriva da fuori, e ci sono solo quelle da gestire, dalla più vecchia", () => {
    expect(daVedereHTML([], [], [], scuole, membri, "gaia", null, [segnalazione({ motivo: "<img src=x>" })])).not.toContain("<img");
    const [a, b, c] = [
      segnalazione({ id: 2, creata_il: "2026-12-21T11:00:00Z" }), segnalazione({ id: 1 }),
      segnalazione({ id: 3, gestita_il: "2026-12-21T12:00:00Z" }),
    ];
    expect(segnalazioniDaVedere([a, b, c]).map((s) => s.id)).toEqual([1, 2]);
    expect(daVedereHTML([], [], [], scuole, membri, "gaia", null, [b])).toContain('data-dv="gestita" data-id="1"');
  });
});
