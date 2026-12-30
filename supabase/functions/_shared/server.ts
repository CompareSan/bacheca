// Ciò che il codice del server riceve da fuori. Qui dentro niente Supabase e niente Deno: gli stessi
// file girano nel server (server/index.ts) e nei test.

/** Il database: solo RPC concesse a service_role, che restituiscono un valore solo (o jsonb). */
export interface Db {
  rpc(nome: string, argomenti: Record<string, unknown>): Promise<unknown>;
}

export interface Server {
  db: Db;
  fetch: typeof fetch;
  adesso: () => Date;
}

/** Un errore previsto. Il messaggio può finire nei log: mai nomi, Messaggi o dati ricevuti. */
export class ErroreServer extends Error {}

/** Da usare per ogni errore scritto nei log: il testo di quelli imprevisti può contenere dati. */
export const messaggioPerLog = (e: unknown) => (e instanceof ErroreServer ? e.message : "Errore imprevisto");

export const rispondiJson = (status: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });

interface ClientSupabase {
  rpc(nome: string, argomenti: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string } | null }>;
}

export const dbDaSupabase = (client: ClientSupabase): Db => ({
  async rpc(nome, argomenti) {
    const { data, error } = await client.rpc(nome, argomenti);
    if (error) throw new ErroreServer(`Errore del database in ${nome}: ${error.code ?? "senza codice"}`);
    return data;
  },
});
