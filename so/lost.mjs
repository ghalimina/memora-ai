// lost.mjs <info.json> <text files...>: which sentences are missing from the whole text
import { readFileSync } from "node:fs";
const words = (s) => s.toLowerCase().replace(/[\u064B-\u065F\u0670]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").match(/[\p{L}\p{N}]+/gu) ?? [];
const info = JSON.parse(readFileSync(process.argv[2])), a = info.flatMap(([, , t], k) => words(t).map((w) => [w, k])), b = process.argv.slice(3).flatMap((f) => words(readFileSync(f, "utf8").split("\n")[0]));
const n = a.length, m = b.length, d = Array.from({ length: n + 1 }, (_, i) => { const r = new Uint16Array(m + 1); r[0] = i; return r; }); for (let j = 0; j <= m; j++) d[0][j] = j;
for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1][0] !== b[j - 1]));
const del = info.map(() => 0), tot = info.map(() => 0); a.forEach(([, k]) => tot[k]++); let D = 0;
for (let i = n, j = m; i > 0;) if (j > 0 && d[i][j] === d[i - 1][j - 1] + (a[i - 1][0] !== b[j - 1])) { i--; j--; } else if (d[i][j] === d[i - 1][j] + 1) { del[a[--i][1]]++; D++; } else j--;
console.log(`TOTAL wrong ${d[n][m]} of ${n} = ${(100 * d[n][m] / n).toFixed(1)}%, left out ${D}`);
info.forEach(([s, e, t], k) => { if (del[k] / tot[k] > .3) console.log(`LOST ${del[k]}/${tot[k]} words at ${s.toFixed(0)}-${e.toFixed(0)}s: ${t.slice(0, 90)}`); });
