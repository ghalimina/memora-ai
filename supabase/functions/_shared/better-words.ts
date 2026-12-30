// The phone's own speech engine can write Egyptian better than Whisper. Its words replace Whisper's only when both clearly
// heard the same sentence. An engine that listened to the room instead of the recording must not change what was said.

const plain = (t: string) => t.toLowerCase().replace(/[\u064B-\u065F\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[^\p{L}\p{N}]+/gu, "");

/** 1 when the letters are the same, 0 when nothing is. */
function alike(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return 1 - row[b.length] / Math.max(a.length, b.length, 1);
}

const words = (t: string) => t.replace(/[\u064B-\u065F]/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** مش, مفيش, مقررناش, ما قررناش, لا, ليس. Losing one of these turns the meaning around. */
const saysNo = (t: string) => words(t).some((w) => /^[وف]?(مش|ما|لا|لم|لن|ليس|م\p{L}{2,}ش)$/u.test(w) && w !== "مشمش");
const numbers = (t: string) => t.replace(/(\d)[,٬](?=\d)/g, "$1").match(/\d+/g)?.join(" ") ?? "";

/** The second hearing, or null to keep the first one. */
export function betterWords(first: string, second: string | null): string | null {
  const text = second?.trim();
  if (!text || text === first) return null;
  if (/[a-z]/i.test(first)) return null; // Whisper keeps English words in English, and the phone writes them in Arabic letters
  if (saysNo(first) !== saysNo(text)) return null;
  if (numbers(first) && numbers(text) && numbers(first) !== numbers(text)) return null;
  const a = plain(first), b = plain(text);
  if (/\d/.test(b) !== /\d/.test(a)) return alike(a.replace(/\d/g, ""), b.replace(/\d/g, "")) >= 0.5 ? text : null; // "خمسين ألف" and "50000"
  return alike(a, b) >= 0.6 ? text : null;
}
