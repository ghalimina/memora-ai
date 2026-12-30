// The local test server for the iPhone simulator, with one account and fixed AI answers.
// Real: the database rules, the server code, and everything on the phone. Simulated: sign-in, file storage and AI.
import http from "node:http";
import { startStack } from "../../../../supabase/tests/stack.ts";

const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (this: http.Server, name: string, ...a: any[]) {
  if (name === "request") a[1].on("finish", () => { if (!a[0].url.startsWith("/ai/") && a[0].method !== "HEAD") console.log(new Date().toISOString(), a[0].method, a[0].url.split("?")[0], a[1].statusCode); });
  return emit.call(this, name, ...a);
} as any;
const stack = await startStack(54999);
await stack.addUser("sara@example.com", "a-long-password");
stack.ai.transcript = [
  { start: 0, end: 4, text: "We agreed the launch is on the tenth of January." },
  { start: 5, end: 9, text: "Ahmed will send the price offer to the client by Thursday." },
];
stack.ai.chat = (prompt, schema) => {
  if (schema === "analysis") return { title: "Launch planning", overview: "The team agreed on the launch date.", key_points: [],
    decisions: [{ text: "Launch on 10 January", sources: [1] }], follow_ups: [], tasks: [{ text: "Send the price offer", owner: "Ahmed", due_on: "2027-01-07", sources: [2] }] };
  const n = Number(/(\d+)[^\n]*launch/i.exec(prompt.split("<sources>")[1] ?? "")?.[1] ?? 0);
  return n ? { found: true, statements: [{ text: "The launch is on 10 January.", sources: [n] }], suggestion: null } : { found: false, statements: [], suggestion: null };
};
console.log("ready", stack.url);
setInterval(async () => {
  const s = (await stack.db.query("select source, status, duration_ms, audio_deleted_at is not null as audio_deleted from sessions order by created_at")).rows;
  console.log(new Date().toISOString(), "files:", stack.files.size, "sessions:", JSON.stringify(s));
}, 10_000);
