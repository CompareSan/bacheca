// Lavori che riguardano più Scuole insieme.
import { type ServerScuola, chiamaScuola } from "./richieste.ts";
import { messaggioPerLog } from "./server.ts";

/**
 * Tutte insieme: una Scuola spenta o lenta non fa aspettare le altre. Se con una qualcosa non va, resta
 * scritto nei log.
 */
export async function perOgniScuola(cosa: string, scuole: string[], azione: (scuola: string) => Promise<unknown>) {
  await Promise.all(scuole.map(async (scuola) => {
    try {
      await azione(scuola);
    } catch (e) {
      console.warn(`${cosa}, Scuola ${scuola}: ${messaggioPerLog(e)}`);
    }
  }));
}

/**
 * Manda alle altre Scuole ciò che è in sospeso, una cosa alla volta: `scuole` e `prendi` sono le RPC che dicono
 * a chi e cosa. Con una Scuola che non risponde ci si ferma alla prima, e si riprova al prossimo giro.
 * `partita` è l'ora in cui la richiesta è partita.
 */
export async function mandaInSospeso<C>(
  server: ServerScuola, cosa: string, rpc: { scuole: string; prendi: string }, operazione: string,
  risposta: (inviata: { id: number; contenuto: C }, r: unknown, partita: string) => Promise<unknown>,
): Promise<void> {
  const scuole = (await server.db.rpc(rpc.scuole, { p_adesso: server.adesso().toISOString() })) as string[];
  await perOgniScuola(cosa, scuole, async (scuola) => {
    for (;;) {
      const partita = server.adesso().toISOString();
      const inviata = (await server.db.rpc(rpc.prendi, { p_scuola: scuola, p_adesso: partita })) as { id: number; contenuto: C } | null;
      if (!inviata) return;
      await risposta(inviata, await chiamaScuola(server, scuola, operazione, inviata.contenuto), partita);
    }
  });
}
