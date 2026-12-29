import { test } from "node:test";
import assert from "node:assert/strict";
import { groupVoices } from "./speakers.ts";

let seed = 7;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
const people = Array.from({ length: 6 }, () => Array.from({ length: 192 }, random));
/** A sentence by one person: their voice, plus the differences between any two sentences. */
const says = (who: number, ms = 3000, noise = 0.6) => ({ ms, vector: people[who].map((x) => x + random() * noise) });

test("four people are heard as four, numbered in the order they first talk", () => {
  const order = [2, 0, 3, 1, 2, 3, 0, 0, 1, 2], names = new Map([[2, 1], [0, 2], [3, 3], [1, 4]]);
  assert.deepEqual(groupVoices(order.map((w) => says(w))), order.map((w) => names.get(w)));
  assert.deepEqual(groupVoices(order.map((w) => says(w)), 4), order.map((w) => names.get(w)));
});

test("one person stays one, and a number given by the user is kept", () => {
  assert.deepEqual(new Set(groupVoices(Array.from({ length: 12 }, () => says(0)))), new Set([1]));
  const mixed = Array.from({ length: 24 }, (_, i) => says(i % 4));
  for (const n of [2, 3, 4]) assert.equal(new Set(groupVoices(mixed, n)).size, n);
});

test("short words join the closest voice, and one odd sound is not a person", () => {
  const lines = [...Array.from({ length: 40 }, (_, i) => says(i % 2, 4000)), says(5, 2100), says(1, 700)];
  const r = groupVoices(lines);
  assert.equal(new Set(r).size, 2);
  assert.equal(r.at(-1), 2);
});

test("sentences without a voice get no speaker", () => {
  assert.deepEqual(groupVoices([]), []);
  assert.deepEqual(groupVoices([{ ms: 100, vector: null }]), [null]);
  assert.deepEqual(groupVoices([says(0), { ms: 100, vector: null }, says(0)]), [1, null, 1]);
  assert.equal(groupVoices([says(0), says(1)], 4).length, 2, "fewer sentences than people");
});

test("a three hour meeting is grouped quickly", () => {
  const lines = Array.from({ length: 3000 }, (_, i) => says(i % 4, 2000 + (i % 7) * 500)), start = Date.now();
  assert.equal(new Set(groupVoices(lines)).size, 4);
  assert.ok(Date.now() - start < 5000);
});
