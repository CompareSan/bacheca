// Harness: Postgres reale (PGlite, WASM) + uno stub minimo di ciò che Supabase fornisce
// (ruoli, auth.uid(), auth.users, auth.identities, auth.sessions, storage.*, vault, pg_cron, pg_net). Poi applica le migration vere.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { TestRunner, onTestFinished } from "vitest";
import type { Db as DbServer } from "../supabase/functions/_shared/server.ts";

const SUPABASE_STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role supabase_auth_admin nologin;
grant usage on schema public to anon, authenticated, service_role;
-- Come i progetti Supabase recenti: nessun privilegio automatico sulle tabelle di public.
-- Ogni accesso dei client deve essere concesso esplicitamente dalle migration.

create schema extensions;
create extension pgcrypto schema extensions;

create schema auth;
grant usage on schema auth to anon, authenticated;
create table auth.users (
  id uuid primary key, email text, instance_id uuid, aud text, role text,
  encrypted_password text, email_confirmed_at timestamptz,
  confirmation_token text, recovery_token text, email_change_token_new text, email_change text,
  raw_app_meta_data jsonb, raw_user_meta_data jsonb, created_at timestamptz, updated_at timestamptz
);
create unique index on auth.users (email);
create table auth.sessions (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users (id) on delete cascade
);
create table auth.identities (
  id uuid primary key default gen_random_uuid(), provider_id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  identity_data jsonb not null, provider text not null,
  last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz,
  unique (provider_id, provider)
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

create schema storage;
grant usage on schema storage to anon, authenticated;
create table storage.buckets (
  id text primary key, name text, public boolean,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id), name text, owner uuid
);
alter table storage.objects enable row level security;
grant all on storage.objects to authenticated;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;

-- Vault, pg_cron e pg_net: i lavori restano in cron.job e le richieste in net.http_request_queue,
-- dove i test le leggono. Nessuno li esegue da solo.
create schema vault;
create table vault.decrypted_secrets (name text unique, decrypted_secret text);
create schema cron;
create table cron.job (jobname text primary key, schedule text, command text);
create function cron.schedule(job_name text, schedule text, command text) returns void language sql as $$
  insert into cron.job values ($1, $2, $3)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command
$$;
create schema net;
create table net.http_request_queue (url text, headers jsonb, body jsonb);
create function net.http_post(
  url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}',
  timeout_milliseconds int default 2000
) returns void language sql as $$
  insert into net.http_request_queue values ($1, $4, $2)
$$;
`;

const DOMINIO = "scuola.test";

/**
 * Il database appena migrato, preparato una volta per file di test: copiarlo costa circa un decimo che
 * rifare le migration.
 */
let modello: Promise<File | Blob> | undefined;
async function preparaModello() {
  const pg = new PGlite({ extensions: { pgcrypto } });
  await pg.exec(SUPABASE_STUB);
  const dir = join(import.meta.dirname, "..", "supabase", "migrations");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await pg.exec(readFileSync(join(dir, f), "utf8"));
  }
  const copia = await pg.dumpDataDir("none");
  await pg.close();
  return copia;
}

export type Db = Awaited<ReturnType<typeof createDb>>;

export async function createDb() {
  const pg = new PGlite({ extensions: { pgcrypto }, loadDataDir: await (modello ??= preparaModello()) });
  // I database lasciati aperti rallentano tutti i test che seguono. Quelli creati in beforeAll restano.
  if (TestRunner.getCurrentTest()) onTestFinished(() => pg.close());

  /**
   * Crea l'account di una persona che ha già scelto la sua password ma non ha (ancora) un profilo: non è un Membro.
   * La password è finta: calcolarne una vera a ogni test costerebbe troppo. Chi ne ha bisogno usa aggiungi_persone.
   */
  async function account(nome: string): Promise<string> {
    const id = crypto.randomUUID();
    await pg.query("insert into auth.users (id, email) values ($1, $2)", [id, `${nome}@${DOMINIO}`]);
    await pg.query("insert into accessi (utente_id, provvisoria) values ($1, false)", [id]);
    return id;
  }

  /** Crea un Utente con profilo completo, quindi Membro della Scuola. */
  async function utente(nome: string, cognome = "Rossi"): Promise<string> {
    const id = await account(nome);
    await as(id, (q) => q("select completa_profilo($1, $2, '2000-01-01')", [nome, cognome]));
    return id;
  }

  type Q = <T = any>(sql: string, params?: unknown[]) => Promise<T[]>;

  /** Esegue fn come l'utente indicato (ruolo authenticated + RLS), in una transazione. */
  async function as<T>(userId: string | null, fn: (q: Q) => Promise<T>): Promise<T> {
    return pg.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId ?? ""]);
      await tx.exec(`set local role ${userId ? "authenticated" : "anon"}`);
      const q: Q = async (sql, params) => (await tx.query(sql, params as any[])).rows as any[];
      return fn(q);
    });
  }

  /** Query come superuser (bypassa RLS): per verificare lo stato reale. */
  const admin: Q = async (sql, params) => (await pg.query(sql, params as any[])).rows as any[];

  /** Il database come lo vede il codice del server: solo RPC, con il ruolo service_role. */
  const server: DbServer = {
    rpc: (nome, argomenti) =>
      pg.transaction(async (tx) => {
        await tx.exec("set local role service_role");
        const nomi = Object.keys(argomenti).map((a, i) => `${a} => $${i + 1}`);
        const { rows } = await tx.query<{ r: unknown }>(
          `select public.${nome}(${nomi.join(", ")}) as r`, Object.values(argomenti),
        );
        return rows[0].r;
      }),
  };

  /** Nomina il primo Referente della Scuola di prova, come fa l'amministrazione. */
  async function primoReferente(utente: string): Promise<void> {
    await admin("select nomina_referente_da_email(email) from auth.users where id = $1", [utente]);
  }

  /** La Scuola di prova legge un elenco in cui c'è anche lei, con un'altra. Per provare gli scambi c'è rete.ts. */
  async function entraInFederazione(): Promise<{ altra: string }> {
    const [questa, altra] = [crypto.randomUUID(), crypto.randomUUID()];
    const voce = (id: string, nome: string) => ({ id, nome, indirizzo: `https://${id}.test`, chiave: id, stato: "ammessa", sospensioni: 0 });
    await server.rpc("salva_elenco", {
      p_contenuto: JSON.stringify({ numero: 1, scuole: [voce(questa, "Scuola di prova"), voce(altra, "Liceo Volta")] }),
      p_questa: questa, p_adesso: new Date().toISOString(),
    });
    return { altra };
  }

  // Come in un'installazione vera, la Scuola è configurata prima che entri qualcuno.
  await admin("select configura_scuola('Scuola di prova')");

  return { pg, account, utente, as, admin, server, primoReferente, entraInFederazione };
}
