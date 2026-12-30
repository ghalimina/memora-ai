// Run: node --test supabase/functions/_shared/ai.test.ts
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createAI, AllProvidersFailed, EMBEDDING_DIM } from "./ai.ts";

type Reply = { status?: number; body?: unknown; hang?: boolean };
const seen: { url: string; auth?: string; body: string }[] = [];
let handler: (url: string) => Reply = () => ({ status: 500 });
const server = createServer((req, res) => {
  const parts: Buffer[] = [];
  req.on("data", (c) => parts.push(c)).on("end", () => {
    seen.push({ url: req.url!, auth: req.headers.authorization, body: Buffer.concat(parts).toString("latin1") });
    const r = handler(req.url!);
    if (r.hang) return;
    res.writeHead(r.status ?? 200, { "content-type": "application/json" }).end(JSON.stringify(r.body ?? {}));
  });
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
after(() => { server.closeAllConnections(); server.close(); });
const base = `http://127.0.0.1:${(server.address() as any).port}`;
const env = {
  CLOUDFLARE_API_BASE: `${base}/cf`, CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "cf-t",
  GROQ_API_BASE: `${base}/groq`, GROQ_API_KEY: "gq-t", LOCAL_AI_URL: `${base}/pc/`, LOCAL_AI_TOKEN: "pc-t",
};
const answer = (content: string, finish_reason = "stop") => ({ body: { choices: [{ message: { content }, finish_reason }] } });
const quota: Reply = { status: 429, body: { errors: [{ code: 3036, message: "You have used up your daily free allocation" }] } };
const on = (h: typeof handler) => { seen.length = 0; handler = h; };
const hi = [{ role: "user" as const, content: "hi" }];

test("uses Cloudflare first and nothing else when it works", async () => {
  on(() => answer("ok"));
  const r = await createAI(env).chat(hi);
  assert.equal(r.provider, "cloudflare");
  assert.equal(seen.length, 1);
  assert.equal(seen[0].auth, "Bearer cf-t");
});

test("quota on Cloudflare moves to Groq, then to the PC", async () => {
  on((u) => u.startsWith("/pc") ? answer("from pc") : quota);
  const r = await createAI(env).chat(hi);
  assert.equal(r.provider, "local");
  assert.deepEqual(r.attempts.map((a) => [a.provider, a.quota]), [["cloudflare", true], ["groq", true]]);
  assert.equal(seen[2].url, "/pc/v1/chat/completions");
});

test("long prompts skip Groq without calling it", async () => {
  on((u) => u.startsWith("/pc") ? answer("pc") : { status: 500 });
  const r = await createAI(env).chat([{ role: "user", content: "م".repeat(20000) }]);
  assert.equal(r.provider, "local");
  assert.ok(!seen.some((s) => s.url.startsWith("/groq")));
});

test("embeddings never use Groq, and a wrong vector size is rejected", async () => {
  const vec = (n: number) => ({ body: { data: [{ index: 1, embedding: Array(n).fill(2) }, { index: 0, embedding: Array(n).fill(1) }] } });
  on((u) => u.startsWith("/cf") ? vec(768) : vec(EMBEDDING_DIM));
  const r = await createAI(env).embed(["a", "b"]);
  assert.equal(r.provider, "local");
  assert.equal(r.value[0][0], 1); // order follows the input, not the response
  assert.ok(!seen.some((s) => s.url.startsWith("/groq")));
});

test("transcription reads Cloudflare's wrapper and falls back with a file upload", async () => {
  const seg = { text: " أهلا ", segments: [{ start: 0, end: 1.5, text: " أهلا " }] };
  on(() => ({ body: { success: true, result: seg } }));
  const a = await createAI(env).transcribe(new Uint8Array([1, 2, 3]));
  assert.deepEqual(a.value.segments, [{ start: 0, end: 1.5, text: "أهلا" }]);
  assert.equal(JSON.parse(seen[0].body).audio, "AQID");
  on((u) => u.startsWith("/groq") ? { body: seg } : quota);
  const b = await createAI(env).transcribe(new Uint8Array([1, 2, 3]), { language: "ar" });
  assert.equal(b.provider, "groq");
  assert.match(seen[1].body, /name="language"\r\n\r\nar/);
  for (const [said, code] of [["English", "en"], ["arabic", "ar"], ["en", "en"], ["Some Language", undefined], [undefined, undefined]]) {
    on(() => ({ body: { ...seg, language: said } }));
    assert.equal((await createAI(env).transcribe(new Uint8Array([1]))).value.language, code, String(said));
  }
});

test("speech can have its own order and model", async () => {
  on(() => ({ body: { text: "أهلا", segments: [] } }));
  const own = createAI({ ...env, AI_TRANSCRIBE_ORDER: "groq,cloudflare", GROQ_TRANSCRIBE_MODEL: "whisper-large-v3" });
  assert.equal((await own.transcribe(new Uint8Array([1]), { language: "ar", prompt: "example" })).provider, "groq");
  assert.match(seen[0].body, /name="model"\r\n\r\nwhisper-large-v3\r\n/);
  assert.match(seen[0].body, /name="prompt"\r\n\r\nexample/);
  assert.equal(own.providers[0], "cloudflare", "chat keeps its order");
  assert.throws(() => createAI({ AI_TRANSCRIBE_ORDER: "grok" }), /AI_TRANSCRIBE_ORDER: unknown provider/);
});

test("broken JSON and cut-off answers are not accepted", async () => {
  on((u) => u.startsWith("/cf") ? answer("{oops") : u.startsWith("/groq") ? answer("{}", "length") : answer('{"a":1}'));
  const r = await createAI(env).chat(hi, { jsonSchema: { name: "x", schema: {} } });
  assert.equal(r.provider, "local");
  assert.deepEqual(r.attempts.map((a) => a.reason), ["invalid JSON", "answer cut off"]);
});

test("a hanging provider times out", async () => {
  on((u) => u.startsWith("/cf") ? { hang: true } : answer("ok"));
  const r = await createAI(env, { cloudTimeoutMs: 200 }).chat(hi);
  assert.equal(r.provider, "groq");
  assert.equal(r.attempts[0].reason, "timeout");
});

test("when all fail, the error says whether to wait for quota and leaks no content", async () => {
  on((u) => u.startsWith("/cf") ? quota : { status: 400, body: { error: "SECRET MEETING TEXT" } });
  await assert.rejects(createAI(env).chat(hi), (e: any) =>
    e instanceof AllProvidersFailed && e.quota && !e.message.includes("SECRET"));
});

test("missing keys skip a provider, and a typo in AI_ORDER is reported", () => {
  assert.deepEqual(createAI({ GROQ_API_KEY: "x" }).providers, ["groq"]);
  assert.throws(() => createAI({ AI_ORDER: "cloudflar" }), /unknown provider/);
});
