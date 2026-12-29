import { test, before } from "node:test";
import assert from "node:assert/strict";
import type { PGlite } from "@electric-sql/pglite";
import { answerKey, cachedAnswer, normalizeQuestion } from "../functions/_shared/answer-cache.ts";
import { makeDb, addUser, addSession } from "./db.ts";

let A: string, B: string, user: string, db: PGlite;
const admin = {
  async rpc(name: string, args: Record<string, unknown>) {
    const keys = Object.keys(args);
    const sql = `select * from public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`;
    const r = await db.query(sql, keys.map((k) => k === "p_answer" ? JSON.stringify(args[k]) : args[k]));
    return { data: r.rows, error: null };
  },
};
let calls = 0;
const ask = (question: string, o: object = {}, during?: () => Promise<unknown>) =>
  cachedAnswer(admin, { workspaceId: A, question, localDate: "2026-12-29", language: "ar", historyLength: 0, ...o },
    async () => { calls++; await during?.(); return { text: `answer ${calls}` }; });

before(async () => {
  db = await makeDb();
  ({ user, business: A, personal: B } = await addUser(db));
});

test("spelling variants match, different questions do not", () => {
  assert.equal(normalizeQuestion("  أحمد  عليه إيه؟ "), normalizeQuestion("احمد عليه ايه"));
  assert.equal(normalizeQuestion("اتفقنا على ٥٠ ألف؟"), normalizeQuestion("اتفقنا علي 50 الف"));
  assert.notEqual(normalizeQuestion("اتفقنا على 50"), normalizeQuestion("متفقناش على 50"));
  assert.notEqual(normalizeQuestion("C++"), normalizeQuestion("C"));
});

test("a repeated question does not call the AI again", async () => {
  const first = await ask("أحمد عليه إيه؟");
  const second = await ask("احمد عليه ايه");
  assert.deepEqual([first.cached, second.cached, calls], [false, true, 1]);
  assert.deepEqual(second.answer, first.answer);
});

test("another workspace, day or language, and follow-ups, are not served from it", async () => {
  for (const o of [{ workspaceId: B }, { localDate: "2026-12-30" }, { language: "en" }, { historyLength: 2 }]) {
    assert.equal((await ask("احمد عليه ايه", o)).cached, false, JSON.stringify(o));
  }
});

test("adding, editing or deleting content clears that workspace only", async () => {
  const { session } = await addSession(db, A, user, "x");
  for (const sql of [
    `insert into tasks (workspace_id, title) values ('${A}', 'x')`, `update tasks set status = 'done' where workspace_id = '${A}'`,
    `update segments set text = 'fixed' where session_id = '${session}'`,
    `insert into segments (session_id, workspace_id, chunk_index, ordinal, start_ms, end_ms, text) select '${session}', '${A}', 1, g, 0, 1, 'x' from generate_series(1, 500) g`,
    `delete from sessions where id = '${session}'`,
  ]) {
    await ask("سؤال"); await ask("سؤال", { workspaceId: B });
    assert.equal((await ask("سؤال")).cached, true);
    await db.exec(sql);
    assert.equal((await db.query(`select 1 from answer_cache where workspace_id = '${A}'`)).rows.length, 0, sql);
    assert.equal((await ask("سؤال", { workspaceId: B })).cached, true, sql);
  }
});

test("an answer computed while content was deleted is not saved", async () => {
  const { session } = await addSession(db, A, user, "secret");
  await ask("سباق", {}, () => db.exec(`delete from sessions where id = '${session}'`));
  assert.equal((await ask("سباق")).cached, false);
});

test("the app and AI assistants cannot read or write the cache", async () => {
  const key = await answerKey("سؤال", "2026-12-29", "ar");
  for (const role of ["anon", "authenticated"]) {
    await db.exec(`set role ${role}`);
    try {
      await assert.rejects(db.query("select * from answer_cache"), /permission denied/);
      await assert.rejects(db.query(`select * from get_cached_answer('${A}', '${key}')`), /permission denied/);
      await assert.rejects(db.query(`select save_cached_answer('${A}', 'k', 0, '{}')`), /permission denied/);
    } finally { await db.exec("reset role"); }
  }
});

test("deleting a workspace works and removes its answers", async () => {
  await addSession(db, B, user, "x");
  await ask("آخر", { workspaceId: B });
  await db.exec(`delete from workspaces where id = '${B}'`);
  assert.equal((await db.query(`select 1 from answer_cache where workspace_id = '${B}'`)).rows.length, 0);
});
