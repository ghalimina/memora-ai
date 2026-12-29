// Fills a demo account through the real pipeline, then asks the 30 questions and scores the answers in code.
//   node --env-file=.env evals/run.ts fill     (once)
//   node --env-file=.env evals/run.ts ask      (uses 30 of the account's daily questions)
// Needs SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY, DEMO_EMAIL, DEMO_PASSWORD. The account must exist.
import { writeFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import type { Answer } from "../supabase/functions/_shared/evidence.ts";
import { normalizeQuestion } from "../supabase/functions/_shared/answer-cache.ts";
import { POLICY_VERSION } from "../content/legal.mjs";
import { questions, sessions, WORKSPACE, type Kind, type Question } from "./demo.ts";

const need = (k: string) => process.env[k] || (() => { throw new Error(`${k} is missing`); })();
const url = need("SUPABASE_URL"), app = createClient(url, need("SUPABASE_PUBLISHABLE_KEY"), { auth: { persistSession: false } });
const ok = <T,>(r: { data: T; error: any }): T => { if (r.error) throw new Error(r.error.message ?? JSON.stringify(r.error)); return r.data; };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PAUSE = Number(process.env.EVAL_PAUSE_MS ?? 6500); // keeps under the free plans' limits per minute

async function call<T>(name: string, body: object): Promise<T> {
  for (let tries = 1; ; tries++) {
    const r = await app.functions.invoke(name, { body });
    if (!r.error) return r.data as T;
    const code = await (r.error as any).context?.json?.().then((x: any) => x.error, () => null) ?? r.error.message;
    if (tries === 3 || code === "quota_reached") throw new Error(`${name}: ${code}`);
    await wait(PAUSE * 3);
  }
}

const me = (ok(await app.auth.signInWithPassword({ email: need("DEMO_EMAIL"), password: need("DEMO_PASSWORD") }) as any) as any).user.id as string;
const spaces = async () => ok(await app.from("workspaces").select("id, name, kind")) as { id: string; name: string; kind: Kind }[];
const pick = (all: Awaited<ReturnType<typeof spaces>>, kind: Kind) => all.find((w) => w.kind === kind && (kind === "personal" || w.name === WORKSPACE))?.id;
/** The same id each time, so filling again continues instead of making copies. */
async function sessionId(workspace: string, key: string) {
  const h = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${workspace}/${key}`))).toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function fill() {
  const admin = createClient(url, need("SUPABASE_SECRET_KEY"), { auth: { persistSession: false } });
  if (!pick(await spaces(), "business")) ok(await app.from("workspaces").insert({ name: WORKSPACE, kind: "business" }));
  const all = await spaces();
  if (!(ok(await app.from("consents").select("id").eq("kind", "processing").limit(1)) as any[]).length) ok(await app.from("consents").insert({ kind: "processing", policy_version: POLICY_VERSION }));
  for (const s of sessions) {
    const workspace_id = pick(all, s.in)!, id = await sessionId(workspace_id, s.key);
    const had = (ok(await app.from("sessions").select("status").eq("id", id)) as { status: string }[])[0];
    if (had?.status === "ready") { console.log("ready   ", s.key); continue; }
    let at = 0;
    const segments = s.lines.map((text) => { const start_ms = at; at += 1200 + text.length * 65; return { start_ms, end_ms: at - 400, text }; });
    if (!had) {
      ok(await app.from("sessions").insert({ id, workspace_id, title: "", source: "upload", language: s.language, started_at: `${s.at}:00+02:00`, time_zone: "Africa/Cairo", duration_ms: at, chunk_count: 1, keep_audio: false }));
      ok(await app.from("session_chunks").insert({ session_id: id, workspace_id, chunk_index: 0, path: `${me}/${id}/0.m4a`, ranges: [{ start: 0, end: at }] }));
    }
    ok(await admin.rpc("save_transcript", { p_session: id, p_chunk: 0, p_segments: segments, p_language: s.language }));
    console.log("filled  ", s.key, await call("analyze", { session_id: id }), await call("embed", { session_id: id }));
    await wait(PAUSE);
  }
}

const plain = (s: string) => normalizeQuestion(s);
function score(q: Question, a: Answer, id: (key: string) => string, mine: Set<string>) {
  const said = plain(a.statements.map((s) => s.text).join(" ")), cited = new Set(a.statements.flatMap((s) => s.citations.map((c) => c.session_id)));
  if ([...cited].some((c) => !mine.has(c))) return "LEAK";
  if (!q.expect) return a.grounded ? "MADE UP" : "right";
  if (!a.grounded) return "missed";
  if (!q.expect.every((group) => group.some((x) => said.includes(plain(x))))) return "wrong";
  return q.from!.every((k) => cited.has(id(k))) ? "right" : "wrong source";
}

async function ask() {
  const all = await spaces(), ids = new Map<string, string>(), rows: string[] = [], counts: Record<string, { right: number; all: number }> = {}, bad: Record<string, number> = {};
  for (const s of sessions) ids.set(s.key, await sessionId(pick(all, s.in)!, s.key));
  for (const q of questions) {
    const a = await call<Answer & { cached: boolean }>("ask", { workspace_id: pick(all, q.in), question: q.q, local_date: "2026-12-29", language: /[\u0600-\u06FF]/.test(q.q) ? "ar" : "en", history: [] });
    const result = score(q, a, (k) => ids.get(k)!, new Set(sessions.filter((s) => s.in === q.in).map((s) => ids.get(s.key)!)));
    const c = counts[q.type] ??= { right: 0, all: 0 };
    c.all++;
    if (result === "right") c.right++; else bad[result] = (bad[result] ?? 0) + 1;
    const cell = (s: string) => s.replace(/\|/g, "/").replace(/\s+/g, " ");
    rows.push(`| ${result} | ${q.type} | ${q.in} | ${cell(q.q)} | ${a.grounded ? cell(a.statements.map((s) => s.text).join(" ")) : "(not found)"} |`);
    console.log(result.padEnd(12), q.q);
    if (!a.cached) await wait(PAUSE);
  }
  const right = Object.values(counts).reduce((n, c) => n + c.right, 0);
  const report = `# Accuracy test

${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC. ${questions.length} questions about ${sessions.length} invented conversations, asked through the real server and scored by code. The transcripts are typed, so this measures answers and not speech recognition.

**Right: ${right} of ${questions.length}. Made up: ${bad["MADE UP"] ?? 0}. Shown from another workspace: ${bad.LEAK ?? 0}.**

| Kind of question | Right |
| --- | --- |
${Object.entries(counts).map(([k, c]) => `| ${k} | ${c.right} of ${c.all} |`).join("\n")}

| Result | Kind | Workspace | Question | Answer |
| --- | --- | --- | --- | --- |
${rows.join("\n")}
`;
  await writeFile(process.env.EVAL_REPORT ?? new URL("RESULTS.md", import.meta.url), report);
  console.log(`right ${right}/${questions.length}`, bad);
}

if (process.argv[2] === "fill") await fill();
else if (process.argv[2] === "ask") await ask();
else console.log("Use: fill | ask");
