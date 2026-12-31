// Takes a recording from this phone to finished notes. Every step is saved, so closing the app, losing the
// connection or reaching the free limit only pauses it. The audio leaves the phone only once its text is saved.
import { useSyncExternalStore } from "react";
import { getCalendars } from "expo-localization";
import { Directory, File, Paths } from "expo-file-system";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import audio, { type Heard } from "@audio";
import { POLICY_VERSION } from "../../../../content/legal.mjs";
import { planAudio, type Range } from "../../../../supabase/functions/_shared/silence.ts";
import { groupVoices } from "../../../../supabase/functions/_shared/speakers.ts";
import { listen, phoneReady, stopListening } from "./phone-speech";
import { callFunction, errorCode, supabase, SUPABASE_KEY, SUPABASE_URL } from "./supabase";

export type Step = "prepare" | "upload" | "transcribe" | "speakers" | "analyze" | "embed";
type Part = { ranges: Range[]; file: string; uploaded: boolean; done: boolean; /** What this phone heard, until it is saved. */ heard?: Heard };
export type Job = {
  id: string; userId: string; workspaceId: string; file: string; source: "recording" | "upload"; title: string;
  startedAt: string; timeZone: string; keepAudio: boolean; language: "ar" | "en" | null;
  /** How many people talk, if the user said. */
  people?: number | null;
  state: "recording" | "queued" | "working" | "waiting" | "failed"; step: Step; error?: string;
  durationMs?: number; parts?: Part[];
  /** Telling speakers apart was tried. It is tried once, so a phone that cannot do it still gets its notes. */
  voices?: boolean;
  /** How often this phone began turning the audio into text and did not get to the end of a part. */
  phoneTries?: number;
};

const KEY = "jobs", WINDOW_MS = 250;
/** Short parts, because our own computer needs about 20 seconds for each. The database takes up to 200 parts, so very long recordings get longer ones. */
const PART_MS = 35_000, MOST_PARTS = 110; // a part can end early at a pause, so there can be more
const WAIT = new Set(["offline", "quota_reached", "ai_unavailable", "busy"]);
let jobs: Job[] = JSON.parse(localStorage.getItem(KEY) ?? "[]");
const listeners = new Set<() => void>(), finished = new Set<() => void>();

function save(next: Job[]) {
  jobs = next;
  localStorage.setItem(KEY, JSON.stringify(jobs));
  listeners.forEach((f) => f());
}
const find = (id: string) => jobs.find((j) => j.id === id);
const update = (id: string, change: Partial<Job>) => save(jobs.map((j) => (j.id === id ? { ...j, ...change } : j)));
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

export const useJobs = () => useSyncExternalStore(subscribe, () => jobs, () => jobs);
/** Tells screens to load again when notes are ready or deleted. */
export function onFinished(f: () => void) { finished.add(f); return () => { finished.delete(f); }; }

// The app's folder can move after an update, so only the part after it is saved.
const root = () => Paths.document;
const folder = (id: string) => new Directory(root(), "recordings", id);
const inFolder = (id: string, name: string) => new File(folder(id), name);

export function addJob(j: Omit<Job, "timeZone" | "step" | "startedAt"> & { startedAt?: string }) {
  save([{ ...j, startedAt: j.startedAt ?? new Date().toISOString(), timeZone: getCalendars()[0]?.timeZone ?? "Africa/Cairo", step: "prepare" }, ...jobs]);
}

/** Copies a chosen file into the app, since the system may remove its own copy at any time. */
export async function addUpload(uri: string, name: string, job: Pick<Job, "id" | "userId" | "workspaceId" | "keepAudio" | "language" | "people">) {
  const ext = /\.\w{2,4}$/.exec(name)?.[0].toLowerCase() ?? ".m4a";
  folder(job.id).create({ intermediates: true, idempotent: true });
  await new File(uri).copy(inFolder(job.id, `original${ext}`));
  addJob({ ...job, file: `original${ext}`, source: "upload", title: name.replace(/\.\w{2,4}$/, "").slice(0, 200), state: "queued" });
  void run();
}

/** Moves a finished recording into the job's folder and starts processing. */
export async function recordingStopped(id: string, uri: string | null) {
  const j = find(id);
  if (!j || j.state !== "recording") return;
  // The app's folder can have a new address after an update, so the saved one is only the first guess.
  const saved = new File(uri ?? j.file), from = saved.exists ? saved : new File(root(), ...j.file.split("/").slice(-2)), name = `original${from.extension}`;
  if (!from.exists || !from.size) return update(id, { state: "failed", error: "audio_missing" });
  folder(id).create({ intermediates: true, idempotent: true });
  await from.move(inFolder(id, name));
  update(id, { file: name, state: "queued" });
  void run();
}

export function forget(id: string) {
  const f = folder(id);
  if (f.exists) f.delete();
  save(jobs.filter((j) => j.id !== id));
}
/** After an account is deleted, nothing of it stays on this phone, not even recordings that never finished. */
export function forgetUser(userId: string) {
  saveStale(stale.filter((s) => s.userId !== userId));
  for (const { id } of jobs.filter((j) => j.userId === userId)) {
    try { forget(id); } catch { save(jobs.filter((j) => j.id !== id)); } // one file that cannot be removed must not keep the rest
  }
}

// Sessions whose text was corrected but whose search index is still the old one. Saved, so it is tried again until it works.
type Stale = { id: string; userId: string };
let stale: Stale[] = JSON.parse(localStorage.getItem("stale") ?? "[]"), indexing = Promise.resolve();
function saveStale(next: Stale[]) { stale = next; localStorage.setItem("stale", JSON.stringify(stale)); }
/** One at a time, so an older index never replaces a newer one. */
export function indexAgain(id: string, userId: string): Promise<void> {
  const others = () => stale.filter((s) => s.id !== id);
  saveStale([...others(), { id, userId }]);
  return indexing = indexing.then(async () => {
    if (!stale.some((s) => s.id === id)) return; // done by an earlier turn, or the account is gone
    try {
      await callFunction("embed", { session_id: id });
      saveStale(others());
      finished.forEach((f) => f());
    } catch (e) {
      // Deleted, or still being processed, which makes the index anyway.
      if (["not_found", "transcript_not_ready"].includes(await errorCode(e))) saveStale(others());
    }
  });
}
async function indexStale() {
  const user = (await supabase.auth.getSession()).data.session?.user.id;
  for (const s of stale.filter((x) => x.userId === user)) await indexAgain(s.id, s.userId);
}
export function retry(id: string) { update(id, { state: "queued", error: undefined }); void run(); }

/** After a crash or a restart: closes what was being recorded, and continues everything that was waiting. */
export async function resume(recordingNow: string | null) {
  for (const j of jobs) {
    if (j.state === "recording" && j.id !== recordingNow) await recordingStopped(j.id, null);
    else if (j.state === "working" && !running) update(j.id, { state: "queued" });
    else if (j.state === "waiting") update(j.id, { state: "queued" });
  }
  void run();
  void indexStale();
}

let running = false;
async function run() {
  if (running) return;
  running = true;
  try {
    const user = (await supabase.auth.getSession()).data.session?.user.id;
    for (let j; (j = jobs.findLast((x) => x.state === "queued" && x.userId === user));) {
      update(j.id, { state: "working", error: undefined });
      // Android can stop an app when the screen goes dark, and this phone may need minutes for the text.
      if (phoneReady()) await activateKeepAwakeAsync("speech").catch(() => {});
      try {
        await processJob(j.id);
        finished.forEach((f) => f());
      } catch (e) {
        if (!find(j.id)) continue; // deleted while it was running
        const code = await errorCode(e);
        update(j.id, { state: WAIT.has(code) ? "waiting" : "failed", error: code });
      }
    }
  } finally {
    running = false;
    await deactivateKeepAwake("speech").catch(() => {});
  }
}

const fail = (code: string): never => { throw Object.assign(new Error(code), { code }); };
const check = <T,>(r: { data: T; error: any }): T => { if (r.error) throw r.error; return r.data; };

async function processJob(id: string) {
  const job = () => find(id) ?? fail("not_found");
  const setPart = (i: number, change: Partial<Part>) => update(id, { parts: job().parts!.map((p, k) => (k === i ? { ...p, ...change } : p)) });

  if (!job().parts) {
    update(id, { step: "prepare" });
    if (!audio) return fail("unreadable_audio");
    const uri = inFolder(id, job().file).uri;
    const { durationMs, levels } = await audio.measure(uri, WINDOW_MS);
    const { chunks } = planAudio(levels.map((db, i) => ({ t: i * WINDOW_MS, db })), Math.round(durationMs), Math.max(PART_MS, durationMs / MOST_PARTS));
    const files = await audio.cut(uri, new Directory(folder(id), "parts").uri, chunks.map((c) => c.ranges.flatMap((r) => [r.start, r.end])));
    if (!files.length) return fail("unreadable_audio");
    update(id, { durationMs: Math.round(durationMs), parts: files.map((f, i) => ({ ranges: chunks[i].ranges, file: `parts/${f.split("/").pop()}`, uploaded: false, done: false })) });
  }

  update(id, { step: "upload" });
  const j = job(), parts = j.parts!;
  const path = (i: number) => `${j.userId}/${id}/${i}.${parts[i].file.split(".").pop()}`;
  const made = await supabase.from("sessions").insert({ id, workspace_id: j.workspaceId, title: j.title, source: j.source, language: j.language,
    started_at: j.startedAt, time_zone: j.timeZone, duration_ms: j.durationMs, chunk_count: parts.length, keep_audio: j.keepAudio });
  if (made.error && made.error.code !== "23505") throw made.error; // 23505: made in an earlier try
  if (!made.error) check(await supabase.from("consents").insert({ kind: "recording", policy_version: POLICY_VERSION, session_id: id }));
  check(await supabase.from("session_chunks").upsert(
    parts.map((p, i) => ({ session_id: id, workspace_id: j.workspaceId, chunk_index: i, path: path(i), ranges: p.ranges })),
    { onConflict: "session_id,chunk_index", ignoreDuplicates: true }));

  const send = async () => {
    update(id, { step: "upload" });
    for (let i = 0; i < parts.length; i++) {
      if (job().parts![i].uploaded || (job().parts![i].done && !j.keepAudio)) continue;
      await upload(inFolder(id, parts[i].file), path(i));
      setPart(i, { uploaded: true });
    }
  };
  if (j.keepAudio) await send();
  await hearHere(id);
  if (job().parts!.some((p) => !p.done)) await send();

  update(id, { step: "transcribe" });
  const todo = parts.map((_, i) => i).filter((i) => !job().parts![i].done);
  await Promise.all([0, 1].map(async () => {
    for (let i; (i = todo.shift()) !== undefined;) {
      const r = await callFunction<{ state: "done" | "busy" }>("transcribe", { session_id: id, chunk_index: i });
      if (r.state === "busy") return fail("busy");
      setPart(i, { done: true });
    }
  }));

  if (!job().voices) await tellSpeakersApart(id);

  update(id, { step: "analyze" });
  await callFunction("analyze", { session_id: id });
  update(id, { step: "embed" });
  await callFunction("embed", { session_id: id });
  forget(id); // the text is saved, so the phone's copy goes too
}

const PHONE_TRIES = 2;
/** Turns the parts into text on this phone, one at a time. What it cannot do is left for the server. */
async function hearHere(id: string) {
  const j = find(id)!;
  if (!phoneReady() || j.parts!.every((p) => p.done) || (j.phoneTries ?? 0) >= PHONE_TRIES) return;
  const tries = (n: number) => update(id, { phoneTries: n });
  const setPart = (i: number, change: Partial<Part>) => update(id, { parts: find(id)!.parts!.map((p, k) => (k === i ? { ...p, ...change } : p)) });
  update(id, { step: "transcribe" });
  try {
    for (let i = 0; i < j.parts!.length; i++) {
      const p = find(id)?.parts?.[i] ?? fail("not_found");
      if (p.done) continue;
      let heard = p.heard;
      if (!heard) {
        tries((find(id)!.phoneTries ?? 0) + 1); // saved before the work, because a phone that runs out of memory closes the app
        try { heard = await listen(inFolder(id, p.file).uri, j.language); } catch { return tries(PHONE_TRIES); }
        if (!find(id)) return fail("not_found"); // deleted meanwhile
        tries(0);
        setPart(i, { heard });
      }
      try {
        const r = await callFunction<{ state: "done" | "busy" }>("transcribe", { session_id: id, chunk_index: i, heard });
        if (r.state === "busy") return fail("busy");
      } catch (e) {
        // A server from before this feature looks for the audio, and one that refuses the text needs it. Both get it.
        if (!["audio_missing", "bad_request"].includes(await errorCode(e))) throw e;
        return tries(PHONE_TRIES);
      }
      setPart(i, { done: true, heard: undefined });
    }
  } finally { await stopListening(); }
}

const MIN_VOICE_MS = 600; // a shorter "yes" does not carry enough of a voice
/** Compares the voices on this phone, where the recording still is, and saves only who said which sentence. */
async function tellSpeakersApart(id: string) {
  const j = find(id)!;
  if (!audio?.voices) return;
  update(id, { step: "speakers" });
  const lines: { id: string; start_ms: number; end_ms: number }[] = [];
  for (let from = 0; ; from += 1000) { // the server returns at most 1000 rows at a time
    const page = check(await supabase.from("segments").select("id, start_ms, end_ms").eq("session_id", id).order("chunk_index").order("ordinal").range(from, from + 999)) ?? [];
    lines.push(...page);
    if (page.length < 1000) break;
  }
  update(id, { voices: true }); // before the work, so a phone that runs out of memory does not try for ever
  const long = lines.filter((l) => l.end_ms - l.start_ms >= MIN_VOICE_MS);
  const vectors = long.length ? await audio.voices(inFolder(id, j.file).uri, long.map((l) => [l.start_ms, l.end_ms])).catch(() => null) : null;
  if (!vectors) return;
  const voice = new Map(long.map((l, i) => [l.id, vectors[i]]));
  const speakers = groupVoices(lines.map((l) => ({ ms: l.end_ms - l.start_ms, vector: voice.get(l.id) ?? null })), j.people ?? null);
  const known = lines.map((l, i) => ({ id: l.id, speaker: speakers[i] })).filter((x) => x.speaker !== null);
  const r = await supabase.rpc("set_speakers", { p_session: id, p_segments: known.map((x) => x.id), p_speakers: known.map((x) => x.speaker) });
  if (r.error) { update(id, { voices: false }); throw r.error; } // the connection was lost, so this step is done again later
}

const TYPES: Record<string, string> = { m4a: "audio/mp4", wav: "audio/wav" };
async function upload(file: File, path: string) {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  const r = await file.upload(`${SUPABASE_URL}/storage/v1/object/audio/${path}`, {
    headers: { authorization: `Bearer ${token}`, apikey: SUPABASE_KEY }, mimeType: TYPES[file.extension.slice(1)] ?? "application/octet-stream",
  });
  if (r.status < 300 || /Duplicate|already exists/i.test(r.body)) return;
  fail(r.status >= 500 ? "offline" : "upload_failed");
}

/** Deletes a session everywhere: stored audio first, then the notes, then this phone. */
export async function deleteSession(id: string, userId: string) {
  const bucket = supabase.storage.from("audio");
  const files = check(await bucket.list(`${userId}/${id}`, { limit: 1000 })) ?? [];
  if (files.length) check(await bucket.remove(files.map((f) => `${userId}/${id}/${f.name}`)));
  check(await supabase.from("sessions").delete().eq("id", id));
  forget(id);
  finished.forEach((f) => f());
}
