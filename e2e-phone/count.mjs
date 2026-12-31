// count.mjs <server.log>: how many sessions are ready, and how many lines were saved
import { readFileSync } from "node:fs";
const l = readFileSync(process.argv[2], "utf8").split("\n").filter((l) => /^20\S+Z \{"files"/.test(l)).at(-1);
if (!l) { console.log("0 0"); process.exit(); }
const { sessions, text } = JSON.parse(l.slice(l.indexOf("{"))); console.log(sessions.filter((s) => s.status === "ready").length, text.length);
