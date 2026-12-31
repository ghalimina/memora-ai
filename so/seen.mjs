// seen.mjs <wav> <out>: how much of the part got text
import { readFileSync, statSync } from "node:fs";
const s = (statSync(process.argv[2]).size - 44) / 32000, [text, ...w] = readFileSync(process.argv[3], "utf8").trimEnd().split("\n"), t = w.map((x) => x.split("\t"));
let gap = 0, at = 0; for (const x of t) { gap = Math.max(gap, x[0] - at); at = +x[1]; } gap = Math.max(gap, s - at);
console.log(`${s.toFixed(1)}s words=${t.length} last word ends ${at.toFixed(1)}s biggest hole ${gap.toFixed(1)}s | ${text.slice(0, 160)}`);
