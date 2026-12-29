// Tells speakers apart. The phone turns the voice in each sentence into a list of numbers, and this groups sentences
// whose voices are alike. It runs on the phone, and only the resulting speaker numbers are saved, never the voices.

export type Voice = { ms: number; vector: number[] | null }; // how long the sentence is. null: too short or unreadable

const SAME_VOICE = 0.5; // average likeness of two groups above which they are one person. Measured on real meetings
const CLEAR_MS = 2000; // shorter sentences do not decide how many people there are. They join the closest voice
const MAX_CLEAR = 300; // enough for hours of talking, and quick on a phone
const MIN_SHARE = 0.04; // a "person" with less of the talking than this is almost always noise or two people at once

const unit = (v: number[]) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };
const dot = (a: number[], b: number[]) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/** A speaker number for each sentence, from 1 in the order people first talk. `people`: how many there are, if the user said. */
export function groupVoices(voices: Voice[], people: number | null = null): (number | null)[] {
  const known = voices.map((v, i) => ({ i, ms: v.ms, v: v.vector && unit(v.vector) })).filter((x): x is { i: number; ms: number; v: number[] } => x.v !== null);
  if (!known.length) return voices.map(() => null);
  const byLength = [...known].sort((a, b) => b.ms - a.ms), long = byLength.filter((x) => x.ms >= CLEAR_MS);
  const clear = (long.length >= Math.max(4, people ?? 0) ? long : byLength).slice(0, MAX_CLEAR), n = clear.length;

  // The two most alike groups become one, again and again. `like` holds the average likeness between groups.
  const like = clear.map((a) => clear.map((b) => dot(a.v, b.v)));
  const groups: (number[] | null)[] = clear.map((_, k) => [k]);
  const total = clear.reduce((s, x) => s + x.ms, 0), time = (g: number[]) => g.reduce((s, k) => s + clear[k].ms, 0);
  const real = () => { const all = groups.filter((g): g is number[] => g !== null); const big = all.filter((g) => time(g) >= total * MIN_SHARE); return big.length ? big : all; };
  let chosen = people === n ? real() : null;
  for (let left = n; left > 1; left--) {
    let best = -Infinity, a = 0, b = 0;
    for (let i = 0; i < n; i++) if (groups[i]) for (let j = 0; j < i; j++) if (groups[j] && like[i][j] > best) { best = like[i][j]; a = j; b = i; }
    if (people === null && best < SAME_VOICE) break;
    const x = groups[a]!.length, y = groups[b]!.length;
    for (let k = 0; k < n; k++) like[a][k] = like[k][a] = (like[a][k] * x + like[b][k] * y) / (x + y);
    groups[a] = [...groups[a]!, ...groups[b]!];
    groups[b] = null;
    if (people !== null && real().length === people) chosen = real();
  }
  const center = (g: { v: number[]; ms: number }[]) => unit(clear[0].v.map((_, d) => g.reduce((s, x) => s + x.v[d] * x.ms, 0)));
  const centers = (chosen ?? real()).map((g) => center(g.map((k) => clear[k])));
  const closest = (v: number[]) => centers.reduce((best, c, k) => (dot(c, v) > dot(centers[best], v) ? k : best), 0);
  const nearest = new Map(known.map((x) => [x.i, closest(x.v)]));
  const order = new Map<number, number>();
  return voices.map((_, i) => {
    const g = nearest.get(i);
    if (g === undefined) return null;
    if (!order.has(g)) order.set(g, order.size + 1);
    return order.get(g)!;
  });
}
