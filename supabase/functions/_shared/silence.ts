// Decides which parts of a recording are worth transcribing, using the loudness readings taken while
// recording. It only plans the cuts. The mobile app's audio module does the actual cutting.
// Losing speech is worse than using quota, so anything uncertain is kept.

export type Level = { t: number; db: number }; // ms from the start, dBFS (0 is loudest)
export type Range = { start: number; end: number }; // ms in the original recording
export type Chunk = { index: number; ranges: Range[] };
export type Plan = { chunks: Chunk[]; keptMs: number; removedMs: number };

const MIN_SILENCE_MS = 2000; // shorter pauses are part of normal speech
const PADDING_MS = 500; // kept on both sides so word edges survive
const MAX_THRESHOLD_DB = -40; // anything louder is never treated as silence
const ABOVE_NOISE_DB = 6;
const MIN_CONTRAST_DB = 12; // below this we cannot tell quiet speech from noise
const MAX_READING_GAP_MS = 1000; // no reading for this long means unknown, so keep it
const CUT_SEARCH_MS = 30_000;

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

function findSpeech(levels: Level[], durationMs: number): Range[] {
  const all = [{ start: 0, end: durationMs }];
  if (levels.length < 10) return all;
  const sorted = levels.map((l) => l.db).sort((a, b) => a - b);
  const noise = percentile(sorted, 0.1);
  if (percentile(sorted, 0.95) - noise < MIN_CONTRAST_DB) return all;
  const threshold = Math.min(noise + ABOVE_NOISE_DB, MAX_THRESHOLD_DB);

  const silences: Range[] = [];
  let start: number | null = null, last = 0;
  const close = () => {
    if (start !== null && last - start >= MIN_SILENCE_MS) silences.push({ start: start + PADDING_MS, end: last - PADDING_MS });
    start = null;
  };
  for (const { t, db } of levels) {
    if (t - last > MAX_READING_GAP_MS) close();
    if (db > threshold) close();
    else start ??= t;
    last = t;
  }
  close();

  const speech: Range[] = [];
  let at = 0;
  for (const s of silences) {
    if (s.start > at) speech.push({ start: at, end: s.start });
    at = s.end;
  }
  if (at < durationMs) speech.push({ start: at, end: durationMs });
  return speech;
}

/** Splits into chunks of at most `maxChunkMs`, cutting at the quietest moment near the limit. */
export function planAudio(input: Level[], durationMs: number, maxChunkMs = 5 * 60_000): Plan {
  if (!(durationMs > 0)) return { chunks: [], keptMs: 0, removedMs: 0 };
  const levels = input.filter((l) => Number.isFinite(l.db) && l.t >= 0 && l.t <= durationMs).sort((a, b) => a.t - b.t);
  const chunks: Chunk[] = [];
  let ranges: Range[] = [], used = 0, keptMs = 0;
  const flush = () => {
    if (ranges.length) chunks.push({ index: chunks.length, ranges });
    ranges = [];
    used = 0;
  };
  for (const speech of findSpeech(levels, durationMs)) {
    keptMs += speech.end - speech.start;
    let { start } = speech;
    while (used + speech.end - start > maxChunkMs) {
      if (used >= maxChunkMs * 0.6) { flush(); continue; } // the pause before this range is a clean cut
      const limit = start + maxChunkMs - used;
      const from = Math.max(start + 1, limit - Math.min(CUT_SEARCH_MS, maxChunkMs / 4));
      let cut = limit, quietest = Infinity;
      for (const l of levels) if (l.t >= from && l.t <= limit && l.db < quietest) { quietest = l.db; cut = l.t; }
      ranges.push({ start, end: cut });
      flush();
      start = cut;
    }
    if (speech.end > start) {
      ranges.push({ start, end: speech.end });
      used += speech.end - start;
    }
  }
  flush();
  return { chunks, keptMs, removedMs: durationMs - keptMs };
}

/** The opposite of toOriginalMs: where a moment of the recording is inside a cut chunk. A removed silence gives the next kept sound. */
export function toChunkMs(ranges: Range[], ms: number): number {
  let before = 0;
  for (const r of ranges) {
    if (ms < r.end) return before + Math.max(0, ms - r.start);
    before += r.end - r.start;
  }
  return before;
}

/** Converts a time inside a cut chunk back to the original recording, so a source opens at the right place. */
export function toOriginalMs(chunk: Chunk, ms: number, edge: "start" | "end" = "start"): number {
  let left = Math.max(0, ms);
  for (const r of chunk.ranges) {
    const len = r.end - r.start;
    if (left < len || (edge === "end" && left === len)) return r.start + left;
    left -= len;
  }
  return chunk.ranges.at(-1)?.end ?? 0;
}
