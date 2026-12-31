// cut.mjs <silence.ts> <16k mono wav> <out prefix>: cuts as the app does
import { readFileSync, writeFileSync } from "node:fs"; import { pathToFileURL } from "node:url";
const { planAudio } = await import(pathToFileURL(process.argv[2]).href);
const b = readFileSync(process.argv[3]).subarray(44), n = b.length >> 1, W = 4000, lv = [];
for (let i = 0; i < n; i += W) { let s = 0, c = 0; for (let k = i; k < Math.min(n, i + W); k++, c++) { const x = b.readInt16LE(k * 2) / 32768; s += x * x; } lv.push({ t: i / 16, db: 20 * Math.log10(Math.max(Math.sqrt(s / c), 1e-5)) }); }
const { chunks, removedMs } = planAudio(lv, Math.round(n / 16), 35000);
chunks.forEach((c, i) => { const d = Buffer.concat(c.ranges.map((r) => b.subarray(Math.round(r.start * 16) * 2, Math.round(r.end * 16) * 2))), h = Buffer.alloc(44);
  h.write("RIFF"); h.writeUInt32LE(36 + d.length, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(16000, 24); h.writeUInt32LE(32000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(d.length, 40);
  writeFileSync(`${process.argv[4]}-${String(i).padStart(2, "0")}.wav`, Buffer.concat([h, d])); });
console.log(process.argv[4], (n / 16000).toFixed(1) + " s", chunks.length + " parts", "removed", (removedMs / 1000).toFixed(1), "|", chunks.map((c) => (c.ranges.reduce((a, r) => a + r.end - r.start, 0) / 1000).toFixed(1)).join(" "));
