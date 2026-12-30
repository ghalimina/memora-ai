// Tries to break the access rules: another user, another workspace, and an AI assistant's token.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, as, addUser, addSession } from "./db.ts";

const CONTENT = ["sessions", "segments", "chunks", "summaries", "decisions", "tasks"];
const APP_ONLY = ["profiles", "workspace_members", "consents", "session_chunks", "suggestions", "chat_messages", "mcp_grants", "usage_daily", "audit_log"];
let db: PGlite, a: any, b: any, work: any, home: any, other: any;
const count = async (who: any, table: string, where = "true") => (await as(db, who, `select 1 from ${table} where ${where}`)).length;

before(async () => {
  db = await makeDb();
  a = await addUser(db); b = await addUser(db);
  work = await addSession(db, a.business, a.user, "budget is fifty thousand");
  home = await addSession(db, a.personal, a.user, "doctor visit");
  other = await addSession(db, b.business, b.user, "rival secret");
  for (const u of [a, b]) {
    await as(db, u, "insert into consents (kind, policy_version) values ('processing', '1')");
    await db.query("insert into chat_messages (workspace_id, user_id, role, content) values ($1, $2, 'user', 'q')", [u.business, u.user]);
    await db.query("insert into usage_daily values ($1, '2026-12-29', 1, 1)", [u.user]);
    await db.query("insert into audit_log (user_id, action) values ($1, 'search')", [u.user]);
  }
  await db.query("insert into suggestions (workspace_id, kind, decision_id) select workspace_id, 'decision_without_follow_up', id from decisions");
  await as(db, a, "insert into mcp_grants (client_id, workspace_id, client_name) values ('claude', $1, 'Claude')", [a.business]);
});

test("every table has row security, and visitors reach none of them", async () => {
  const t = (await db.query<any>("select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'")).rows;
  assert.deepEqual(t.filter((x) => !x.relrowsecurity), []);
  assert.deepEqual(t.map((x) => x.relname).sort(), [...CONTENT, ...APP_ONLY, "workspaces", "answer_cache", "instinct_links", "instinct_mail"].sort());
  for (const { relname } of t) await assert.rejects(as(db, "anon", `select * from ${relname}`), /permission denied/, relname);
});

test("a user sees all of their own data and none of another user's", async () => {
  for (const t of CONTENT) {
    assert.equal(await count(a, t), 2, t);
    assert.equal(await count(a, t, `workspace_id = '${b.business}'`), 0, t);
  }
  for (const t of APP_ONLY) assert.ok(await count(a, t) >= 1, t);
  for (const t of ["consents", "chat_messages", "usage_daily", "audit_log", "mcp_grants"]) assert.equal(await count(a, t, `user_id <> '${a.user}'`), 0, t);
  assert.equal(await count(a, "profiles"), 1);
  assert.equal(await count(a, "workspaces"), 2);
});

test("a user cannot write into another user's workspace", async () => {
  await assert.rejects(as(db, a, "insert into sessions (workspace_id, source) values ($1, 'upload')", [b.business]), /row-level security/);
  await assert.rejects(as(db, a, "insert into tasks (workspace_id, title) values ($1, 'x')", [b.business]), /row-level security/);
  await assert.rejects(as(db, a, "insert into mcp_grants (client_id, workspace_id) values ('claude', $1)", [b.business]), /row-level security/);
  await assert.rejects(as(db, a, "insert into workspace_members values ($1, $2, 'owner')", [b.business, a.user]), /permission denied/);
  assert.equal((await as(db, a, "delete from sessions where id = $1 returning id", [other.session])).length, 0);
  assert.equal((await as(db, a, "update tasks set title = 'x' where workspace_id = $1 returning id", [b.business])).length, 0);
});

test("a user cannot forge results or raise their own quota", async () => {
  await assert.rejects(as(db, a, "update sessions set status = 'ready'"), /permission denied/);
  await assert.rejects(as(db, a, "update sessions set workspace_id = $1", [b.business]), /permission denied/);
  await assert.rejects(as(db, a, "update usage_daily set audio_seconds = 0"), /permission denied/);
  await assert.rejects(as(db, a, "insert into tasks (workspace_id, session_id, title) values ($1, $2, 'x')", [a.business, work.session]), /permission denied/);
  await assert.rejects(as(db, a, "delete from audit_log"), /permission denied/);
});

test("content cannot point at a session in another workspace", async () => {
  await assert.rejects(db.query("insert into segments (session_id, workspace_id, chunk_index, ordinal, start_ms, end_ms, text) values ($1, $2, 1, 0, 0, 1, 'x')", [other.session, a.business]), /foreign key/);
});

test("an assistant reads the granted workspace only", async () => {
  const ai = { user: a.user, clientId: "claude" };
  for (const t of CONTENT) {
    assert.equal(await count(ai, t), 1, t);
    assert.equal(await count(ai, t, `workspace_id <> '${a.business}'`), 0, t);
  }
  assert.deepEqual((await as(db, ai, "select id from workspaces")).map((w) => w.id), [a.business]);
  for (const t of APP_ONLY) assert.equal(await count(ai, t), 0, t);
  for (const t of CONTENT) assert.equal(await count({ user: a.user, clientId: "unknown-app" }, t), 0, t);
  for (const t of CONTENT) assert.equal(await count({ user: b.user, clientId: "claude" }, t), 0, t);
});

test("an assistant cannot write anything, or grant itself access", async () => {
  const ai = { user: a.user, clientId: "claude" };
  for (const sql of [
    `insert into tasks (workspace_id, title) values ('${a.business}', 'x')`,
    `insert into sessions (workspace_id, source) values ('${a.business}', 'upload')`,
    `insert into workspaces (kind, name) values ('business', 'x')`,
    `insert into mcp_grants (client_id, workspace_id) values ('claude', '${a.personal}')`,
    `insert into consents (kind, policy_version) values ('processing', '1')`,
    `insert into storage.objects (bucket_id, name) values ('audio', '${a.user}/s/0.m4a')`,
  ]) await assert.rejects(as(db, ai, sql), /row-level security/, sql);
  for (const sql of [
    "update tasks set status = 'done' returning 1", "delete from tasks returning 1", "delete from sessions returning 1",
    "update segments set text = 'x' returning 1", "delete from decisions returning 1", "update mcp_grants set revoked_at = null returning 1",
    "update workspaces set name = 'x' returning 1", "delete from workspaces returning 1", "update profiles set display_name = 'x' returning 1",
  ]) assert.equal((await as(db, ai, sql)).length, 0, sql);
});

test("revoking stops an assistant at once", async () => {
  await as(db, a, "update mcp_grants set revoked_at = now()");
  for (const t of CONTENT) assert.equal(await count({ user: a.user, clientId: "claude" }, t), 0, t);
  await as(db, a, "update mcp_grants set revoked_at = null");
  assert.equal(await count({ user: a.user, clientId: "claude" }, "sessions"), 1);
});

test("search follows the same rules", async () => {
  const find = (who: any, q: string, ws: string | null = null) => as(db, who, "select content from search_memories($1, null, $2)", [q, ws]);
  assert.equal((await find(a, "budget")).length, 1);
  assert.equal((await find(a, "budget", a.personal)).length, 0);
  assert.equal((await find(a, "rival secret")).length, 0);
  assert.equal((await find({ user: a.user, clientId: "claude" }, "doctor")).length, 0);
  await assert.rejects(find("anon", "budget"), /permission denied/);
});

test("search handles Arabic spelling, the article, digits and meaning", async () => {
  const c = await addUser(db);
  await addSession(db, c.business, c.user, "أحمد هيبعت العرض للعميل يوم الخميس بـ ٥٠ ألف");
  await addSession(db, c.business, c.user, "كلام عن الكورة");
  const find = async (q: string) => (await as(db, c, "select content from search_memories($1)", [q])).map((r) => r.content);
  for (const q of ["احمد عليه إيه؟", "عرض", "العميل", "50", "\"الخميس\"", "ألف"]) {
    const r = await find(q);
    assert.equal(r.length, 1, q);
    assert.match(r[0], /أحمد/);
  }
  assert.deepEqual(await find("ميزانية"), []);
  assert.deepEqual(await find("' & | ! :*"), []);
  const vec = (i: number) => JSON.stringify(Array.from({ length: 1024 }, (_, k) => (k === i ? 1 : 0)));
  await db.query("update chunks set embedding = $1 where content like 'كلام%'", [vec(3)]);
  await db.query("update chunks set embedding = $1 where content like 'أحمد%'", [vec(7)]);
  const r = await as(db, c, "select content, similarity from search_memories('مباراة', $1::extensions.vector)", [vec(3)]);
  assert.match(r[0].content, /الكورة/);
  assert.equal(r[0].similarity, 1);
});

test("audio stays in each user's own folder", async () => {
  const add = (who: any, path: string) => as(db, who, "insert into storage.objects (bucket_id, name) values ('audio', $1)", [path]);
  await add(a, `${a.user}/${work.session}/0.m4a`);
  await assert.rejects(add(a, `${b.user}/x/0.m4a`), /row-level security/);
  assert.equal((await as(db, b, "select 1 from storage.objects")).length, 0);
  const chunk = (path: string) => as(db, a, "insert into session_chunks (session_id, workspace_id, chunk_index, path, ranges) values ($1, $2, 5, $3, '[]')", [work.session, a.business, path]);
  await assert.rejects(chunk(`${b.user}/${other.session}/0.m4a`), /row-level security/);
  await assert.rejects(chunk(`${a.user}/${work.session}/../../${b.user}/0.m4a`), /row-level security/);
  await chunk(`${a.user}/${work.session}/5.m4a`);
});

test("deleting an account removes everything it owned", async () => {
  const c = await addUser(db);
  await addSession(db, c.personal, c.user, "x");
  await db.query("delete from auth.users where id = $1", [c.user]);
  for (const t of CONTENT) assert.equal((await db.query(`select 1 from ${t} where workspace_id in ($1, $2)`, [c.personal, c.business])).rows.length, 0, t);
  assert.equal((await db.query("select 1 from workspaces where owner_id = $1", [c.user])).rows.length, 0);
});

test("the user sets exactly which workspaces an assistant reads", async () => {
  const u = await addUser(db), other = await addUser(db);
  const set = (who: any, ids: string[]) => as(db, who, "select set_ai_access('new-ai', 'New', $1)", [ids]);
  const active = async () => (await as(db, u, "select workspace_id as id from mcp_grants where client_id = 'new-ai' and revoked_at is null")).map((r) => r.id).sort();
  await set(u, [u.personal, u.business]);
  assert.deepEqual(await active(), [u.personal, u.business].sort());
  await set(u, [u.business]);
  assert.deepEqual(await active(), [u.business]);
  await set(u, [u.personal]);
  assert.deepEqual(await active(), [u.personal]);
  await assert.rejects(set(u, [u.personal, other.personal]), /not_found/);
  await assert.rejects(set({ user: u.user, clientId: "new-ai" }, [u.business]), /not_allowed/);
  await assert.rejects(set("anon", []), /permission denied/);
  assert.deepEqual(await active(), [u.personal]);
  await set(u, []);
  assert.deepEqual(await active(), []);
});

test("only the user can say who is speaking, and an assistant reads the names", async () => {
  const c = await addUser(db), s = await addSession(db, c.business, c.user, "I will send the photos"), ai = { user: c.user, clientId: "reader" };
  await as(db, c, "insert into mcp_grants (client_id, workspace_id, client_name) values ('reader', $1, 'Reader')", [c.business]);
  const ids = (await as(db, c, "select id from segments where session_id = $1", [s.session])).map((r) => r.id);
  const set = (who: any, n: number) => as(db, who, "select set_speakers($1, $2, $3)", [s.session, ids, ids.map(() => n)]);
  const now = async () => (await db.query<any>("select speaker from segments where id = $1", [ids[0]])).rows[0].speaker;
  await set(c, 2); assert.equal(await now(), 2);
  await set(ai, 3); await set(b, 3); assert.equal(await now(), 2, "an assistant and another user change nothing");
  await assert.rejects(set("anon", 3), /permission denied/);
  const read = async () => (await as(db, ai, "select fetch_session($1) as s", [s.session]))[0].s.transcript[0].speaker;
  assert.equal(await read(), "Speaker 2");
  await as(db, c, "update sessions set speaker_names = '{\"2\": \"Salma\"}' where id = $1", [s.session]);
  assert.equal(await read(), "Salma");
  assert.equal((await as(db, ai, "update sessions set speaker_names = '{}' returning 1")).length, 0);
});
