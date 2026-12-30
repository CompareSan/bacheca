import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { paginaLegale } from "./src/pagina-legale";

// /privacy e /termini: pagine statiche generate dai testi in docs/legal/ (unica fonte).
// Al build diventano privacy.html e termini.html, che Caddy (e vite preview)
// servono come /privacy e /termini. Nessun client Supabase, nessun accesso richiesto.
const PAGINE = ["privacy", "termini"] as const;
const sorgente = (nome: string) => fileURLToPath(new URL(`./docs/legal/${nome}.md`, import.meta.url));
const pagina = (nome: string, css: string) => paginaLegale(readFileSync(sorgente(nome), "utf8"), { css });

function pagineLegali(): Plugin {
  return {
    name: "pagine-legali",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const nome = PAGINE.find((p) => req.url?.split(/[?#]/)[0].replace(/\/$/, "") === `/${p}`);
        if (!nome) return next();
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(pagina(nome, "/src/style.css?direct"));
      });
    },
    generateBundle(_, bundle) {
      // Lo stesso foglio di stile (con hash) che usa la bacheca.
      const css = Object.values(bundle).flatMap((f) =>
        f.type === "chunk" && f.isEntry ? [...(f.viteMetadata?.importedCss ?? [])] : [],
      );
      if (css.length !== 1) this.error(`pagine-legali: atteso un solo CSS della bacheca, trovati ${css.length}`);
      for (const nome of PAGINE) {
        this.addWatchFile(sorgente(nome));
        this.emitFile({
          type: "asset",
          fileName: `${nome}.html`,
          source: pagina(nome, `/${css[0]}`),
        });
      }
    },
  };
}

// In sviluppo le API sono quelle della bacheca installata su questo computer: indirizzo e chiave sono nel suo .env.
const API = ["/auth/v1", "/rest/v1", "/realtime/v1", "/storage/v1", "/functions/v1"];

const configurazione = (chiave = ""): Plugin => ({
  name: "configurazione",
  configureServer(server) {
    server.middlewares.use("/configurazione.js", (_, res) => {
      res.setHeader("Content-Type", "text/javascript; charset=utf-8");
      res.end(`globalThis.CHIAVE_PUBBLICA = ${JSON.stringify(chiave)};`);
    });
  },
});

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, ["INDIRIZZO", "VITE_SUPABASE_ANON_KEY"]);
  const target = env.INDIRIZZO || "http://localhost";
  return {
    plugins: [pagineLegali(), configurazione(env.VITE_SUPABASE_ANON_KEY)],
    server: { proxy: Object.fromEntries(API.map((p) => [p, { target, changeOrigin: true, ws: true }])) },
  };
});
