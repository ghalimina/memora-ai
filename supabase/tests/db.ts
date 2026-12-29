// An in-memory Postgres with the real migrations, plus the few parts of Supabase they rely on.
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";

const SUPABASE = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema storage; create schema extensions;
  grant usage on schema public, auth, storage, extensions to anon, authenticated, service_role;
  -- Supabase opens new objects in public by default. The migrations have to close them.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  create table auth.users (id uuid primary key default gen_random_uuid(), raw_user_meta_data jsonb default '{}');
  create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant all on storage.objects to authenticated, service_role;
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;`;

export async function makeDb(): Promise<PGlite> {
  const db = new PGlite({ extensions: { vector } });
  await db.exec(SUPABASE);
  const dir = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    try { await db.exec(readFileSync(new URL(f, dir), "utf8")); }
    catch (e) { throw new Error(`${f}: ${(e as Error).message}`, { cause: e }); }
  }
  return db;
}

/** Runs SQL as a signed-in user. With clientId, as that user's AI assistant. */
export async function as<T = any>(db: PGlite, who: { user: string; clientId?: string } | "anon", sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    const claims = who === "anon" ? "" : JSON.stringify({ sub: who.user, role: "authenticated", ...(who.clientId && { client_id: who.clientId }) });
    await tx.query("select set_config('request.jwt.claims', $1, true)", [claims]);
    await tx.exec(`set local role ${who === "anon" ? "anon" : "authenticated"}`);
    return (await tx.query<T>(sql, params)).rows;
  }) as Promise<T[]>;
}

export async function addUser(db: PGlite): Promise<{ user: string; personal: string; business: string }> {
  const user = (await db.query<any>("insert into auth.users default values returning id")).rows[0].id;
  const personal = (await db.query<any>("select id from workspaces where owner_id = $1", [user])).rows[0].id;
  const business = (await as(db, { user }, "insert into workspaces (kind, name) values ('business', 'Acme') returning id"))[0].id;
  return { user, personal, business };
}

/** A finished session with one row in every content table. */
export async function addSession(db: PGlite, workspace: string, user: string, text: string): Promise<{ session: string; segment: string }> {
  const session = (await db.query<any>("insert into sessions (workspace_id, created_by, title, source, status) values ($1, $2, $3, 'upload', 'ready') returning id", [workspace, user, `title ${text}`])).rows[0].id;
  const segment = (await db.query<any>("insert into segments (session_id, workspace_id, chunk_index, ordinal, start_ms, end_ms, text) values ($1, $2, 0, 0, 0, 1000, $3) returning id", [session, workspace, text])).rows[0].id;
  await db.query("insert into chunks (session_id, workspace_id, ordinal, segment_ids, start_ms, content) values ($1, $2, 0, array[$3::uuid], 0, $4)", [session, workspace, segment, text]);
  await db.query("insert into summaries (session_id, workspace_id, overview) values ($1, $2, $3)", [session, workspace, text]);
  await db.query("insert into decisions (session_id, workspace_id, text, segment_ids) values ($1, $2, $3, array[$4::uuid])", [session, workspace, text, segment]);
  await db.query("insert into tasks (session_id, workspace_id, title, segment_ids) values ($1, $2, $3, array[$4::uuid])", [session, workspace, text, segment]);
  await db.query("insert into session_chunks (session_id, workspace_id, chunk_index, path, ranges) values ($1, $2, 0, 'x', '[]')", [session, workspace]);
  return { session, segment };
}

/** The service-role client's rpc(), as supabase-js returns it. */
export const adminRpc = (db: PGlite) => ({
  async rpc(name: string, args: Record<string, unknown>) {
    const keys = Object.keys(args);
    try {
      const rows = await db.transaction(async (tx) => {
        await tx.exec("set local role service_role");
        const f = (await tx.query<any>("select proretset as set, pg_get_function_arguments(oid) as args from pg_proc where proname = $1", [name])).rows[0];
        const set = f?.set;
        // Like PostgREST: objects go in as jsonb, and plain lists as SQL arrays.
        const values = keys.map((k) => args[k] !== null && f?.args.includes(`${k} jsonb`) ? JSON.stringify(args[k]) : args[k]);
        const r = await tx.query<any>(`select ${set ? "*" : "x"} from public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) x`, values);
        return set ? r.rows : r.rows[0]?.x;
      });
      return { data: rows as any, error: null };
    } catch (e) { return { data: null, error: { message: (e as Error).message } }; }
  },
});
