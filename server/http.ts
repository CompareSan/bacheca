// Dal server HTTP di Node a Request e Response, con cui lavora la logica.
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";

export type Gestore = (req: Request) => Promise<Response>;

/** Un gestore per percorso esatto; gli altri percorsi danno 404. */
export const gestoreHttp = (percorsi: Record<string, Gestore>) =>
  async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      const { pathname } = new URL(req.url ?? "/", "http://interno");
      const gestore = Object.hasOwn(percorsi, pathname) ? percorsi[pathname] : null;
      const risposta = gestore ? await gestore(comeRequest(req, pathname)) : new Response(null, { status: 404 });
      const corpo = Buffer.from(await risposta.arrayBuffer());
      res.writeHead(risposta.status, Object.fromEntries(risposta.headers)).end(corpo);
    } catch {
      // I gestori rispondono da sé ai propri errori: qui arriva solo una richiesta malformata o interrotta.
      if (!res.headersSent) res.writeHead(400);
      res.end();
    }
    // Se il gestore ha risposto senza leggere tutto il corpo, il resto non va tenuto in memoria.
    req.resume();
  };

function comeRequest(req: IncomingMessage, percorso: string): Request {
  const headers = new Headers();
  for (const [nome, valore] of Object.entries(req.headers))
    if (valore !== undefined) headers.set(nome, String(valore));
  const senzaCorpo = req.method === "GET" || req.method === "HEAD";
  return new Request(`http://interno${percorso}`, {
    method: req.method,
    headers,
    ...(senzaCorpo ? {} : { body: Readable.toWeb(req) as ReadableStream, duplex: "half" }),
  } as RequestInit);
}
