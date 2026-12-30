// Quale Utente c'è dietro una sessione, con il client vero di Supabase e chiavi create qui.
import { createClient } from "@supabase/supabase-js";
import { beforeAll, expect, it } from "vitest";
import { utenteDaSupabase } from "../supabase/functions/_shared/sessione.ts";

const UTENTE = "0b9c2a54-6a0f-4b0e-9d5b-2f1a3c4d5e6f";
const ALGORITMO = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" };
const base64url = (x: string | ArrayBuffer) =>
  Buffer.from(typeof x === "string" ? x : new Uint8Array(x)).toString("base64url");

let chiavi: CryptoKeyPair, altre: CryptoKeyPair;
let utenteDellaSessione: (token: string) => Promise<string | null>;

beforeAll(async () => {
  const crea = () => crypto.subtle.generateKey(ALGORITMO, true, ["sign", "verify"]) as Promise<CryptoKeyPair>;
  [chiavi, altre] = await Promise.all([crea(), crea()]);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", chiavi.publicKey)), kid: "k1", alg: "ES256" };
  const client = createClient("https://scuola.test", "chiave-del-server", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async () => new Response("{}", { status: 401 }) },
  });
  utenteDellaSessione = utenteDaSupabase(client, { keys: [jwk] });
});

async function token(cambio: object = {}, firmataDa = chiavi) {
  const testo = [
    { alg: "ES256", kid: "k1", typ: "JWT" },
    { sub: UTENTE, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 60, ...cambio },
  ].map((x) => base64url(JSON.stringify(x))).join(".");
  const firma = await crypto.subtle.sign(ALGORITMO, firmataDa.privateKey, new TextEncoder().encode(testo));
  return `${testo}.${base64url(firma)}`;
}

it("una sessione valida dà il suo Utente", async () => {
  expect(await utenteDellaSessione(await token())).toBe(UTENTE);
});

it("una sessione scaduta, firmata da altri o che non è di un Utente non vale", async () => {
  for (const t of [
    await token({ exp: 1 }), await token({}, altre), await token({ role: "anon" }), await token({ role: "service_role" }),
    await token({ sub: undefined }), "sb_publishable_abc", "a.b.c",
  ])
    expect(await utenteDellaSessione(t), t).toBeNull();
});
