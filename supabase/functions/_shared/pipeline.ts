// The steps from audio to answers. The Edge Functions only check the user and call these.
import type { createAI, Message } from "./ai.ts";
import { AllProvidersFailed } from "./ai.ts";
import type { Segment } from "./words.ts";
import { cachedAnswer } from "./answer-cache.ts";
import { toOriginalMs, type Range } from "./silence.ts";
import * as ev from "./evidence.ts";

export type Deps = {
  admin: { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: any; error: any }> };
  audio: { download(path: string): Promise<Uint8Array>; remove(path: string): Promise<void>; exists(path: string): Promise<boolean> };
  ai: ReturnType<typeof createAI>;
  limits: { audioSeconds: number; questions: number };
};

/** An error whose code is safe to show to the app. */
export class AppError extends Error {
  code: string;
  status: number;
  constructor(code: string, status: number) { super(code); this.code = code; this.status = status; }
}

const KNOWN: Record<string, number> = { not_found: 404, consent_required: 403, transcript_not_ready: 409 };

async function rpc(d: Deps, name: string, args: Record<string, unknown>): Promise<any> {
  const { data, error } = await d.admin.rpc(name, args);
  if (!error) return data;
  if (KNOWN[error.message]) throw new AppError(error.message, KNOWN[error.message]);
  throw new Error(`${name}: ${error.message}`);
}

const quota = (d: Deps, user: string, audio: number, questions: number) =>
  rpc(d, "use_quota", { p_user: user, p_audio_seconds: audio, p_questions: questions, p_max_audio: d.limits.audioSeconds, p_max_questions: d.limits.questions });

/** Marks the step so the app can show it and retry it, then turns the error into one the app understands. */
async function failed(d: Deps, session: string, step: string, e: unknown, chunk: number | null = null): Promise<never> {
  const wait = (e instanceof AllProvidersFailed && e.quota) || (e instanceof AppError && e.code === "quota_reached");
  await rpc(d, "fail_step", { p_session: session, p_step: step, p_quota: wait, p_chunk: chunk });
  if (wait) throw new AppError("quota_reached", 429);
  if (e instanceof AllProvidersFailed) throw new AppError("ai_unavailable", 503);
  throw e;
}

async function askJson(d: Deps, messages: Message[], jsonSchema: { name: string; schema: unknown }, maxTokens: number, timeoutMs?: number): Promise<any> {
  return JSON.parse((await d.ai.chat(messages, { jsonSchema, maxTokens, timeoutMs })).value);
}

function readRanges(v: unknown): Range[] {
  const r = Array.isArray(v) ? v as Range[] : [];
  let at = 0;
  for (const x of r) {
    if (!Number.isFinite(x?.start) || !Number.isFinite(x?.end) || x.start < at || x.end <= x.start) throw new AppError("bad_ranges", 400);
    at = x.end;
  }
  if (!r.length) throw new AppError("bad_ranges", 400);
  return r;
}

/** Deletes the audio, then checks that it is really gone before recording the time. */
async function deleteAudio(d: Deps, session: string, chunk: number, path: string): Promise<boolean> {
  await d.audio.remove(path);
  if (await d.audio.exists(path)) return false;
  await rpc(d, "mark_audio_deleted", { p_session: session, p_chunk: chunk });
  return true;
}

/** What the phone's own model heard, in seconds inside the part. Checked, because it comes from outside. */
export function readHeard(v: unknown): Segment[] | null {
  if (v === undefined || v === null) return null;
  if (!Array.isArray(v) || v.length > 1000) throw new AppError("bad_request", 400);
  let letters = 0;
  return v.map((s) => {
    if (!Number.isFinite(s?.start) || !Number.isFinite(s?.end) || s.start < 0 || s.end < s.start || typeof s.text !== "string") throw new AppError("bad_request", 400);
    if ((letters += s.text.length) > 60_000) throw new AppError("bad_request", 400);
    return { start: s.start, end: s.end, text: s.text.trim() };
  }).filter((s) => s.text);
}

/** `phone`: the text is already written on the phone, so no audio is read here. The minutes still count, because the notes use the shared free limit. */
export async function transcribe(d: Deps, user: string, session: string, chunk: number, phone: Segment[] | null = null) {
  const c = await rpc(d, "claim_chunk", { p_user: user, p_session: session, p_chunk: chunk });
  if (c.state !== "claimed") return { state: c.state as "done" | "busy" };
  let charged = 0;
  try {
    const ranges = readRanges(c.ranges);
    const audio = phone ? null : await d.audio.download(c.path);
    // The app reports the length, so the file size is used as a lower limit (32 KB a second is uncompressed speech).
    const seconds = Math.ceil(Math.max(ranges.reduce((n, r) => n + r.end - r.start, 0) / 1000, (audio?.length ?? 0) / 32_000));
    if (!await quota(d, user, seconds, 0)) throw new AppError("quota_reached", 429);
    charged = seconds;
    const value = phone ? { text: "", segments: phone, language: undefined }
      : (await d.ai.transcribe(audio!, { filename: `audio.${c.path.split(".").pop()}`, language: c.language ?? undefined })).value;
    const part = { index: chunk, ranges };
    const heard = value.segments.some((s) => s.text) ? value.segments : ev.estimateSegments(value.text, ranges.reduce((n, r) => n + r.end - r.start, 0) / 1000);
    const segments = heard.filter((s) => !ev.isInvention(s.text)).map((s) => {
      const start_ms = Math.round(toOriginalMs(part, s.start * 1000));
      return { start_ms, end_ms: Math.max(start_ms, Math.round(toOriginalMs(part, s.end * 1000, "end"))), text: s.text };
    });
    await rpc(d, "save_transcript", { p_session: session, p_chunk: chunk, p_segments: segments, p_language: value.language ?? null });
  } catch (e) {
    if (charged) await quota(d, user, -charged, 0);
    return failed(d, session, "transcribe", e, chunk);
  }
  // The transcript is saved. If deleting fails now, the app shows that the audio still exists and can retry.
  const audioDeleted = c.keep_audio ? false : await deleteAudio(d, session, chunk, c.path).catch(() => false);
  return { state: "done" as const, audio_deleted: audioDeleted };
}

/** The parts of a conversation are read at the same time, because the server stops a function after 150 seconds. */
const PARTS_AT_ONCE = 20;

export async function analyze(d: Deps, user: string, session: string) {
  const s = await rpc(d, "load_session", { p_user: user, p_session: session, p_status: "analyzing" });
  try {
    const lines: ev.Line[] = s.segments;
    let result: ev.Analysis = { title: s.title, overview: "", key_points: [], decisions: [], follow_ups: [], tasks: [] };
    if (lines.length) {
      const cal = ev.calendar(s.started_at, s.time_zone), language = ev.notesLanguage(lines);
      const windows = ev.splitWindows(lines), parts: ev.Analysis[] = [];
      for (let i = 0; i < windows.length; i += PARTS_AT_ONCE) {
        parts.push(...await Promise.all(windows.slice(i, i + PARTS_AT_ONCE).map(async (w) =>
          ev.checkAnalysis(await askJson(d, ev.analysisPrompt(w, cal, language), ev.ANALYSIS_SCHEMA, 3000, 75_000), w, s.started_at, s.time_zone))));
      }
      const head = parts.length === 1 ? parts[0] : await askJson(d, ev.mergePrompt(parts, language), ev.MERGE_SCHEMA, 600);
      const share = Math.max(1, Math.floor(20 / parts.length)); // key points come from the whole conversation, not only its start
      const all = <K extends "key_points" | "decisions" | "follow_ups" | "tasks">(k: K) => ev.dedupe(parts.flatMap((p) => p[k] as ev.Item[])) as ev.Analysis[K];
      result = { title: String(head.title ?? "").slice(0, 120), overview: String(head.overview ?? "").slice(0, 2000),
        key_points: ev.dedupe(parts.flatMap((p) => p.key_points.slice(0, share))), decisions: all("decisions"), follow_ups: all("follow_ups"), tasks: all("tasks") };
    }
    await rpc(d, "save_analysis", { p_session: session, p_result: result });
    return { decisions: result.decisions.length, tasks: result.tasks.length };
  } catch (e) { return failed(d, session, "analyze", e); }
}

export async function embed(d: Deps, user: string, session: string) {
  const s = await rpc(d, "load_session", { p_user: user, p_session: session, p_status: "indexing" });
  try {
    const passages = ev.toPassages(s.segments), chunks: unknown[] = [];
    for (let i = 0; i < passages.length; i += 32) {
      const batch = passages.slice(i, i + 32);
      const { value } = await d.ai.embed(batch.map((p) => p.content));
      batch.forEach((p, k) => chunks.push({ ...p, embedding: JSON.stringify(value[k]) }));
    }
    await rpc(d, "save_index", { p_session: session, p_chunks: chunks });
    return { passages: chunks.length };
  } catch (e) { return failed(d, session, "embed", e); }
}

export type AskInput = { workspaceId: string; question: string; localDate: string; language: "ar" | "en"; history: { role: "user" | "assistant"; content: string }[] };

export async function ask(d: Deps, user: string, a: AskInput): Promise<ev.Answer & { cached: boolean }> {
  // Earlier messages are used only when the question needs them. Otherwise the last topic would be found again,
  // and a repeated question would never be answered from the saved copy.
  const history = ev.isFollowUp(a.question) ? a.history : [];
  const lastQuestion = history.filter((m) => m.role === "user").at(-1)?.content;
  const query = lastQuestion ? `${lastQuestion}\n${a.question}` : a.question;
  const want = ev.intents(a.question);
  // Checks membership before the cache is touched.
  await rpc(d, "ask_context", { p_user: user, p_workspace: a.workspaceId, p_query: "", p_embedding: null, p_tasks: false, p_decisions: false, p_latest: false });
  let answer: ev.Answer, cached: boolean, charged = false;
  try {
    ({ answer, cached } = await cachedAnswer(d.admin, { ...a, historyLength: history.length }, async () => {
      if (!await quota(d, user, 0, 1)) throw new AppError("quota_reached", 429);
      charged = true;
      // When no search model answers, the words alone are searched. "Not found" could then be wrong, so it becomes "try again".
      let down: unknown;
      const vector = await d.ai.embed([query]).then((r) => r.value[0], (e) => { if (!(e instanceof AllProvidersFailed)) throw e; down = e; return null; });
      const found = (x: ev.Answer) => { if (down && !x.grounded) throw down; return x; };
      const items: ev.ContextItem[] = await rpc(d, "ask_context", {
        p_user: user, p_workspace: a.workspaceId, p_query: query, p_embedding: vector && JSON.stringify(vector),
        p_tasks: want.tasks, p_decisions: want.decisions, p_latest: want.latest,
      });
      const useful = ev.relevant(items, query);
      if (!useful.length) return found(ev.NOT_FOUND);
      const { lines, prompt } = ev.sourceList(useful);
      const raw = await askJson(d, ev.answerPrompt(a.question, prompt, a.localDate, a.language, history), ev.ANSWER_SCHEMA, 1000);
      // Small models sometimes write "not found" together with the right sentence. Whether that sentence answers is then asked on its own.
      const doubted = raw?.found === false ? ev.checkAnswer({ ...raw, found: true }, lines) : ev.NOT_FOUND;
      if (doubted.grounded && (await askJson(d, ev.doubtPrompt(query, doubted), ev.DOUBT_SCHEMA, 60))?.answers === true) return doubted;
      return found(ev.checkAnswer(raw, lines));
    }));
  } catch (e) {
    if (charged) await quota(d, user, 0, -1);
    if (e instanceof AllProvidersFailed) throw new AppError(e.quota ? "quota_reached" : "ai_unavailable", e.quota ? 429 : 503);
    throw e;
  }
  await rpc(d, "save_chat", {
    p_user: user, p_workspace: a.workspaceId, p_question: a.question, p_grounded: answer.grounded,
    p_answer: answer.statements.map((s) => s.text).join("\n"), p_citations: answer.statements.map((s) => s.citations),
  });
  return { ...answer, cached };
}
