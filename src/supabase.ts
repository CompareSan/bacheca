import { createClient } from "@supabase/supabase-js";

// La scrive /configurazione.js, che il server della Scuola prepara dal proprio .env.
const key = globalThis.CHIAVE_PUBBLICA;

export const configurato = Boolean(key);
// Le API stanno sotto lo stesso indirizzo del sito: in produzione le inoltra Caddy, in sviluppo Vite.
export const supabase = createClient(globalThis.location?.origin ?? "http://localhost", key || "missing-key");
