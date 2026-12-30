// The optional second transcript that comes by email. The script in the user's Gmail (tools/instinct) calls these.
import { analyze, AppError, deleteAudio, embed, rpc, type Deps } from "./pipeline.ts";
import { isInvention } from "./evidence.ts";
import { toOriginalMs, type Range } from "./silence.ts";

export type Heard = { ms: number; text: string };
export type OldLine = { start_ms: number; end_ms: number; text: string; speaker: number | null };
export type NewLine = OldLine;

/** Less than this share of words in common means the reply is about something else, or was made up. */
const MIN_SHARED = 0.3;
const STAMP = /^\s*[-*•]?\s*[[(]?(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)(?:[.,]\d+)?[\])]?\s*[-–:]?\s*(\S.*)$/;
const AFTER = /^\W*(ملخص|الملخص|ملاحظ|القرارات|المهام|summary|notes?\b|decisions|tasks)/i;

/** Reads only the lines that start with a time. Summaries, remarks and the quoted request are left out. */
export function read_analysis_reply(body: string): Heard[] {
  const out: Heard[] = [];
  let open = false; // the line before was speech, so a line without a time continues it
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*>/.test(line)) { open = false; continue; }
    const m = STAMP.exec(line);
    if (m) { out.push({ ms: ((+(m[1] ?? 0) * 60 + +m[2]) * 60 + +m[3]) * 1000, text: m[4].trim() }); open = true; continue; }
    if (out.length && AFTER.test(line)) break;
    if (!line.trim()) open = false; else if (open) out.at(-1)!.text += ` ${line.trim()}`;
  }
  return out;
}

const words = (t: string) => t.toLowerCase().replace(/[\u064B-\u065F\u0670]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").match(/[\p{L}\p{N}]+/gu) ?? [];

/** Finds the same words in both texts, so each new line gets its real time and speaker from the transcript we already had. */
export function align(heard: Heard[], old: OldLine[], ranges: Range[]): { lines: NewLine[]; shared: number } {
  const a = heard.flatMap((h, line) => words(h.text).map((w) => ({ w, line })));
  const b = old.flatMap((o) => words(o.text).map((w, i, all) => ({ w, o, ms: o.start_ms + (o.end_ms - o.start_ms) * i / all.length })));
  const n = b.length + 1, best = new Uint16Array((a.length + 1) * n);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    best[i * n + j] = a[i].w === b[j].w ? best[(i + 1) * n + j + 1] + 1 : Math.max(best[(i + 1) * n + j], best[i * n + j + 1]);
  }
  const found = heard.map(() => [] as (typeof b)[number][]);
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i].w === b[j].w) { found[a[i].line].push(b[j]); i++; j++; }
    else if (best[(i + 1) * n + j] >= best[i * n + j + 1]) i++; else j++;
  }
  const from = ranges[0].start, to = ranges.at(-1)!.end;
  let last = from;
  const starts = heard.map((h, i) => last = Math.round(Math.min(to, Math.max(last, found[i][0]?.ms ?? toOriginalMs({ index: 0, ranges }, h.ms)))));
  let speaker: number | null = null;
  const lines = heard.map((h, i) => {
    const votes = new Map<number, number>();
    for (const f of found[i]) if (f.o.speaker) votes.set(f.o.speaker, (votes.get(f.o.speaker) ?? 0) + 1);
    speaker = [...votes].sort((x, y) => y[1] - x[1])[0]?.[0] ?? speaker;
    return { start_ms: starts[i], end_ms: starts[i + 1] ?? Math.max(starts[i], to), text: h.text, speaker };
  });
  return { lines, shared: best[0] / Math.max(a.length, b.length, 1) };
}

export type Mail = { sign(path: string): Promise<string> };
type Part = { session_id: string; chunk: number; path: string; keep_audio: boolean };
export const partId = (p: { session_id: string; chunk: number }) => `${p.session_id}-${p.chunk}`;
export function readPartId(v: unknown): { session: string; chunk: number } {
  const m = typeof v === "string" ? /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})-(\d{1,3})$/i.exec(v) : null;
  if (!m) throw new AppError("bad_request", 400);
  return { session: m[1].toLowerCase(), chunk: Number(m[2]) };
}

/** Audio that waited too long, or whose owner turned this off, is deleted like any other. */
export async function tidy(d: Deps, user: string): Promise<number> {
  const old: Part[] = await rpc(d, "instinct_waiting", { p_user: user, p_old: true });
  for (const p of old) {
    if (!p.keep_audio && !await deleteAudio(d, p.session_id, p.chunk, p.path)) continue;
    await rpc(d, "instinct_mark", { p_user: user, p_session: p.session_id, p_chunk: p.chunk, p_from: "waiting", p_to: "expired" });
  }
  return old.length;
}

/** The notes have to follow the new text. If this stops in the middle, the script's next call does it again. */
async function writeNotes(d: Deps, user: string, session: string, chunk: number) {
  await analyze(d, user, session);
  await embed(d, user, session);
  await rpc(d, "instinct_mark", { p_user: user, p_session: session, p_chunk: chunk, p_from: "saved", p_to: "answered" });
}

export async function next(d: Deps, mail: Mail, user: string) {
  await tidy(d, user);
  for (const u of (await rpc(d, "instinct_unfinished", { p_user: user })).slice(0, 1)) {
    await writeNotes(d, user, u.session_id, u.chunk).catch((e) => console.error("instinct notes failed:", e instanceof Error ? e.message : "unknown"));
  }
  const waiting: Part[] = await rpc(d, "instinct_waiting", { p_user: user, p_old: false });
  return { parts: await Promise.all(waiting.slice(0, 5).map(async (p) => ({ id: partId(p), name: `memora-${p.chunk + 1}.${p.path.split(".").pop()}`, url: await mail.sign(p.path) }))) };
}

export async function sent(d: Deps, user: string, id: unknown) {
  const { session, chunk } = readPartId(id), p = await rpc(d, "instinct_part", { p_user: user, p_session: session, p_chunk: chunk });
  if (!p) throw new AppError("not_found", 404);
  await rpc(d, "instinct_mark", { p_user: user, p_session: session, p_chunk: chunk, p_from: "waiting", p_to: "sent" });
  // Deleting is tried again on a repeated call.
  return { audio_deleted: p.keep_audio ? false : await deleteAudio(d, session, chunk, p.path) };
}

/** done: false means the script should bring the same reply again later. */
export async function answer(d: Deps, user: string, id: unknown, body: string): Promise<{ done: boolean; result: string }> {
  const { session, chunk } = readPartId(id), p = await rpc(d, "instinct_part", { p_user: user, p_session: session, p_chunk: chunk });
  if (!p) return { done: true, result: "not_found" }; // the session was deleted
  if (p.state === "waiting") await sent(d, user, id); // the reply proves that it was sent
  else if (p.state !== "sent") return { done: true, result: p.state };
  if (p.status !== "ready") return { done: false, result: "busy" };
  const heard = read_analysis_reply(body).filter((h) => !isInvention(h.text)), { lines, shared } = heard.length && p.segments.length ? align(heard, p.segments, p.ranges) : { lines: [], shared: 0 };
  if (shared < MIN_SHARED) {
    const reason = heard.length ? "different" : "no_transcript";
    await rpc(d, "instinct_mark", { p_user: user, p_session: session, p_chunk: chunk, p_from: "sent", p_to: "unused", p_reason: reason });
    return { done: true, result: reason };
  }
  const result = await rpc(d, "instinct_save", { p_user: user, p_session: session, p_chunk: chunk, p_segments: lines });
  if (result === "saved") await writeNotes(d, user, session, chunk).catch((e) => console.error("instinct notes failed:", e instanceof Error ? e.message : "unknown"));
  return { done: result !== "busy", result };
}
