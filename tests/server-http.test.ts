import { type Server, createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { type Gestore, gestoreHttp } from "../server/http.ts";

let http: Server | undefined;
afterEach(() => { http?.closeAllConnections(); http?.close(); http = undefined; });

async function accendi(percorsi: Record<string, Gestore>): Promise<string> {
  http = createServer(gestoreHttp(percorsi));
  await new Promise<void>((fatto) => http!.listen(0, "127.0.0.1", fatto));
  return `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
}

describe("dal server di Node alla logica", () => {
  it("porta metodo, intestazioni e byte esatti del corpo, e riporta la risposta", async () => {
    const corpo = JSON.stringify({ testo: "perché 🎒\n" });
    const indirizzo = await accendi({
      "/functions/v1/scuole": async (req) =>
        new Response(await req.text(), { status: 409, headers: { "x-visto": `${req.method} ${req.headers.get("x-firma")}` } }),
    });
    const r = await fetch(`${indirizzo}/functions/v1/scuole?x=1`, { method: "POST", headers: { "x-firma": "abc+/=" }, body: corpo });
    expect(r.status).toBe(409);
    expect(r.headers.get("x-visto")).toBe("POST abc+/=");
    expect(await r.text()).toBe(corpo);
  });

  it("dà 404 sui percorsi che non conosce, compresi i nomi di Object", async () => {
    const indirizzo = await accendi({ "/salute": async () => new Response(null, { status: 204 }) });
    expect((await fetch(`${indirizzo}/salute`)).status).toBe(204);
    expect((await fetch(`${indirizzo}/salute/`)).status).toBe(404);
    expect((await fetch(`${indirizzo}/constructor`)).status).toBe(404);
  });

  it("resta in piedi se il gestore lancia un errore o la richiesta è malformata", async () => {
    const indirizzo = await accendi({
      "/rotto": async () => { throw new Error("nome di uno studente"); },
      "/bene": async () => new Response("ok"),
    });
    const r = await fetch(`${indirizzo}/rotto`);
    expect([r.status, await r.text()]).toEqual([400, ""]);
    const stato = await new Promise<number>((fatto, no) =>
      request(indirizzo, { path: "//", method: "GET" }, (x) => { x.resume(); fatto(x.statusCode!); }).on("error", no).end());
    expect(stato).toBe(400);
    expect(await (await fetch(`${indirizzo}/bene`)).text()).toBe("ok");
  });

  it("risponde anche se il gestore non legge tutto il corpo", async () => {
    const indirizzo = await accendi({ "/rifiuta": async () => new Response(null, { status: 401 }) });
    const r = await fetch(`${indirizzo}/rifiuta`, { method: "POST", body: "x".repeat(1_000_000) });
    expect(r.status).toBe(401);
  });
});
