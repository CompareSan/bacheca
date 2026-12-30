// Condizioni d'uso: la versione corrente sta solo qui. Alzarla fa riaccettare tutti al prossimo accesso.

export const VERSIONE_TERMINI = "0.1";

/** Il profilo deve (ri)accettare le condizioni d'uso prima di vedere la bacheca? */
export function deveAccettareTermini(profilo: { termini_versione: string | null }) {
  return profilo.termini_versione !== VERSIONE_TERMINI;
}
