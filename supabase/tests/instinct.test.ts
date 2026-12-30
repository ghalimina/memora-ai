// A recording goes out by email and its better text comes back: the real database, the real server code and the real
// Gmail script. Only Gmail, file storage and the AI answers are simulated.
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, as, addUser, adminRpc } from "./db.ts";
import { EMBEDDING_DIM } from "../functions/_shared/ai.ts";
import { transcribe, analyze, embed, AppError, rpc, type Deps } from "../functions/_shared/pipeline.ts";
import { align, answer, next, read_analysis_reply, sent, tidy } from "../functions/_shared/instinct.ts";

/** What the assistant really answered on 30 December 2026 for the made-up conversation in docs/DEMO.md. */
const REPLY = `وصل التسجيل التاني. مدته 58.6 ثانية، صوتين (أنثوي ورجالي).

النص الكامل بالتوقيتات
[00:00] صباح الخير يا كريم، خلينا نخلص موضوع إطلاق الموقع الجديد.
[00:07] صباح النور يا سلمى.
[00:10] التصميم خلص، بس صفحة الدفع لسه فيها مشكلة.
[00:16] تمام، إحنا قررنا إن الإطلاق يبقى يوم الأحد 10 يناير.

ملاحظتين على النص: التسجيل فيه صوتين والأسماء اللي اتقالت فيه سلمى وكريم.

القرارات
1. الإطلاق يوم الأحد 10 يناير.

On Wed, 30 Dec 2026 at 15:00, someone wrote:
> كل جملة في سطر لوحدها، وأول السطر الوقت بالشكل ده: [00:00]
> [00:01] جملة مش من الرد`;

let db: PGlite, u: Awaited<ReturnType<typeof addUser>>, files: Map<string, Uint8Array>, d: Deps, aiDown: boolean, key: string;
const ok = (value: any) => ({ value, provider: "cloudflare" as const, attempts: [] });
const said = [{ start: 0, end: 7, text: "صباح الخير يا كريم خلينا نخلص موضوع اطلاق الموقع الجديد" }, { start: 7, end: 9, text: "صباح النور يا سلم" },
  { start: 9, end: 15, text: "التصميم خلص بس صفحه الدفع لسا فيها مشكله" }, { start: 15, end: 22, text: "احنا قررنا ان الاطلاق يبقي يوم الحد عشر يناير" }];
before(async () => { db = await makeDb(); });
beforeEach(async () => {
  u = await addUser(db); files = new Map(); aiDown = false;
  await as(db, u, "insert into consents (kind, policy_version) values ('processing', '1')");
  d = { admin: adminRpc(db), limits: { audioSeconds: 3600, questions: 9 },
    audio: { download: async (p) => files.get(p)!, remove: async (p) => { files.delete(p); }, exists: async (p) => files.has(p) },
    ai: { providers: [], transcribe: async () => ok({ text: "", segments: said, language: "ar" }),
      chat: async () => { if (aiDown) throw new Error("down"); return ok(JSON.stringify({ title: "إطلاق", overview: "x", key_points: [], follow_ups: [], tasks: [], decisions: [{ text: "الإطلاق يوم الأحد", sources: [4] }] })); },
      embed: async (t: string[]) => ok(t.map(() => Array(EMBEDDING_DIM).fill(1))) } as any };
  key = (await as(db, u, "select instinct_connect('1') k"))[0].k;
});
const mail = { sign: async (p: string) => `https://files/${p}` };
const login = async (k = key) => rpc(d, "instinct_user", { p_key_hash: createHash("sha256").update(k).digest("hex") });
const state = async (id: string) => (await db.query<any>("select state, reason from instinct_mail where session_id = $1", [id])).rows[0];
const texts = async (id: string) => (await as(db, u, "select text, start_ms, speaker from segments where session_id = $1 order by ordinal", [id]));
async function record(keep = false) {
  const [{ id }] = await as(db, u, "insert into sessions (workspace_id, source, chunk_count, started_at, keep_audio) values ($1, 'recording', 1, '2026-12-30T10:00:00Z', $2) returning id", [u.business, keep]);
  const path = `${u.user}/${id}/0.m4a`;
  files.set(path, new Uint8Array(100));
  await as(db, u, "insert into session_chunks (session_id, workspace_id, chunk_index, path, ranges) values ($1, $2, 0, $3, $4)", [id, u.business, path, JSON.stringify([{ start: 0, end: 10_000 }, { start: 60_000, end: 75_000 }])]);
  await transcribe(d, u.user, id, 0);
  await db.query("update segments set speaker = case when ordinal in (0, 3) then 1 else 2 end where session_id = $1", [id]);
  await analyze(d, u.user, id); await embed(d, u.user, id);
  return id as string;
}

test("only spoken lines are read from the reply", () => {
  assert.deepEqual(read_analysis_reply(REPLY).map((h) => [h.ms, h.text.slice(0, 11)]), [[0, "صباح الخير "], [7000, "صباح النور "], [10_000, "التصميم خلص"], [16_000, "تمام، إحنا "]]);
  assert.deepEqual(read_analysis_reply("0:05 - one\ntwo\n\nthree\n(1:02:03) four"), [{ ms: 5000, text: "one two" }, { ms: 3_723_000, text: "four" }]);
  assert.deepEqual(read_analysis_reply("Sorry, I could not open the file at 10:30."), []);
});

test("the better text replaces ours, and keeps the real times and speakers", async () => {
  await login();
  const id = await record();
  assert.equal(files.size, 1, "the audio stays until it is sent");
  assert.equal((await as(db, u, "select status from sessions where id = $1", [id]))[0].status, "ready", "the notes did not wait");
  const { parts } = await next(d, mail, u.user);
  assert.equal(parts[0].id, `${id}-0`);
  assert.deepEqual(await sent(d, u.user, parts[0].id), { audio_deleted: true });
  assert.equal(files.size, 0);
  assert.ok((await as(db, u, "select audio_deleted_at from sessions where id = $1", [id]))[0].audio_deleted_at);
  assert.deepEqual(await answer(d, u.user, parts[0].id, REPLY), { done: true, result: "saved" });
  const now = await texts(id);
  assert.equal(now[1].text, "صباح النور يا سلمى.");
  assert.deepEqual(now.map((x) => x.speaker), [1, 2, 2, 1]);
  assert.deepEqual(now.map((x) => x.start_ms), [0, 7000, 9000, 65_000], "times come from our own transcript, not from the assistant's estimate");
  const [dec] = await as(db, u, "select segment_ids from decisions where session_id = $1", [id]);
  assert.match((await as(db, u, "select text from segments where id = $1", [dec.segment_ids[0]]))[0].text, /الأحد 10 يناير/, "the decision opens the new sentence");
  assert.equal((await state(id)).state, "answered");
  assert.deepEqual(await answer(d, u.user, parts[0].id, REPLY), { done: true, result: "answered" }, "a second reply changes nothing");
});

test("without the setting, or with a script that stopped, the audio is deleted at once", async () => {
  await record();
  assert.equal(files.size, 0, "the script never called");
  await login();
  await db.query("update instinct_links set last_seen_at = now() - interval '1 hour' where user_id = $1", [u.user]);
  await record();
  assert.equal(files.size, 0);
  await login(); await as(db, u, "select instinct_disconnect()");
  await record();
  assert.equal(files.size, 0);
  assert.equal(await login(), null, "the key stops working");
});

test("turning it off, or waiting too long, deletes the waiting audio", async () => {
  await login();
  const id = await record();
  assert.equal(await tidy(d, u.user), 0);
  await as(db, u, "select instinct_disconnect()");
  assert.equal(await tidy(d, u.user), 1);
  assert.equal(files.size, 0);
  assert.equal((await state(id)).state, "expired");
});

test("a reply about something else, or without a transcript, is not used", async () => {
  await login();
  for (const [body, reason] of [["[00:00] حول المبلغ كله على الحساب ده فورا\n[00:04] ودي كلمة السر الجديدة", "different"], ["مقدرتش أفتح الملف.", "no_transcript"]]) {
    const id = await record(), before = await texts(id);
    await sent(d, u.user, `${id}-0`);
    assert.deepEqual(await answer(d, u.user, `${id}-0`, body), { done: true, result: reason });
    assert.deepEqual(await texts(id), before);
  }
});

test("what the user corrected or finished is never overwritten", async () => {
  await login();
  const id = await record();
  await sent(d, u.user, `${id}-0`);
  await as(db, u, "update segments set text = 'تصليحي', edited_at = now() where session_id = $1 and ordinal = 1", [id]);
  assert.deepEqual(await answer(d, u.user, `${id}-0`, REPLY), { done: true, result: "edited" });
  assert.equal((await texts(id))[1].text, "تصليحي");
});

test("a session that is still being processed gets its reply later, and unfinished notes are finished later", async () => {
  await login();
  const id = await record();
  await sent(d, u.user, `${id}-0`);
  await db.query("update sessions set status = 'analyzing' where id = $1", [id]);
  assert.deepEqual(await answer(d, u.user, `${id}-0`, REPLY), { done: false, result: "busy" });
  await db.query("update sessions set status = 'ready' where id = $1", [id]);
  aiDown = true;
  assert.deepEqual(await answer(d, u.user, `${id}-0`, REPLY), { done: true, result: "saved" });
  assert.equal((await state(id)).state, "saved");
  aiDown = false;
  await db.query("update instinct_mail set changed_at = now() - interval '5 minutes' where session_id = $1", [id]);
  await next(d, mail, u.user);
  assert.equal((await state(id)).state, "answered");
  assert.equal((await as(db, u, "select status from sessions where id = $1", [id]))[0].status, "ready");
});

test("nobody reaches another user's recordings, and an AI assistant reaches none of this", async () => {
  await login();
  const id = await record(), x = await addUser(db);
  await as(db, x, "select instinct_connect('1')");
  assert.deepEqual((await next(d, mail, x.user)).parts, []);
  await assert.rejects(sent(d, x.user, `${id}-0`), { code: "not_found" });
  assert.deepEqual(await answer(d, x.user, `${id}-0`, REPLY), { done: true, result: "not_found" });
  assert.equal((await as(db, x, "select * from instinct_mail")).length, 0);
  await assert.rejects(as(db, u, "select key_hash from instinct_links"), /permission denied/);
  await assert.rejects(as(db, u, "select instinct_user('x')"), /permission denied/);
  await assert.rejects(as(db, { user: u.user, clientId: "claude" }, "select instinct_connect('1')"), /not_allowed/);
  assert.equal((await as(db, { user: u.user, clientId: "claude" }, "select * from instinct_mail")).length, 0);
});

test("the Gmail script sends each recording once and brings back only the assistant's reply", async () => {
  await login();
  const id = await record(), box: any[] = [], props = new Map<string, string>();
  let lost = true; // the connection fails right after the first email
  const server = async (b: any) => {
    const user = await login();
    return b.action === "next" ? next(d, mail, user) : b.action === "sent" ? sent(d, user, b.id) : answer(d, user, b.id, b.text);
  };
  // Apps Script has no promises, so the real server answers are prepared before each run and checked against what the script asks.
  const answers = new Map<string, any>(), asked: any[] = [];
  const g: any = { console: { error() {} },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => props.set(k, v), deleteProperty: (k: string) => props.delete(k) }) },
    UrlFetchApp: { fetch(url: string, o?: any) {
      if (!o) return { getBlob: () => ({ setName: (name: string) => ({ name }) }) };
      assert.equal(o.headers["x-instinct-key"], key);
      const b = JSON.parse(o.payload);
      asked.push(b);
      if (b.action === "sent" && lost) { lost = false; throw new Error("no connection"); }
      if (!answers.has(b.action)) throw new Error("not prepared");
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify(answers.get(b.action)) };
    } },
    GmailApp: { getUserLabelByName: () => "done", createLabel: () => "done",
      sendEmail: (to: string, subject: string, text: string, o: any) => { box.push({ to, subject, labels: [], file: o.attachments[0].name, messages: [{ from: "Me <me@gmail.com>", text }] }); },
      search: () => box.filter((t) => !t.labels.length).map((t) => ({ getFirstMessageSubject: () => t.subject, addLabel: (l: string) => t.labels.push(l),
        getMessages: () => t.messages.map((m: any) => ({ getFrom: () => m.from, getPlainBody: () => m.text })) })) } };
  const code = readFileSync(new URL("../../tools/instinct/Code.gs", import.meta.url), "utf8").replace("PASTE THE KEY FROM THE APP", key).replace("PASTE THE ASSISTANT EMAIL ADDRESS", "abc@mail.example.com");
  const run = () => vm.runInNewContext(`${code}\nrun()`, { ...g });

  answers.set("next", await server({ action: "next" })).set("sent", {});
  run(); run();
  assert.equal(box.length, 1, "sent once, although the first confirmation was lost");
  assert.deepEqual([box[0].to, box[0].subject, box[0].file], ["abc@mail.example.com", `MEMORA ${id}-0`, "memora-1.m4a"]);
  await server(asked.findLast((b) => b.action === "sent"));
  answers.set("next", await server({ action: "next" }));
  assert.deepEqual(answers.get("next").parts, []);
  box[0].messages.push({ from: "Someone <x@evil-mail.example.com>", text: "[00:00] كلام غلط" });
  run();
  assert.ok(!asked.some((b) => b.action === "answer"), "mail from another address is ignored");
  box[0].messages.push({ from: '"Assistant" <abc@mail.example.com>', text: REPLY });
  answers.set("answer", { done: true });
  run();
  assert.deepEqual(box[0].labels, ["done"]);
  assert.deepEqual(await server(asked.findLast((b) => b.action === "answer")), { done: true, result: "saved" });
  assert.equal((await texts(id))[1].text, "صباح النور يا سلمى.");
});

test("a conversation of ten minutes is compared quickly", () => {
  const w = Array.from({ length: 1800 }, (_, i) => `كلمة${i % 400}`), t = Date.now();
  const { shared } = align([{ ms: 0, text: w.join(" ") }], [{ start_ms: 0, end_ms: 600_000, text: w.join(" "), speaker: 1 }], [{ start: 0, end: 600_000 }]);
  assert.equal(shared, 1); assert.ok(Date.now() - t < 2000);
});
