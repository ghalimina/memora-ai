// Calls the real Edge Functions with signed tokens and a real MCP client. A small server stands in for
// Supabase's REST API and runs each call on the in-memory database with that caller's rights.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { generateKeyPairSync, sign } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { makeDb, as, addUser, addSession, adminRpc } from "./db.ts";

let db: PGlite, api: Server, base: string, a: any, work: any, home: any, fns: Record<string, { fetch(r: Request): Promise<Response> }>;
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const b64 = (v: unknown) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
function token(user: string, clientId?: string, key = privateKey, life = 3600) {
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64({ alg: "ES256", typ: "JWT", kid: "k1" })}.${b64({ iss: `${base}/auth/v1`, sub: user, aud: "authenticated", role: "authenticated", iat: now, exp: now + life, ...(clientId && { client_id: clientId }) })}`;
  return `${head}.${sign("sha256", Buffer.from(head), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

before(async () => {
  db = await makeDb();
  api = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on("data", (c) => parts.push(c)).on("end", async () => {
      const send = (s: number, v: unknown) => res.writeHead(s, { "content-type": "application/json" }).end(JSON.stringify(v));
      const name = /^\/rest\/v1\/rpc\/(\w+)/.exec(req.url!)?.[1];
      if (!name) return send(404, { message: "not here" });
      const args = JSON.parse(Buffer.concat(parts).toString() || "{}");
      const bearer = req.headers.authorization?.replace("Bearer ", "") ?? "";
      if (req.headers.apikey === "sb_secret_test") {
        const r = await adminRpc(db).rpc(name, args);
        return r.error ? send(400, r.error) : send(200, r.data);
      }
      const c = JSON.parse(Buffer.from(bearer.split(".")[1], "base64url").toString());
      try {
        const set = (await db.query<any>("select proretset from pg_proc where proname = $1", [name])).rows[0]?.proretset;
        const keys = Object.keys(args);
        const rows = await as(db, { user: c.sub, clientId: c.client_id }, `select ${set ? "*" : "x"} from ${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) x`, keys.map((k) => args[k]));
        send(200, set ? rows : rows[0].x);
      } catch (e) { send(400, { message: (e as Error).message }); }
    });
  });
  await new Promise<void>((r) => api.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(api.address() as any).port}`;
  Object.assign(process.env, {
    SUPABASE_URL: base, SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: "sb_publishable_test" }), SUPABASE_SECRET_KEYS: JSON.stringify({ default: "sb_secret_test" }),
    SUPABASE_JWKS: JSON.stringify({ keys: [{ ...publicKey.export({ format: "jwk" }), alg: "ES256", use: "sig", kid: "k1" }] }), SUPABASE_FUNCTION_SLUG: "mcp", AI_ORDER: "local", LOCAL_AI_URL: "", LOCAL_AI_TOKEN: "",
  });
  fns = Object.fromEntries(await Promise.all(["mcp", "ask", "transcribe", "analyze", "embed", "delete-account", "instinct"].map(async (n) => [n, (await import(`../functions/${n}/index.ts`)).default])));
  a = await addUser(db);
  work = await addSession(db, a.business, a.user, "Ahmed sends the offer, budget fifty thousand");
  home = await addSession(db, a.personal, a.user, "doctor visit budget");
  await as(db, a, "insert into mcp_grants (client_id, workspace_id, client_name) values ('claude', $1, 'Claude')", [a.business]);
});
after(() => { api.closeAllConnections(); api.close(); });

const MCP = "https://demo.supabase.co/functions/v1/mcp";
async function connect(clientId = "claude") {
  const client = new Client({ name: "judge", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(MCP), {
    requestInit: { headers: { authorization: `Bearer ${token(a.user, clientId)}` } }, fetch: (u, i) => fns.mcp.fetch(new Request(u, i)),
  }));
  return client;
}
const call = async (c: Client, name: string, args = {}) => {
  const r: any = await c.callTool({ name, arguments: args });
  return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text);
};
const post = (fn: string, t: string | null, body: unknown = {}) => fns[fn].fetch(new Request(`https://demo.supabase.co/functions/v1/${fn}`, {
  method: "POST", headers: { "content-type": "application/json", ...(t && { authorization: `Bearer ${t}` }) }, body: JSON.stringify(body) }));

test("without sign-in, MCP answers 401 and says where to sign in", async () => {
  const r = await post("mcp", null, { jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.equal(r.status, 401);
  const url = /resource_metadata="([^"]+)"/.exec(r.headers.get("www-authenticate")!)![1];
  assert.match(url, /\/functions\/v1\/mcp\/oauth-protected-resource$/);
  const meta: any = await (await fns.mcp.fetch(new Request(url))).json();
  assert.match(meta.resource, /\/functions\/v1\/mcp$/);
  assert.match(meta.authorization_servers[0], /\/auth\/v1$/);
});

test("forged and expired tokens are refused everywhere", async () => {
  const other = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
  for (const fn of Object.keys(fns)) for (const t of [null, "x.y.z", token(a.user, "claude", other), token(a.user, "claude", privateKey, -3600)]) assert.equal((await post(fn, t)).status, 401, fn);
});

test("an assistant's token works on MCP only, and the app's token does not work on MCP", async () => {
  for (const fn of ["ask", "transcribe", "analyze", "embed", "delete-account"]) assert.equal((await post(fn, token(a.user, "claude"), { confirm: "DELETE" })).status, 403, fn);
  assert.equal((await post("mcp", token(a.user), { jsonrpc: "2.0", id: 1, method: "tools/list" })).status, 403);
  assert.equal((await db.query("select 1 from auth.users where id = $1", [a.user])).rows.length, 1);
});

test("a real MCP client sees four read-only tools", async () => {
  const { tools } = await (await connect()).listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ["fetch", "search", "summary_search", "todo_search"]);
  for (const t of tools) assert.equal(t.annotations?.readOnlyHint, true);
});

test("the four tools return the shared workspace and never the other one", async () => {
  const c = await connect();
  const s = await call(c, "search", { query: "budget" });
  assert.deepEqual(s.results.map((r: any) => [r.session_id, r.workspace]), [[work.session, "Acme"]]);
  assert.equal((await call(c, "summary_search")).results.length, 1);
  assert.equal((await call(c, "summary_search", { query: "offer" })).results[0].session_id, work.session);
  const t = await call(c, "todo_search");
  assert.equal(t.results.length, 1);
  assert.match(t.results[0].quote, /offer/);
  assert.match((await call(c, "fetch", { session_id: work.session })).transcript, /\[00:00:00\] Ahmed/);
  assert.match((await call(c, "fetch", { session_id: home.session })).error, /No session/);
  assert.match((await call(c, "search", { query: "budget", workspace: "personal" })).error, /No shared workspace/);
  assert.match((await call(c, "search", { query: "zebra" })).note, /Nothing found/);
});

test("assistants get the local date of a conversation from every tool", async () => {
  await db.query("update sessions set started_at = '2026-12-28T23:30:00Z', time_zone = 'Africa/Cairo' where id = $1", [work.session]);
  const c = await connect(), rows = await Promise.all([call(c, "search", { query: "budget" }), call(c, "summary_search"), call(c, "todo_search")]);
  assert.deepEqual([...rows.map((r) => r.results[0].date), (await call(c, "fetch", { session_id: work.session })).date], Array(4).fill("2026-12-29 01:30"));
  for (const tool of ["search", "summary_search"]) {
    const on = async (day: string) => (await call(c, tool, { query: "budget", date_from: day, date_to: day })).results.length;
    assert.deepEqual([await on("2026-12-28"), await on("2026-12-29"), await on("2026-12-30")], [0, 1, 0], `${tool} filters by the same local date`);
  }
  await db.query("update sessions set time_zone = 'Not/AZone' where id = $1", [work.session]);
  assert.equal((await call(c, "search", { query: "budget", date_from: "2026-12-28", date_to: "2026-12-28" })).results.length, 1, "an unknown zone counts as UTC");
});

test("a long transcript comes in pages with nothing missing", async () => {
  await db.query("insert into segments (session_id, workspace_id, chunk_index, ordinal, start_ms, end_ms, text) select $1, $2, 1, g, g * 1000, g * 1000, 'line' || g || repeat(' word', 20) from generate_series(1, 700) g", [work.session, a.business]);
  const c = await connect();
  const first = await call(c, "fetch", { session_id: work.session });
  assert.ok(first.transcript_pages > 1);
  let all = "";
  for (let p = 1; p <= first.transcript_pages; p++) all += (await call(c, "fetch", { session_id: work.session, page: p })).transcript;
  assert.equal(all.match(/line\d+/g)!.length, 700);
});

test("every read is in the user's access log, and an unknown assistant gets nothing", async () => {
  await db.query("delete from audit_log");
  await call(await connect(), "fetch", { session_id: work.session });
  assert.deepEqual(await as(db, a, "select action, client_name, workspace_ids from audit_log"), [{ action: "fetch", client_name: "Claude", workspace_ids: [a.business] }]);
  assert.match((await call(await connect("someone-else"), "search", { query: "budget" })).error, /not shared any workspace/);
});

test("the app gets clear errors and never internal details", async () => {
  const t = token(a.user);
  assert.deepEqual(await (await post("ask", t, { question: "x" })).json(), { error: "bad_request" });
  const r = await post("analyze", t, { session_id: a.user });
  assert.deepEqual([r.status, await r.json()], [404, { error: "not_found" }]);
  assert.equal((await post("delete-account", t, {})).status, 400);
});

test("the email script needs its own key, and the app's part needs a signed-in user", async () => {
  const script = (key: string, body: unknown) => fns.instinct.fetch(new Request("https://demo.supabase.co/functions/v1/instinct", { method: "POST", headers: { "x-instinct-key": key }, body: JSON.stringify(body) }));
  assert.equal((await post("instinct", null)).status, 401);
  assert.equal((await script("wrong", { action: "next" })).status, 401);
  const [{ k }] = await as(db, a, "select instinct_connect('1') k");
  const r = await script(k, { action: "next" });
  assert.deepEqual([r.status, await r.json()], [200, { parts: [] }]);
  assert.equal((await script(k, { action: "sent", id: "../x" })).status, 400);
  assert.equal((await script(k, { action: "drop" })).status, 400);
  assert.deepEqual(await (await post("instinct", token(a.user))).json(), { removed: 0 });
  assert.equal((await post("instinct", token(a.user, "claude"))).status, 403);
});
