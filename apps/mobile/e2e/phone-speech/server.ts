// The local test server for the virtual phone. Real: database rules, server code, and everything on the phone.
// Simulated: sign-in, file storage, and the notes and vectors (no language model runs here).
import http from "node:http";
import { startStack } from "../../../../supabase/tests/stack.ts";

const stack = await startStack(54999), whisper = "http://127.0.0.1:9";
// Every upload is written down as it happens, because a file can be gone again a moment later.
const put = stack.files.set.bind(stack.files);
stack.files.set = (name, file) => { console.log("UPLOADED", name, file.length); return put(name, file); };
await stack.addUser("sara@example.com", "a-long-password");
// No speech service is running, so only the phone can write the text. Notes are picked from the saved text by simple rules, so they follow the text when it changes.
const rows = async (sql: string) => (await stack.db.query<any>(sql)).rows;
stack.ai.chat = () => notes;
let notes: unknown = {};
http.createServer(async (req, res) => {
  const parts: Buffer[] = [];
  for await (const c of req) parts.push(c as Buffer);
  const body = Buffer.concat(parts), speech = req.url!.endsWith("/audio/transcriptions"), t = Date.now();
  if (req.url!.endsWith("/chat/completions")) {
    const lines = await rows("select text from segments where session_id = (select id from sessions order by created_at desc limit 1) order by start_ms");
    const pick = (r: RegExp) => lines.map((l, i) => ({ text: l.text, sources: [i + 1] })).filter((l) => r.test(l.text)).slice(0, 4);
    notes = { title: "Phone test", overview: lines[0]?.text ?? "", key_points: [], follow_ups: [], decisions: pick(/قررنا|اتفقنا/), tasks: pick(/هبعت|هيبعت|هتبعت|هراجع|هكلم|محتاج/).map((x) => ({ ...x, owner: null, due_on: null })) };
  }
  const headers = { "content-type": req.headers["content-type"]!, authorization: "Bearer x" };
  const r = await fetch(speech ? `${whisper}/v1/audio/transcriptions` : `${stack.url}${req.url}`, { method: "POST", headers, body }).catch((e) => { console.log("ai error", e.message); return new Response("{}", { status: 503 }); });
  const out = await r.text();
  console.log("ai", req.url, r.status, `${Date.now() - t}ms`, speech ? out.slice(0, 3000) : "");
  res.writeHead(r.status, { "content-type": "application/json" }).end(out);
}).listen(54998, "127.0.0.1");
process.env.LOCAL_AI_URL = "http://127.0.0.1:54998/ai";
console.log("ready", stack.url);
let before = "";
setInterval(async () => {
  const now = JSON.stringify({ files: [...stack.files].map(([k, v]) => [k, v.length]), sessions: await rows("select id, title, status, duration_ms, audio_deleted_at is not null as audio_deleted from sessions"), text: await rows("select start_ms, speaker, text from segments order by session_id, start_ms") });
  if (now !== before) console.log(new Date().toISOString(), before = now);
}, 3000);
