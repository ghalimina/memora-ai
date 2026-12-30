// Audio to answer on the real database, with a scripted AI that can also misbehave.
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, as, addUser, adminRpc } from "./db.ts";
import { AllProvidersFailed, EMBEDDING_DIM } from "../functions/_shared/ai.ts";
import { readHeard, transcribe, analyze, embed, ask, type Deps } from "../functions/_shared/pipeline.ts";
import { isInvention, calendar, intents, isFollowUp, estimateSegments, notesLanguage, closeEnough, relativeDay, checkAnalysis, checkAnswer } from "../functions/_shared/evidence.ts";

let db: PGlite, u: Awaited<ReturnType<typeof addUser>>, files: Map<string, Uint8Array>, chat: (m: any[]) => unknown, said: any[], plainText: string, calls: any, broken: boolean, d: Deps;
const ok = (value: any) => ({ value, provider: "cloudflare" as const, attempts: [] });
/** Texts sharing a topic word get the same vector. */
const vec = (t: string) => Array.from({ length: EMBEDDING_DIM }, (_, i) => (i === (/ميزانية|budget/.test(t) ? 1 : /كورة/.test(t) ? 2 : 3) ? 1 : 0));

before(async () => { db = await makeDb(); });
beforeEach(async () => {
  u = await addUser(db);
  await as(db, u, "insert into consents (kind, policy_version) values ('processing', '1')");
  plainText = ""; files = new Map(); broken = false; calls = { chat: 0, transcribe: 0 };
  said = [{ start: 0, end: 4, text: "الميزانية خمسين ألف" }, { start: 4, end: 9, text: "أحمد هيبعت العرض يوم الخميس" }, { start: 9, end: 10, text: "ترجمة نانسي قنقر" }];
  const down = () => { throw new AllProvidersFailed("x", [{ provider: "cloudflare", reason: "HTTP 429", quota: true }]); };
  d = {
    admin: adminRpc(db), limits: { audioSeconds: 3600, questions: 3 },
    audio: {
      download: async (p) => files.get(p) ?? assert.fail("no file"), remove: async (p) => { files.delete(p); }, exists: async (p) => files.has(p),
    },
    ai: {
      providers: ["cloudflare"],
      transcribe: async () => { calls.transcribe++; if (broken) down(); return ok({ text: plainText, segments: said, language: "ar" }); },
      chat: async (m: any) => { calls.chat++; if (broken) down(); return ok(JSON.stringify(chat(m))); },
      embed: async (t: string[]) => { if (broken) down(); return ok(t.map(vec)); },
    } as any,
  };
});

const notes = { title: "العرض", overview: "نقاش العرض", key_points: [], follow_ups: [],
  decisions: [{ text: "الميزانية خمسين ألف", sources: [1] }, { text: "قرار مخترع", sources: [] }, { text: "مصدر وهمي", sources: [99] }],
  tasks: [{ text: "إرسال العرض", sources: [2], owner: "أحمد", due_on: "2026-12-31" }, { text: "معاد غلط", sources: [2], owner: null, due_on: "2026-02-31" }] };

async function record(ws = u.business, chunks = [[{ start: 0, end: 5000 }, { start: 65_000, end: 75_000 }]]) {
  const [{ id }] = await as(db, u, "insert into sessions (workspace_id, source, chunk_count, started_at) values ($1, 'recording', $2, '2026-12-29T10:00:00Z') returning id", [ws, chunks.length]);
  for (const [i, r] of chunks.entries()) {
    const path = `${u.user}/${id}/${i}.m4a`;
    files.set(path, new Uint8Array(100));
    await as(db, u, "insert into session_chunks (session_id, workspace_id, chunk_index, path, ranges) values ($1, $2, $3, $4, $5)", [id, ws, i, path, JSON.stringify(r)]);
  }
  return id as string;
}
async function process(id: string) {
  chat = () => notes;
  await transcribe(d, u.user, id, 0); await analyze(d, u.user, id); await embed(d, u.user, id);
}
const status = async (id: string) => (await as(db, u, "select status, failed_step, audio_deleted_at from sessions where id = $1", [id]))[0];
const q = (question: string, o: object = {}) => ask(d, u.user, { workspaceId: u.business, question, localDate: "2026-12-29", language: "ar", history: [], ...o });

test("a recording becomes a transcript, notes and an index, and the audio is gone", async () => {
  const id = await record();
  assert.deepEqual(await transcribe(d, u.user, id, 0).then((r) => r), { state: "done", audio_deleted: true });
  assert.equal(files.size, 0);
  assert.ok((await status(id)).audio_deleted_at);
  const seg = await as(db, u, "select text, start_ms, end_ms from segments where session_id = $1 order by ordinal", [id]);
  assert.deepEqual(seg.map((s) => s.text), ["الميزانية خمسين ألف", "أحمد هيبعت العرض يوم الخميس"], "the invented line is dropped");
  assert.deepEqual([seg[1].start_ms, seg[1].end_ms], [4000, 69_000], "times are those of the original recording");
  chat = () => notes;
  await analyze(d, u.user, id);
  assert.deepEqual((await as(db, u, "select text from decisions where session_id = $1", [id])).map((x) => x.text), ["الميزانية خمسين ألف"], "decisions without a real source are dropped");
  const tasks = await as(db, u, "select title, owner_name, due_on::text from tasks where session_id = $1 order by title", [id]);
  assert.deepEqual(tasks, [{ title: "إرسال العرض", owner_name: "أحمد", due_on: "2026-12-31" }, { title: "معاد غلط", owner_name: null, due_on: null }]);
  await embed(d, u.user, id);
  assert.equal((await status(id)).status, "ready");
});

test("a long conversation gets notes from its start to its end", async () => {
  said = Array.from({ length: 600 }, (_, i) => ({ start: i, end: i + 1, text: `sentence ${i} ${"word ".repeat(18)}` }));
  const id = await record(u.business, [[{ start: 0, end: 600_000 }]]);
  await transcribe(d, u.user, id, 0);
  let parts = 0;
  chat = (m) => {
    const first = /\[1\] (sentence \d+)/.exec(m.at(-1).content)?.[1];
    if (!first) return { title: "All", overview: "Whole" };
    parts++;
    return { title: "Part", overview: "Part", key_points: Array.from({ length: 6 }, (_, i) => ({ text: `${first} point ${i}`, sources: [1] })), decisions: [], follow_ups: [], tasks: [] };
  };
  await analyze(d, u.user, id);
  const { overview, key_points } = (await as(db, u, "select overview, key_points from summaries where session_id = $1", [id]))[0];
  assert.ok(parts > 5);
  assert.equal(overview, "Whole");
  assert.equal(new Set(key_points.map((k: any) => k.text.split(" point")[0])).size, parts, "every part has a key point");
  assert.ok(key_points.length <= 20);
});

test("no consent, no processing", async () => {
  const id = await record();
  await db.query("delete from consents where user_id = $1", [u.user]);
  await assert.rejects(transcribe(d, u.user, id, 0), { code: "consent_required" });
  assert.equal(calls.transcribe, 0);
});

test("another user cannot process or ask about someone's workspace", async () => {
  const id = await record(); await process(id);
  const x = await addUser(db);
  for (const f of [() => transcribe(d, x.user, id, 0), () => analyze(d, x.user, id), () => embed(d, x.user, id),
    () => ask(d, x.user, { workspaceId: u.business, question: "الميزانية كام", localDate: "2026-12-29", language: "ar", history: [] })]) await assert.rejects(f(), { code: "not_found" });
});

test("when the free allowance runs out, the audio is kept, the session waits, and it can continue later", async () => {
  const id = await record();
  broken = true;
  await assert.rejects(transcribe(d, u.user, id, 0), { code: "quota_reached" });
  assert.equal(files.size, 1);
  assert.equal((await status(id)).status, "quota_waiting");
  assert.equal((await as(db, u, "select audio_seconds from usage_daily"))[0].audio_seconds, 0, "failed work is not charged");
  broken = false;
  await process(id);
  assert.equal((await status(id)).status, "ready");
});

test("the user's own daily limit stops before the AI is called", async () => {
  d.limits.audioSeconds = 10;
  const id = await record();
  await assert.rejects(transcribe(d, u.user, id, 0), { code: "quota_reached" });
  assert.equal(calls.transcribe, 0);
});

test("the same part is not transcribed twice, and notes wait for every part", async () => {
  const id = await record(u.business, [[{ start: 0, end: 5000 }], [{ start: 5000, end: 9000 }]]);
  await transcribe(d, u.user, id, 0);
  assert.equal((await transcribe(d, u.user, id, 0)).state, "done");
  assert.equal(calls.transcribe, 1);
  assert.equal((await status(id)).audio_deleted_at, null, "one part still has audio");
  await assert.rejects(analyze(d, u.user, id), { code: "transcript_not_ready" });
});

test("a silent recording finishes without inventing anything", async () => {
  said = [{ start: 0, end: 3, text: "اشتركوا في القناة" }];
  const id = await record(); await process(id);
  assert.equal(calls.chat, 0);
  assert.equal((await status(id)).status, "ready");
});

test("text that comes without timed parts is kept, not lost with the audio", async () => {
  said = []; plainText = "The budget is fifty thousand. Ahmed sends the offer on Thursday.";
  const id = await record();
  await transcribe(d, u.user, id, 0);
  const seg = await as(db, u, "select text, start_ms, end_ms from segments where session_id = $1 order by ordinal", [id]);
  assert.deepEqual(seg.map((s) => s.text), ["The budget is fifty thousand.", "Ahmed sends the offer on Thursday."]);
  assert.equal(seg[0].start_ms, 0);
  assert.equal(seg[1].end_ms, 75_000, "the times cover the whole part");
});

test("a new topic is not answered from the last one, but a follow-up still knows it", async () => {
  await process(await record());
  let seen: any[] = [];
  chat = (m) => { seen = m; return { found: true, statements: [{ text: "x", sources: [1] }], suggestion: null }; };
  const history = [{ role: "user", content: "الميزانية كام؟" }, { role: "assistant", content: "خمسين ألف" }], before = calls.chat;
  assert.equal((await q("مين كسب ماتش كورة امبارح", { history })).grounded, false);
  assert.equal(calls.chat, before, "the AI is not called");
  assert.equal((await q("وامتى؟", { history })).grounded, true);
  assert.equal(seen.length, 4, "the AI gets the earlier messages");
});

test("a repeated question is free even in the middle of a chat", async () => {
  await process(await record());
  chat = () => ({ found: true, statements: [{ text: "x", sources: [1] }], suggestion: null });
  const history = [{ role: "user", content: "سؤال" }, { role: "assistant", content: "رد" }];
  assert.equal((await q("هي الميزانية كام", { history })).cached, false);
  assert.equal((await q("ميزانية المشروع كام", { history })).cached, false);
  assert.equal((await q("ميزانية المشروع كام", { history })).cached, true);
});

test("answers carry the original sentence, and repeats are free", async () => {
  await process(await record());
  chat = (m) => { const n = Number(/\[(\d+)\] الميزانية/.exec(m.at(-1).content)![1]); return { found: true, statements: [{ text: "الميزانية خمسين ألف", sources: [n] }], suggestion: null }; };
  const a = await q("الميزانية كام؟");
  assert.equal(a.grounded, true);
  assert.equal(a.statements[0].citations[0].quote, "الميزانية خمسين ألف");
  const before = calls.chat;
  assert.equal((await q("الميزانيه كام")).cached, true);
  assert.equal(calls.chat, before);
  assert.equal((await as(db, u, "select questions from usage_daily"))[0].questions, 1);
});

test("the AI gets the date where the conversation happened, not the date in UTC", async () => {
  const id = await record(); await process(id);
  const heading = async (zone: string) => {
    await db.query("update sessions set started_at = '2026-12-28T23:30:00Z', time_zone = $2 where id = $1", [id, zone]);
    let seen = "";
    chat = (m) => { seen = m.at(-1).content; return { found: false, statements: [], suggestion: null }; };
    await q("الميزانية كام؟");
    return /^## .*\((.+)\)$/m.exec(seen)![1];
  };
  assert.equal(await heading("Africa/Cairo"), "2026-12-29");
  assert.equal(await heading("Not/AZone"), "2026-12-28", "an unknown zone does not break the answer");
});

test("an answer with a made-up source, or none, is refused", async () => {
  await process(await record());
  for (const statements of [[{ text: "الميزانية مليون", sources: [999] }], [{ text: "الميزانية مليون", sources: [] }], []]) {
    chat = () => ({ found: true, statements, suggestion: "جرب كذا" });
    const a = await q(`الميزانية كام ${statements.length}${statements[0]?.sources.length}`);
    assert.deepEqual([a.grounded, a.statements, a.suggestion], [false, [], null]);
  }
});

test("when the AI says not found but gives the sentence, that sentence is checked on its own", async () => {
  await process(await record());
  const lines = (m: any) => Number(/\[(\d+)\] الميزانية/.exec(m.at(-1).content)![1]);
  let answers = true, source = 0, seen = "";
  chat = (m) => { if (m.at(-1).content.includes("<lines>")) { seen = m.at(-1).content; return { answers }; }
    return { found: false, statements: [{ text: "الميزانية خمسين ألف", sources: [source || lines(m)] }], suggestion: null }; };
  const yes = await q("الميزانية بقت كام");
  assert.deepEqual([yes.grounded, yes.statements.length], [true, 1]);
  assert.match(seen, /الميزانية بقت كام[\s\S]*<lines>\nالميزانية/);
  answers = false;
  assert.deepEqual((({ grounded, statements }) => [grounded, statements])(await q("الميزانية هتبقى كام")), [false, []]);
  answers = true; source = 999; const before = calls.chat;
  assert.deepEqual([(await q("الميزانية كانت كام")).grounded, calls.chat - before], [false, 1]);
});

test("an unrelated question, or the other workspace, never reaches the AI", async () => {
  await process(await record());
  const before = calls.chat;
  assert.equal((await q("نتيجة ماتش كورة")).grounded, false);
  assert.equal((await q("الميزانية كام", { workspaceId: u.personal })).grounded, false);
  assert.equal(calls.chat, before);
});

test("a failed question gives the allowance back", async () => {
  await process(await record());
  broken = true;
  await assert.rejects(q("الميزانية كام"), { code: "quota_reached" });
  assert.equal((await as(db, u, "select questions from usage_daily"))[0].questions, 0);
});

test("when only the search model is down, words still find the answer, and nothing found means try again", async () => {
  await process(await record());
  const real = d.ai.embed;
  d.ai.embed = (async () => { throw new AllProvidersFailed("embed", [{ provider: "cloudflare", reason: "HTTP 500", quota: false }]); }) as any;
  chat = (m) => ({ found: true, statements: [{ text: "الميزانية خمسين ألف", sources: [Number(/\[(\d+)\] الميزانية/.exec(m.at(-1).content)![1])] }], suggestion: null });
  assert.equal((await q("الميزانية كام")).grounded, true);
  await assert.rejects(q("نتيجة ماتش كورة"), { code: "ai_unavailable" });
  assert.equal((await as(db, u, "select questions from usage_daily"))[0].questions, 1, "the failed question was given back");
  d.ai.embed = real;
  assert.equal((await q("نتيجة ماتش كورة")).grounded, false, "the failure was not saved as an answer");
});

test("suggestions come from late tasks only while they are late", async () => {
  await process(await record());
  const list = async (day: string) => { await as(db, u, "select refresh_suggestions($1)", [day]); return (await as(db, u, "select kind from suggestions where status = 'new'")).length; };
  assert.equal(await list("2026-12-31"), 0);
  assert.equal(await list("2027-01-01"), 1);
  await as(db, u, "update tasks set status = 'done'");
  assert.equal(await list("2027-01-01"), 0);
  await assert.rejects(as(db, { user: u.user, clientId: "claude" }, "select refresh_suggestions('2027-01-01')"), /not_allowed/);
});

test("the code works out tomorrow, and finds the line that was quoted", () => {
  const at = "2026-12-30T22:30:00Z", zone = "Africa/Cairo"; // already the 31st in Cairo
  assert.equal(relativeDay("سلمى هتبعت العرض بكرة", at, zone), "2027-01-01");
  assert.equal(relativeDay("I will send it the day after tomorrow", at, zone), "2027-01-02");
  assert.equal(relativeDay("هخلصه النهارده", at, zone), "2026-12-31");
  for (const x of ["هبعته يوم الخميس مش بكرة", "today or tomorrow", "send it soon", "tomorrow at 5"]) assert.equal(relativeDay(x, at, zone), null, x);
  const task = (due_on: string | null) => checkAnalysis({ tasks: [{ text: "إرسال العرض", sources: [1], owner: "سلمى", due_on }] }, [{ id: "a", start_ms: 0, text: "سلمى هتبعت العرض بكرة" }] as any, at, zone).tasks[0].due_on;
  assert.equal(task("2027-01-04"), "2027-01-01", "a wrong day is corrected");
  assert.equal(task(null), null, "a day is never added");
  const lines = ["صباح الخير يا كريم", "إحنا قررنا إن الإطلاق يوم الأحد"].map((quote, i) => ({ segment_id: String(i), quote })) as any;
  const cited = (text: string, sources = [1]) => checkAnswer({ found: true, statements: [{ text, sources }] }, lines).statements[0].citations.map((c) => c.segment_id);
  assert.deepEqual(cited("احنا قررنا ان الاطلاق يوم الأحد."), ["1"]);
  assert.deepEqual(cited("الإطلاق يوم الأحد"), ["0"], "only a full quote moves the source");
  assert.deepEqual(cited("إحنا قررنا إن الإطلاق يوم الأحد", [1, 2]), ["1"], "a line that adds nothing is dropped");
  assert.deepEqual(cited("كريم قال صباح الخير، وإحنا قررنا إن الإطلاق يوم الأحد", [1, 2]), ["0", "1"], "a line that adds something stays");
  lines.push({ segment_id: "2", quote: "والميزانية خمسين ألف جنيه" });
  assert.deepEqual(cited("الميزانية خمسين ألف جنيه", [1, 3]), ["2"], "a leading and does not hide the quote");
});

test("small helpers", () => {
  assert.match(notesLanguage([{ text: "الميزانية خمسين ألف والـ deadline يوم الخميس" }]), /^Arabic/);
  assert.match(notesLanguage([{ text: "We agreed on the budget with أحمد today" }]), /not Arabic/);
  for (const x of ["and when?", "when?", "who will send it", "what about the design team", "وامتى؟", "طب مين المسؤول عن العقد", "مين اللي هيبعته لأحمد"]) assert.ok(isFollowUp(x), x);
  for (const x of ["who won football", "what is the project budget", "ميزانية المشروع كام", "وقت الاجتماع الجاي امتى"]) assert.ok(!isFollowUp(x), x);
  assert.deepEqual(estimateSegments("", 10), []);
  assert.equal(estimateSegments("كلمة ".repeat(300), 60).map((s) => s.text).join(" "), "كلمة ".repeat(300).trim());
  assert.ok(isInvention("ترجمة نانسي قنقر.") && isInvention("اشتركوا في القناة") && isInvention("Thanks for watching!") && isInvention("المترجم للقناة"));
  assert.ok(!isInvention("شكرا يا أحمد") && !isInvention("هنشترك في القناة دي مع العميل"));
  assert.match(calendar("2026-12-29T23:30:00Z", "Africa/Cairo"), /^2026-12-30 Wednesday الأربعاء \(day/);
  assert.deepEqual(intents("إيه المهام المطلوبة؟").tasks, true);
  assert.deepEqual(intents("budget"), { tasks: false, decisions: false, latest: false });
});

test("a question in one language finds what was said in the other, but not an unrelated topic", () => {
  assert.ok(closeEnough("How did the Lotus budget change?", "الميزانية هتبقى خمسة وستين ألف جنيه", 0.42));
  assert.ok(closeEnough("الموقع هينزل امتى؟", "The first version goes live in January.", 0.42));
  assert.ok(!closeEnough("How did the Lotus budget change?", "The delivery fee is wrong.", 0.42));
  assert.ok(!closeEnough("Who won the match?", "الميزانية هتبقى خمسة وستين ألف جنيه", 0.3));
});

test("text made on the phone is saved without any audio, and a bad one is refused", async () => {
  const id = await record();
  files.clear(); // the phone never sent it
  const heard = readHeard({ text: "الميزانية خمسين ألف. تمام", words: [{ start: 0, end: 1, word: "الميزانية" }, { start: 1, end: 2, word: "خمسين" }, { start: 2, end: 3, word: "ألف." }, { start: 6, end: 7, word: "تمام" }] });
  assert.deepEqual(await transcribe(d, u.user, id, 0, heard), { state: "done", audio_deleted: true });
  assert.equal(calls.transcribe, 0);
  assert.deepEqual(await as(db, u, "select start_ms, end_ms, text from segments where session_id = $1 order by ordinal", [id]),
    [{ start_ms: 0, end_ms: 3000, text: "الميزانية خمسين ألف." }, { start_ms: 66_000, end_ms: 67_000, text: "تمام" }], "times are those of the recording");
  assert.equal((await transcribe(d, u.user, id, 0, heard)).state, "done");
  const quiet = await record();
  assert.equal((await transcribe(d, u.user, quiet, 0, readHeard({ text: "", words: [] }))).state, "done", "silence is an answer too");
  assert.equal(readHeard(undefined), undefined);
  const x = await addUser(db);
  await as(db, x, "insert into consents (kind, policy_version) values ('processing', '1')");
  await assert.rejects(transcribe(d, x.user, await record(), 0, heard), "another person's session");
  for (const bad of [{}, "x", { text: "a", words: "b" }, { text: "a", words: [{ start: 2, end: 1, word: "a" }] }, { text: "a", words: [{ start: -1, end: 1, word: "a" }] }, { text: "a".repeat(20_001), words: [] }, { text: "", words: Array(5001).fill({ start: 0, end: 1, word: "a" }) }])
    assert.throws(() => readHeard(bad), { code: "bad_request" });
});
