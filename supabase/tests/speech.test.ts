// The laptop's speech server (local-ai/speech.ts), with a stand-in for the speech program.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { speechServer } from "../../local-ai/speech.ts";
import { createAI } from "../functions/_shared/ai.ts";

const open: Server[] = [];
const listen = (s: Server) => new Promise<string>((ok) => { open.push(s); s.listen(0, "127.0.0.1", () => ok(`http://127.0.0.1:${(s.address() as any).port}`)); });
after(() => open.forEach((s) => { s.closeAllConnections(); s.close(); }));

let now = 0, most = 0, calls = 0, hold = Promise.resolve();
const engine = await listen(createServer((req, res) => {
  if (req.url === "/health") return void res.end("{}");
  req.resume().on("end", async () => {
    calls++; most = Math.max(most, ++now);
    await hold; now--;
    res.end(JSON.stringify({ text: "إزاي أساعدك؟ النت", language: "auto", duration: 2, segments: [{ words: [{ word: "إزاي", start: 0, end: 0.5 }, { word: "أساعدك؟", start: 0.5, end: 1 }, { word: "النت", start: 1.2, end: 2 }] }] }));
  });
}));
const token = "t".repeat(64), url = await listen(speechServer({ engine, token }));
const wav = (seconds: number) => { const b = new Uint8Array(44 + seconds * 32_000); b.set(new TextEncoder().encode("RIFF")); return b; };
const cloud = await listen(createServer((req, res) => { req.resume().on("end", () => res.end(JSON.stringify({ result: { text: "whisper", segments: [] } }))); }));
const ai = createAI({ LOCAL_AI_URL: url, LOCAL_AI_TOKEN: token, CLOUDFLARE_API_BASE: cloud, CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_API_TOKEN: "c", AI_ORDER: "cloudflare,groq", AI_TRANSCRIBE_ORDER: "local,cloudflare,groq" });

test("the laptop is used first and gives sentences with times", async () => {
  const r = await ai.transcribe(wav(2), { filename: "audio.wav" });
  assert.equal(r.provider, "local");
  assert.deepEqual(r.value.segments, [{ start: 0, end: 1, text: "إزاي أساعدك؟" }, { start: 1.2, end: 2, text: "النت" }]);
  assert.deepEqual(ai.providers, ["cloudflare"], "notes and answers do not go to the laptop");
});

test("a wrong token, another address and M4A are refused before the model is used", async () => {
  const before = calls, auth = { authorization: `Bearer ${token}` };
  assert.equal((await fetch(`${url}/v1/audio/transcriptions`, { method: "POST" })).status, 401);
  assert.equal((await fetch(`${url}/health`, { headers: { authorization: "Bearer x" } })).status, 401);
  assert.equal((await fetch(`${url}/load`, { method: "POST", headers: auth })).status, 404);
  assert.equal((await fetch(`${url}/health`, { headers: auth })).status, 200);
  assert.equal((await ai.transcribe(new Uint8Array(100), { filename: "audio.m4a" })).provider, "cloudflare");
  assert.equal(calls, before);
});

test("one job at a time, and what would wait too long goes to Whisper at once", async () => {
  let free = () => {};
  hold = new Promise((ok) => { free = ok; });
  most = 0;
  const three = [1, 2, 3].map(() => ai.transcribe(wav(35), { filename: "audio.wav" }));
  await new Promise((ok) => setTimeout(ok, 300));
  assert.equal((await ai.transcribe(wav(35), { filename: "audio.wav" })).provider, "cloudflare");
  free();
  assert.deepEqual((await Promise.all(three)).map((r) => r.provider), ["local", "local", "local"]);
  assert.equal(most, 1);
  assert.equal((await ai.transcribe(wav(35), { filename: "audio.wav" })).provider, "local", "the queue is empty again");
});

test("a laptop that is off or stuck leaves time for Whisper", async () => {
  const env = { LOCAL_AI_TOKEN: token, CLOUDFLARE_API_BASE: cloud, CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_API_TOKEN: "c", AI_TRANSCRIBE_ORDER: "local,cloudflare" };
  assert.equal((await createAI({ ...env, LOCAL_AI_URL: "http://127.0.0.1:9" }).transcribe(wav(1), { filename: "audio.wav" })).provider, "cloudflare");
  const stuck = await listen(createServer(() => {}));
  const r = await createAI({ ...env, LOCAL_AI_URL: stuck }, { budgetMs: 3000, cloudTimeoutMs: 1500 }).transcribe(wav(1), { filename: "audio.wav" });
  assert.deepEqual([r.provider, r.attempts[0].reason], ["cloudflare", "timeout"]);
});
