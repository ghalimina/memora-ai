// A local stand-in for a Supabase project, for trying the app without an account or internet: the real migrations,
// the real PostgREST (POSTGREST=path to postgrest.exe) and the real Edge Functions. Only sign-in, file storage and
// the AI answers are simulated. Run: node supabase/tests/stack.ts [port]
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createHmac, randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb } from "./db.ts";

const SECRET = "local-testing-only-secret-of-32-characters-or-more";
const KEYS = JSON.stringify({ keys: [{ kty: "oct", k: Buffer.from(SECRET).toString("base64url"), alg: "HS256", use: "sig", kid: "local" }] });
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
function jwt(claims: object) {
  const now = Math.floor(Date.now() / 1000), head = `${b64({ alg: "HS256", typ: "JWT", kid: "local" })}.${b64({ iat: now, exp: now + 3600, ...claims })}`;
  return `${head}.${createHmac("sha256", SECRET).update(head).digest("base64url")}`;
}
const sign = (path: string) => createHmac("sha256", SECRET).update(path).digest("hex");
type User = { id: string; email: string; password: string };
export type Stack = { url: string; db: Pick<PGlite, "query">; files: Map<string, Buffer>; ai: { transcript: { start: number; end: number; text: string }[]; chat(prompt: string, schema: string): unknown; down: boolean };
  addUser(email: string, password: string): Promise<User>; token(user: string, clientId?: string): string; stop(): Promise<void> };

/** One number per word, so texts that share words are close to each other. */
function vector(text: string): number[] {
  const v = Array(1024).fill(0.001);
  for (const w of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) { let h = 7; for (const c of w) h = (h * 31 + c.codePointAt(0)!) % 1024; v[h] += 1; }
  return v;
}

export async function startStack(port = 0): Promise<Stack> {
  const db = await makeDb();
  await db.exec(`
    create role authenticator login noinherit; grant anon, authenticated, service_role to authenticator;
    grant usage on schema extensions to authenticated, service_role;`);
  const pg = new PGLiteSocketServer({ db, port: 0, host: "127.0.0.1", maxConnections: 5 } as any);
  await pg.start();
  const pgPort = (pg as any).server?.address()?.port ?? (pg as any).port;
  // PostgREST shares this one connection, so a query from outside waits until no request is in the middle of a transaction.
  let active = 0;
  const query = (async (...a: Parameters<PGlite["query"]>) => {
    while (active) await new Promise((r) => setTimeout(r, 5));
    return db.query(...a);
  }) as PGlite["query"];
  const users: User[] = [], files = new Map<string, Buffer>(), refresh = new Map<string, string>();
  const ai: Stack["ai"] = { transcript: [], chat: () => ({}), down: false };
  const token = (user: string, clientId?: string) => jwt({ iss: `${stack.url}/auth/v1`, sub: user, aud: "authenticated", role: "authenticated", email: users.find((u) => u.id === user)?.email, ...(clientId && { client_id: clientId }) });
  const addUser = async (email: string, password: string) => {
    const id = (await query<{ id: string }>("insert into auth.users (raw_user_meta_data) values ($1) returning id", [{ language: "en" }])).rows[0].id;
    const u = { id, email, password };
    users.push(u);
    return u;
  };
  const publicUser = (u: User) => ({ id: u.id, email: u.email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, identities: [{}], created_at: new Date().toISOString() });

  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*", "x-supabase-api-version": "2024-01-01" };
  let rest: ChildProcess, restUrl = "", fns: Record<string, { fetch(r: Request): Promise<Response> }> = {};
  const server = createServer(async (req, res) => {
    try { await handle(req, res); } catch (e) { console.error("stack:", e); res.writeHead(500, cors).end("{}"); }
  });
  async function handle(req: IncomingMessage, res: ServerResponse) {
    const parts: Buffer[] = [];
    for await (const c of req) parts.push(c as Buffer);
    const body = Buffer.concat(parts), url = new URL(req.url!, stack.url), path = url.pathname;
    const send = (status: number, v?: unknown) => res.writeHead(status, { ...cors, "content-type": "application/json" }).end(v === undefined ? undefined : JSON.stringify(v));
    if (req.method === "OPTIONS") return send(200);
    const json = () => JSON.parse(body.toString() || "{}");
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !["host", "connection", "content-length", "accept-encoding"].includes(k))) as Record<string, string>;
    const bearer = headers.authorization?.replace("Bearer ", "") ?? "", secret = headers.apikey === "sb_secret_local" || bearer === "sb_secret_local";
    const me = () => { try { return JSON.parse(Buffer.from(bearer.split(".")[1], "base64url").toString()); } catch { return null; } };

    if (path.startsWith("/rest/v1/")) {
      // Supabase's gateway turns its API keys into roles in the same way.
      if (secret) headers.authorization = `Bearer ${jwt({ role: "service_role" })}`;
      else if (!me()) delete headers.authorization;
      active++;
      const r = await fetch(restUrl + path.slice(8) + url.search, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method!) ? undefined : body }).finally(() => active--);
      if (!r.ok) console.log("rest", r.status, req.method, path + url.search, await r.clone().text());
      const h = Object.fromEntries([...r.headers].filter(([k]) => !["transfer-encoding", "content-length", "connection"].includes(k) && !k.startsWith("access-control")));
      return res.writeHead(r.status, { ...h, ...cors }).end(Buffer.from(await r.arrayBuffer()));
    }
    if (path === "/auth/v1/token") {
      const b = json(), u = b.refresh_token ? users.find((x) => x.id === refresh.get(b.refresh_token)) : users.find((x) => x.email === b.email && x.password === b.password);
      if (!u) return send(400, { code: "invalid_credentials", msg: "Invalid login credentials" });
      const again = randomUUID();
      refresh.set(again, u.id);
      return send(200, { access_token: token(u.id), token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: again, user: publicUser(u) });
    }
    if (path === "/auth/v1/signup") { const b = json(); return send(200, publicUser(await addUser(b.email, b.password))); }
    if (path === "/auth/v1/logout") return send(204);
    if (path === "/auth/v1/user") { const u = users.find((x) => x.id === me()?.sub); return u ? send(200, publicUser(u)) : send(401, {}); }
    if (path === "/auth/v1/.well-known/jwks.json") return send(200, { keys: [] });
    if (path.startsWith("/auth/v1/admin/users/") && secret) { await query("delete from auth.users where id = $1", [path.split("/").pop()]); return send(200, {}); }

    if (path.startsWith("/storage/v1/object/")) {
      const mine = (p: string) => secret || p.split("/")[0] === me()?.sub;
      if (path === "/storage/v1/object/list/audio") {
        const { prefix, search = "" } = json(), folder = prefix ? `${prefix.replace(/\/$/, "")}/` : "";
        const names = new Set([...files.keys()].filter((f) => f.startsWith(folder) && mine(f)).map((f) => f.slice(folder.length).split("/")[0]).filter((n) => n.includes(search)));
        return send(200, [...names].map((name) => ({ name, id: name })));
      }
      if (req.method === "DELETE") { const gone = json().prefixes.filter((p: string) => mine(p) && files.delete(p)); return send(200, gone.map((name: string) => ({ name }))); }
      const signed = /^\/storage\/v1\/object\/sign\/audio\/(.+)$/.exec(path)?.[1];
      if (signed && req.method === "GET") { // the address itself carries the permission
        const p = decodeURIComponent(signed);
        if (url.searchParams.get("token") !== sign(p) || !files.has(p)) return send(400, { error: "InvalidJWT" });
        const all = files.get(p)!, from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? "")?.[1] ?? 0);
        return res.writeHead(206, { ...cors, "content-type": "audio/wav", "accept-ranges": "bytes", "content-range": `bytes ${from}-${all.length - 1}/${all.length}` }).end(all.subarray(from));
      }
      if (signed) { const p = decodeURIComponent(signed); return mine(p) && files.has(p) ? send(200, { signedURL: `/object/sign/audio/${signed}?token=${sign(p)}` }) : send(400, { error: "not_found" }); }
      const p = decodeURIComponent(path.replace("/storage/v1/object/", "").replace(/^(authenticated\/)?audio\//, ""));
      if (!mine(p)) return send(400, { error: "Unauthorized" });
      if (req.method === "POST") { if (files.has(p)) return send(400, { statusCode: "409", error: "Duplicate" }); files.set(p, body); return send(200, { Key: `audio/${p}` }); }
      return files.has(p) ? res.writeHead(200, cors).end(files.get(p)) : send(400, { statusCode: "404", error: "not_found" });
    }
    const fn = /^\/functions\/v1\/([\w-]+)/.exec(path)?.[1];
    if (fn && fns[fn]) {
      const r = await fns[fn].fetch(new Request(url, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method!) ? undefined : body }));
      if (!r.ok) console.log("function", fn, r.status, await r.clone().text());
      return res.writeHead(r.status, { ...Object.fromEntries(r.headers), ...cors }).end(Buffer.from(await r.arrayBuffer()));
    }
    if (path.startsWith("/ai/")) {
      if (ai.down) return send(503, {});
      if (path.endsWith("/audio/transcriptions")) return send(200, { language: "en", duration: 60, text: ai.transcript.map((s) => s.text).join(" "), segments: ai.transcript });
      if (path.endsWith("/embeddings")) return send(200, { data: [json().input].flat().map((t: string, index: number) => ({ index, embedding: vector(t) })) });
      const b = json();
      return send(200, { choices: [{ finish_reason: "stop", message: { content: JSON.stringify(ai.chat(b.messages.map((m: any) => m.content).join("\n"), b.response_format?.json_schema?.name ?? "")) } }] });
    }
    send(404, { message: `no ${path}` });
  }
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  const stack: Stack = { url: `http://127.0.0.1:${(server.address() as any).port}`, db: { query }, files, ai, addUser, token,
    async stop() { rest?.kill(); server.closeAllConnections(); server.close(); await pg.stop(); await db.close(); } };

  const restPort = 20000 + Math.floor(Math.random() * 20000);
  restUrl = `http://127.0.0.1:${restPort}`;
  rest = spawn(process.env.POSTGREST ?? "postgrest", [], { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env,
    PGRST_DB_URI: `postgres://authenticator:x@127.0.0.1:${pgPort}/postgres?sslmode=disable`, PGRST_DB_SCHEMAS: "public", PGRST_DB_ANON_ROLE: "anon", PGRST_DB_EXTRA_SEARCH_PATH: "public,extensions",
    PGRST_JWT_SECRET: KEYS, PGRST_DB_POOL: "1", PGRST_DB_CHANNEL_ENABLED: "false", PGRST_DB_MAX_ROWS: "1000", PGRST_DB_PREPARED_STATEMENTS: "false", PGRST_SERVER_HOST: "127.0.0.1", PGRST_SERVER_PORT: String(restPort) } });
  let log = "";
  rest.stderr!.on("data", (d) => { log += d; });
  for (let i = 0; ; i++) {
    const r = await fetch(`${restUrl}/`).catch(() => null);
    if (r?.ok) break;
    if (i > 60) { await stack.stop(); throw new Error(`PostgREST did not start: ${log.slice(-1500)}`); }
    await new Promise((r) => setTimeout(r, 250));
  }
  Object.assign(process.env, {
    SUPABASE_URL: stack.url, SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: "sb_publishable_local" }), SUPABASE_SECRET_KEYS: JSON.stringify({ default: "sb_secret_local" }),
    SUPABASE_JWKS: KEYS, SUPABASE_FUNCTION_SLUG: "mcp",
    AI_ORDER: "local", LOCAL_AI_URL: `${stack.url}/ai`, LOCAL_AI_TOKEN: "x", LOCAL_CHAT_MODEL: "x",
  });
  fns = Object.fromEntries(await Promise.all(["mcp", "ask", "transcribe", "analyze", "embed", "delete-account", "instinct"].map(async (n) => [n, (await import(`../functions/${n}/index.ts`)).default])));
  return stack;
}
