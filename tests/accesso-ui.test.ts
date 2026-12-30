import { describe, expect, it } from "vitest";
import { accessoHTML, campiNomeHTML, passwordProvvisoriaHTML } from "../src/accesso";
import { type AccountScuola, leggiPersone, passwordTesto, personeHTML } from "../src/persone";

describe("Entrare", () => {
  it("chiede email e password e dice a chi rivolgersi; non offre di iscriversi", () => {
    const html = accessoHTML(true);
    expect(html).toContain('autocomplete="username"');
    expect(html).toContain('autocomplete="current-password"');
    expect(html).toContain("Chiedi a un Referente");
    expect(html).not.toMatch(/iscriviti|registrati|Google/i);
    expect(accessoHTML(false)).toContain("disabled");
  });

  it("la password provvisoria appena scritta non va riscritta", () => {
    const html = passwordProvvisoriaHTML("anna<b>@volta.it", 'ab"c');
    expect(html).toContain('value="ab&quot;c"');
    expect(html).toContain("anna&lt;b&gt;@volta.it");
    expect(html.match(/autocomplete="new-password"/g)).toHaveLength(2);
  });
});

describe("Nome e cognome nel profilo", () => {
  it("sono due campi obbligatori e modificabili, già compilati con ciò che ha scritto il Referente", () => {
    const campi = campiNomeHTML({ nome: "Maria Grazia", cognome: 'De "Luca"' }).match(/<input[^>]+>/g)!;
    expect(campi).toHaveLength(2);
    expect(campi[0]).toContain('value="Maria Grazia"');
    expect(campi[1]).toContain('value="De &quot;Luca&quot;"');
    for (const campo of campi) {
      expect(campo).toContain(" required");
      expect(campo).not.toMatch(/readonly|disabled/);
    }
  });
});

describe("Aggiungere persone", () => {
  it("legge una persona per riga, con virgole, punti e virgola o tabulazioni", () => {
    expect(leggiPersone("Anna, Verdi, anna@volta.it\r\n\nMaria Grazia\tDe Luca\tmg@volta.it\n Bruno;Neri;b@volta.it ")).toEqual({
      persone: [
        { nome: "Anna", cognome: "Verdi", email: "anna@volta.it" },
        { nome: "Maria Grazia", cognome: "De Luca", email: "mg@volta.it" },
        { nome: "Bruno", cognome: "Neri", email: "b@volta.it" },
      ],
    });
  });

  it("dice quale riga è sbagliata, contando anche quelle vuote", () => {
    expect(leggiPersone("Anna, Verdi, a@volta.it\n\nBruno b@volta.it")).toEqual({ errore: expect.stringMatching(/^Riga 3:/) });
    expect(leggiPersone("Anna, , a@volta.it")).toEqual({ errore: expect.stringMatching(/^Riga 1:/) });
    expect(leggiPersone(" \n ")).toEqual({ errore: "Scrivi almeno una persona." });
  });

  const account: AccountScuola[] = [
    { id: "a", nome: "Anna", cognome: "Verdi", email: "anna@volta.it", entrato: true },
    { id: "b", nome: "Bruno", cognome: "<b>", email: "bruno@volta.it", entrato: true },
    { id: "c", nome: "", cognome: "", email: "carla@volta.it", entrato: false },
  ];
  const pulsanti = (html: string) => [...html.matchAll(/data-pe="(\w+)" data-id="(\w+)"/g)].map((x) => `${x[1]} ${x[2]}`);

  it("chi non è entrato si può togliere; a un Referente non si rifà la password", () => {
    const html = personeHTML(account, new Set(["a"]), null);
    expect(pulsanti(html)).toEqual(["password c", "togli c", "password b"]);
    expect(html).toContain("Bruno &lt;b&gt;");
    expect(html).toContain("Senza nome");
  });

  it("le password nuove coprono il resto, e si copiano una per riga", () => {
    const nuove = [{ nome: "Anna", cognome: "Verdi", email: "a@volta.it", password: "abcd-efgh-jkmn" }, { email: "b@volta.it", password: "pqrs-tuvw-xyz2" }];
    const html = personeHTML(account, new Set(), nuove);
    expect(html).toContain("abcd-efgh-jkmn");
    expect(html).not.toContain("peForm");
    expect(passwordTesto(nuove)).toBe("Anna\tVerdi\ta@volta.it\tabcd-efgh-jkmn\nb@volta.it\tpqrs-tuvw-xyz2");
  });
});
