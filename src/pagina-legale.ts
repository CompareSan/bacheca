// Pagine pubbliche /privacy e /termini: HTML statico generato al build (vite.config.ts) dai testi
// in docs/legal/, che restano l'unica fonte. Gira solo in Node: la bacheca non lo importa.
import { Marked } from "marked";

export interface OpzioniPagina {
  /** URL del foglio di stile della bacheca, lo stesso dell'app. */
  css: string;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Ancora di un titolo come la calcola GitHub, così i rimandi scritti nei .md funzionano anche qui. */
const ancora = (testo: string) =>
  testo.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");

/** `privacy.md#x` → `/privacy#x`: i documenti si citano tra loro con il nome del file. */
const percorso = (href: string) => href.replace(/^(?:\.\/)?(privacy|termini)\.md(?=#|$)/, "/$1");

export function paginaLegale(markdown: string, { css }: OpzioniPagina): string {
  const marked = new Marked({
    walkTokens(t) {
      if (t.type === "link") t.href = percorso(t.href);
    },
    renderer: {
      heading({ tokens, depth, text }) {
        const html = this.parser.parseInline(tokens);
        return depth === 1 ? `<h1>${html}</h1>\n` : `<h${depth} id="${ancora(text)}">${html}</h${depth}>\n`;
      },
    },
  });
  const corpo = marked.parse(markdown, { async: false });
  const titolo = /^#\s+(.+)$/m.exec(markdown)?.[1].trim() ?? "123 We Start";
  return `<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(titolo)} · 123 We Start</title>
<link rel="icon" href="/logo-123.png">
<link rel="stylesheet" href="${esc(css)}">
</head>
<body class="legale">
<header>
  <a class="brand" href="/" aria-label="123 We Start, torna alla bacheca">
    <img class="l123" src="/logo-123.png" alt="">
    <div class="wordwrap"><img class="lws" src="/logo-westart.png" alt=""></div>
  </a>
</header>
<div class="stripe" aria-hidden="true"><i style="background:var(--red)"></i><i style="background:var(--navy)"></i><i style="background:var(--lgreen)"></i><i style="background:var(--sky)"></i><i style="background:var(--sun)"></i><i style="background:var(--plum)"></i></div>
<main>
<p><a class="indietro" href="/">← Torna alla bacheca</a></p>
<article class="hero testo">
${corpo}</article>
</main>
<footer class="piede"><a href="/privacy">Privacy</a> · <a href="/termini">Condizioni d'uso</a></footer>
</body>
</html>
`;
}
