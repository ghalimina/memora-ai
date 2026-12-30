// node score.mjs <right text> <heard text> [most wrong %]: wrong words as a share of the right text. Spelling variants of the same letter count as right.
import { readFileSync } from "node:fs";
const words = (f) => readFileSync(f, "utf8").toLowerCase().replace(/[\u064B-\u065F\u0670]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").match(/[\p{L}\p{N}]+/gu) ?? [];
const a = words(process.argv[2]), b = words(process.argv[3]);
let row = b.map((_, j) => j + 1); row.unshift(0);
for (let i = 1; i <= a.length; i++) { let last = row[0]; row[0] = i; for (let j = 1; j <= b.length; j++) { const up = row[j]; row[j] = Math.min(up + 1, row[j - 1] + 1, last + (a[i - 1] !== b[j - 1])); last = up; } }
console.log(`wrong ${row.at(-1)} of ${a.length} = ${(100 * row.at(-1) / a.length).toFixed(1)}%`);
if (process.argv[4] && 100 * row.at(-1) / a.length > Number(process.argv[4])) process.exit(1);
