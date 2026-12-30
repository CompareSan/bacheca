// Il server della Scuola: riceve HTTP, prende dall'ambiente ciò che serve e passa la richiesta alla logica,
// che sta in supabase/functions/_shared. Tre ingressi: `utente` per l'app, `scuole` per i server delle altre
// Scuole, `lavori` per il database. L'ultimo non è raggiungibile da fuori (docker/web/comune.caddy).
import { createServer } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { gestisciLavori } from "../supabase/functions/_shared/lavori.ts";
import { gestisciScuole } from "../supabase/functions/_shared/scuole.ts";
import { dbDaSupabase } from "../supabase/functions/_shared/server.ts";
import { utenteDaSupabase } from "../supabase/functions/_shared/sessione.ts";
import { gestisciUtente } from "../supabase/functions/_shared/utente.ts";
import { gestoreHttp } from "./http.ts";

const variabile = (nome: string) => process.env[nome] ?? "";

const client = createClient(variabile("SUPABASE_URL"), variabile("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});

const server = {
  db: dbDaSupabase(client),
  fetch,
  adesso: () => new Date(),
  utenteDellaSessione: utenteDaSupabase(client),
  segretoLavori: variabile("LAVORI_SEGRETO"),
  urlElenco: variabile("FEDERAZIONE_ELENCO_URL"),
  chiaveAssociazione: variabile("FEDERAZIONE_CHIAVE_ASSOCIAZIONE"),
  idScuola: variabile("FEDERAZIONE_ID_SCUOLA"),
  chiavePrivata: variabile("FEDERAZIONE_CHIAVE_PRIVATA"),
};

const http = createServer(gestoreHttp({
  "/salute": async () => new Response(null, { status: 204 }),
  "/functions/v1/utente": (req) => gestisciUtente(req, server),
  "/functions/v1/scuole": (req) => gestisciScuole(req, server),
  "/functions/v1/lavori": (req) => gestisciLavori(req, server),
}));
http.listen(3000);
process.on("SIGTERM", () => http.close());
