// Strumento dell'associazione: npm run federazione -- <comando>. Istruzioni: docs/runbook.md, sezione 10.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { VARIABILE_CHIAVE, esegui } from "./comandi.ts";

try {
  console.log(await esegui(process.argv.slice(2), {
    privata: process.env[VARIABILE_CHIAVE],
    adesso: () => new Date(),
    leggi: (file) => (existsSync(file) ? readFileSync(file, "utf8") : undefined),
    scrivi: (file, testo) => writeFileSync(file, testo),
  }));
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
