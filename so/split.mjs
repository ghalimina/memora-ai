// split.mjs <harness output>: one text file for each part, next to it
import { readFileSync, writeFileSync } from "node:fs"; import { basename } from "node:path";
for (const s of readFileSync(process.argv[2], "utf8").split(/^@@/m).slice(1)) { const i = s.indexOf("\n"), [f, t, ok] = s.slice(0, i).split(" "); writeFileSync(`/tmp/w/${basename(f)}.txt`, s.slice(i + 1)); writeFileSync(`/tmp/w/${basename(f)}.sec`, `${t}s ${ok}`); }
