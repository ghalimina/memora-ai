// Sentences from words with times. Used by the server, by local-ai/speech.ts and by the app when the phone does the writing.
export type Segment = { start: number; end: number; text: string }; // seconds
export type Word = { start: number; end: number; word: string };
/** Cohere times each word but gives no sentences. A new one starts at a clear pause, after a full stop, or when it gets long. */
export function wordsToSegments(words: Word[]): Segment[] {
  const out: Segment[] = [];
  for (const w of words) {
    const text = String(w.word ?? "").trim(), cur = out.at(-1);
    if (!text) continue;
    const pause = cur ? w.start - cur.end : 0;
    if (!cur || pause >= 0.7 || /[.!?؟]$/.test(cur.text) || (pause >= 0.3 && cur.text.length >= 60) || cur.text.length >= 200) out.push({ start: w.start, end: w.end, text });
    else { cur.text += ` ${text}`; cur.end = w.end; }
  }
  return out;
}
