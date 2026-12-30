// The local test server for the iPhone simulator, with one account and fixed AI answers.
// Real: the database rules, the server code, and everything on the phone. Simulated: sign-in, file storage and AI.
import http from "node:http";
import { createClient } from "@supabase/supabase-js";
import { startStack } from "../../../../supabase/tests/stack.ts";

const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (this: http.Server, name: string, ...a: any[]) {
  if (name === "request") a[1].on("finish", () => { if (!a[0].url.startsWith("/ai/") && a[0].method !== "HEAD") console.log(new Date().toISOString(), a[0].method, a[0].url.split("?")[0], a[1].statusCode); });
  return emit.call(this, name, ...a);
} as any;
const stack = await startStack(54999);
const user = (await stack.addUser("sara@example.com", "a-long-password")).id;
let title = "Launch planning";
stack.ai.transcript = [
  { start: 0, end: 4, text: "We agreed the launch is on the tenth of January." },
  { start: 5, end: 9, text: "Ahmed will send the price offer to the client by Thursday." },
];
stack.ai.chat = (prompt, schema) => {
  if (schema === "analysis") return { title, overview: "The team agreed on the launch date.", key_points: [],
    decisions: [{ text: "Launch on 10 January", sources: [1] }], follow_ups: [], tasks: [{ text: "Send the price offer", owner: "Ahmed", due_on: "2027-01-07", sources: [2] }] };
  const n = Number(/(\d+)[^\n]*launch/i.exec(prompt.split("<sources>")[1] ?? "")?.[1] ?? 0);
  return n ? { found: true, statements: [{ text: "The launch is on 10 January.", sources: [n] }], suggestion: null } : { found: false, statements: [], suggestion: null };
};
// One session is already there, so asking and searching do not depend on the import step.
const api = createClient(stack.url, "sb_publishable_local", { auth: { persistSession: false } }), id = crypto.randomUUID(), path = `${user}/${id}/0.m4a`;
const ok = <T,>(r: { data: T; error: any }) => { if (r.error) throw new Error(JSON.stringify(r.error)); return r.data; };
ok(await api.auth.signInWithPassword({ email: "sara@example.com", password: "a-long-password" }) as any);
const workspace = (ok(await api.from("workspaces").select("id").eq("kind", "personal").single()) as any).id;
ok(await api.from("consents").insert({ kind: "processing", policy_version: "x" }));
ok(await api.from("sessions").insert({ id, workspace_id: workspace, title: "", source: "recording", language: null, started_at: new Date().toISOString(), time_zone: "Africa/Cairo", duration_ms: 60_000, chunk_count: 1, keep_audio: false }));
ok(await api.from("consents").insert({ kind: "recording", policy_version: "x", session_id: id }));
ok(await api.from("session_chunks").insert({ session_id: id, workspace_id: workspace, chunk_index: 0, path, ranges: [{ start: 0, end: 60_000 }] }));
ok(await api.storage.from("audio").upload(path, new Blob([new Uint8Array(5000)]), { contentType: "audio/mp4" }));
for (const [name, more] of [["transcribe", { chunk_index: 0 }], ["analyze", {}], ["embed", {}]] as const) ok(await api.functions.invoke(name, { body: { session_id: id, ...more } }));
await stack.db.query("delete from consents where kind = 'processing'"); // the phone has to ask for it
title = "From the phone";
console.log("ready", stack.url);
setInterval(async () => {
  const s = (await stack.db.query("select source, status, duration_ms, audio_deleted_at is not null as audio_deleted from sessions order by created_at")).rows;
  console.log(new Date().toISOString(), "files:", stack.files.size, "sessions:", JSON.stringify(s));
}, 10_000);
