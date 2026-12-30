import { describe, expect, it } from "vitest";
import { paginaLegale } from "../src/pagina-legale";

const md = `# Condizioni d'uso della bacheca

_Bozza. Versione 0.1._

## 1. Chi siamo

Testo **importante**.
`;

describe("Pagina legale generata dal Markdown", () => {
  it("è una pagina completa con il titolo del documento e il suo testo", () => {
    const html = paginaLegale(md, { css: "/assets/index-abc.css" });
    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).toContain("<title>Condizioni d'uso della bacheca · 123 We Start</title>");
    expect(html).toMatch(/<h1>Condizioni d(&#39;|')uso della bacheca<\/h1>/);
    expect(html).toContain("Testo <strong>importante</strong>.");
  });

  it("i rimandi tra i documenti puntano alle pagine pubblicate, e i titoli hanno l'ancora attesa", () => {
    const html = paginaLegale(
      "## 7. I tuoi diritti\n\nVedi l'[informativa](privacy.md#7-i-tuoi-diritti), le [condizioni](termini.md) e [Google](https://policies.google.com/privacy).",
      { css: "/x.css" },
    );
    expect(html).toContain('<h2 id="7-i-tuoi-diritti">7. I tuoi diritti</h2>');
    expect(html).toContain('href="/privacy#7-i-tuoi-diritti"');
    expect(html).toContain('href="/termini"');
    expect(html).toContain('href="https://policies.google.com/privacy"');
  });

  it("usa il foglio di stile della bacheca, riporta alla bacheca e ha il footer con le due pagine", () => {
    const html = paginaLegale(md, { css: "/assets/index-abc.css" });
    expect(html).toContain('<link rel="stylesheet" href="/assets/index-abc.css">');
    expect(html).toMatch(/<a [^>]*href="\/"[^>]*>[^<]*bacheca/i);
    const footer = /<footer[\s\S]*<\/footer>/.exec(html)?.[0] ?? "";
    expect(footer).toContain('href="/privacy"');
    expect(footer).toContain('href="/termini"');
  });
});
