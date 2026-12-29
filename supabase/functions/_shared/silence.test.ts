import { test } from "node:test";
import assert from "node:assert/strict";
import { planAudio, toChunkMs, toOriginalMs, type Level } from "./silence.ts";

const MIN = 60_000;
/** parts: [seconds, dB] with a little variation, one reading every 250 ms */
function levels(...parts: [number, number][]): Level[] {
  const out: Level[] = [];
  let t = 0;
  for (const [s, db] of parts) for (let i = 0; i < s * 4; i++, t += 250) out.push({ t, db: db + (i % 3) });
  return out;
}

test("a long silence is removed and its edges are kept", () => {
  const p = planAudio(levels([10, -20], [60, -60], [10, -20]), 80_000);
  assert.equal(p.chunks.length, 1);
  const [a, b] = p.chunks[0].ranges;
  assert.ok(a.end >= 10_250 && a.end <= 11_000, `first range ends at ${a.end}`);
  assert.ok(b.start >= 69_000 && b.start <= 69_750, `second range starts at ${b.start}`);
  assert.equal(p.keptMs + p.removedMs, 80_000);
});

test("normal pauses are kept", () => {
  assert.equal(planAudio(levels([5, -20], [1.5, -60], [5, -20]), 11_500).removedMs, 0);
});

test("when unsure, everything is kept", () => {
  assert.equal(planAudio([], 60_000).removedMs, 0, "no readings, such as an uploaded file");
  assert.equal(planAudio(levels([60, -50]), 60_000).removedMs, 0, "flat level: could be quiet speech");
  assert.equal(planAudio(levels([20, -10], [20, -35]), 40_000).removedMs, 0, "quieter speaker in a loud room");
  const gap = levels([10, -20], [1, -60]).concat(levels([10, -20], [1, -60]).map((l) => ({ ...l, t: l.t + 60_000 })));
  assert.equal(planAudio(gap, 71_000).removedMs, 0, "readings stopped for 49 seconds");
});

test("chunks stay within the limit, in order, with nothing lost or repeated", () => {
  const d = 47 * MIN;
  const p = planAudio(levels([d / 1000, -20]), d);
  assert.equal(p.removedMs, 0);
  let at = 0;
  for (const c of p.chunks) {
    let len = 0;
    for (const r of c.ranges) { assert.equal(r.start, at); at = r.end; len += r.end - r.start; }
    assert.ok(len > 0 && len <= 5 * MIN);
  }
  assert.equal(at, d);
});

test("a chunk is cut at the quietest moment near the limit", () => {
  const l = levels([400, -20]);
  l[1160].db = -39; // 290 s, inside the last 30 s before the 300 s limit
  assert.equal(planAudio(l, 400_000).chunks[0].ranges[0].end, 290_000);
});

test("times map back to the original recording", () => {
  const c = { index: 0, ranges: [{ start: 1000, end: 5000 }, { start: 65_000, end: 70_000 }] };
  assert.equal(toOriginalMs(c, 0), 1000);
  assert.equal(toOriginalMs(c, 4000, "end"), 5000);
  assert.equal(toOriginalMs(c, 4000, "start"), 65_000);
  assert.equal(toOriginalMs(c, 6000), 67_000);
  assert.equal(toOriginalMs(c, 99_000), 70_000);
  for (const ms of [0, 2500, 4000, 6000]) assert.equal(toChunkMs(c.ranges, toOriginalMs(c, ms)), ms, "and forward again, to play it");
  assert.equal(toChunkMs(c.ranges, 30_000), 4000, "a removed silence plays from the next sound");
  assert.equal(toChunkMs(c.ranges, 99_000), 9000);
});
