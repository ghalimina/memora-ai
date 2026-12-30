// node heard.mjs <server.log>: the last text that the test server saved, one sentence a line.
import { readFileSync } from "node:fs";
const last = readFileSync(process.argv[2], "utf8").split("\n").filter((l) => /^20\S+Z \{"files"/.test(l)).at(-1);
const { text } = JSON.parse(last.slice(last.indexOf("{")));
if (!text.length) { console.error("no text was saved"); process.exit(1); }
console.log(text.toSorted((a, b) => a.start_ms - b.start_ms).map((s) => s.text).join("\n"));
