import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Le worktree degli agenti (.claude/worktrees) contengono copie dei test: non eseguirle.
    exclude: [...configDefaults.exclude, ".claude/**"],
    // Ogni test crea un Postgres nuovo (PGlite, WASM) e applica tutte le migration: ~1,5–3,5 s
    // a macchina libera, ma 3–4 volte tanto con la CPU carica. I default (5 s test, 10 s hook)
    // fanno fallire per timeout test corretti: lasciamo margine.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
