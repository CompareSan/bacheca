// Ciò che l'app chiede al server della propria Scuola (server/index.ts, `utente`).
import { supabase } from "./supabase";

/** null se il server non risponde o rifiuta. */
export async function chiediAlServer<T>(operazione: string, dati?: unknown): Promise<T | null> {
  const { data, error } = await supabase.functions.invoke("utente", { body: { operazione, dati } });
  return error ? null : (data.risposta as T);
}
