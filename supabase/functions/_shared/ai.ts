// One interface over free AI providers: Cloudflare, then Groq, then our own PC. Cohere only turns speech into text.
// Only fetch and web APIs are used, so it runs in Supabase Edge Functions (Deno) and in Node.

export type Env = Record<string, string | undefined>;
export type ProviderName = "cohere" | "cloudflare" | "groq" | "local";
export type Segment = { start: number; end: number; text: string };
export type Transcript = { text: string; segments: Segment[]; language?: string };
export type Message = { role: "system" | "user" | "assistant"; content: string };
/** `timeoutMs`: how long a cloud provider may take, when the usual limit is too short for a long answer. */
export type ChatOptions = { maxTokens?: number; timeoutMs?: number; jsonSchema?: { name: string; schema: unknown } };
export type TranscribeOptions = { filename?: string; mimeType?: string; language?: string; prompt?: string };
export type Attempt = { provider: ProviderName; reason: string; quota: boolean };
export type Result<T> = { value: T; provider: ProviderName; attempts: Attempt[] };

/** bge-m3 vector size. Cloudflare and the PC run the same model, so their vectors can share one index. */
export const EMBEDDING_DIM = 1024;
/** Groq's free plan allows 8K tokens a minute, prompt and answer together. */
const GROQ_MAX_TOKENS = 7500;
const GROQ_MAX_FILE_BYTES = 25 * 1024 * 1024;
const COHERE_MAX_FILE_BYTES = 25 * 1024 * 1024;
/** Cohere refuses M4A, which older versions of the app still send. */
const COHERE_TYPES: Record<string, string> = { wav: "audio/wav", mp3: "audio/mpeg", flac: "audio/flac", ogg: "audio/ogg" };

export class ProviderError extends Error {
  quota: boolean;
  constructor(message: string, quota = false) {
    super(message);
    this.quota = quota;
  }
}

/** Every provider failed. If `quota` is true, keep the session and retry it later (quota_waiting). */
export class AllProvidersFailed extends Error {
  attempts: Attempt[];
  quota: boolean;
  constructor(task: string, attempts: Attempt[]) {
    super(`${task}: no AI provider available (${attempts.map((a) => `${a.provider}: ${a.reason}`).join("; ") || "none configured"})`);
    this.attempts = attempts;
    this.quota = attempts.some((a) => a.quota);
  }
}

type Provider = {
  name: ProviderName;
  transcribe?: (audio: Uint8Array, o: TranscribeOptions, signal: AbortSignal) => Promise<Transcript>;
  chat?: (messages: Message[], o: ChatOptions, signal: AbortSignal) => Promise<string>;
  embed?: (texts: string[], signal: AbortSignal) => Promise<number[][]>;
};

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Deliberately high: Arabic uses more tokens per character than English. */
function estimateTokens(messages: Message[]): number {
  return Math.ceil(messages.reduce((n, m) => n + m.content.length, 0) / 2.5);
}

async function request(url: string, init: RequestInit): Promise<any> {
  const res = await fetch(url, init);
  if (!res.ok) {
    // The body may echo user content, so only a known error code is kept.
    const body = await res.text();
    const daily = body.includes("3036") || body.includes("daily free allocation");
    throw new ProviderError(`HTTP ${res.status}${daily ? " daily quota used up" : ""}`, res.status === 429);
  }
  return res.json();
}

const json = (token: string, body: unknown, signal: AbortSignal): RequestInit => ({
  method: "POST",
  headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
  body: JSON.stringify(body),
  signal,
});

/** Groq answers "English" where the others answer "en". The next part of a recording is sent with this code, so a name must not get through. */
function languageCode(v: unknown): string | undefined {
  const l = String(v ?? "").toLowerCase();
  return ({ english: "en", arabic: "ar" } as Record<string, string>)[l] ?? (/^[a-z]{2,3}$/.test(l) ? l : undefined);
}

function parseTranscript(r: any): Transcript {
  if (typeof r?.text !== "string") throw new ProviderError("unexpected transcription response");
  const segments = (r.segments ?? []).map((s: any) => ({ start: s.start ?? 0, end: s.end ?? 0, text: String(s.text ?? "").trim() }));
  return { text: r.text.trim(), segments, language: languageCode(r.language ?? r.transcription_info?.language) };
}

function openAiChat(url: string, token: string, model: string, extra: Record<string, unknown>) {
  return async (messages: Message[], o: ChatOptions, signal: AbortSignal) => {
    const body: Record<string, unknown> = { model, messages, temperature: 0.1, max_tokens: o.maxTokens ?? 1500, ...extra };
    if (o.jsonSchema) body.response_format = { type: "json_schema", json_schema: { ...o.jsonSchema, strict: true } };
    const r = await request(`${url}/chat/completions`, json(token, body, signal));
    const choice = r.choices?.[0];
    const text = choice?.message?.content;
    if (typeof text !== "string" || !text.trim()) throw new ProviderError("empty answer");
    if (choice.finish_reason === "length") throw new ProviderError("answer cut off");
    if (o.jsonSchema) {
      try { JSON.parse(text); } catch { throw new ProviderError("invalid JSON"); }
    }
    return text;
  };
}

function openAiEmbed(url: string, token: string, model: string) {
  return async (input: string[], signal: AbortSignal) => {
    const r = await request(`${url}/embeddings`, json(token, { model, input }, signal));
    const vectors = [...(r.data ?? [])].sort((a: any, b: any) => a.index - b.index).map((d: any) => d.embedding as number[]);
    if (vectors.length !== input.length || vectors.some((v) => v?.length !== EMBEDDING_DIM)) {
      throw new ProviderError("unexpected embedding shape");
    }
    return vectors;
  };
}

function openAiTranscribe(url: string, token: string, model: string) {
  return async (audio: Uint8Array, o: TranscribeOptions, signal: AbortSignal) => {
    const form = new FormData();
    form.set("file", new Blob([audio as BlobPart], { type: o.mimeType ?? "audio/mp4" }), o.filename ?? "audio.m4a");
    form.set("model", model);
    form.set("response_format", "verbose_json");
    if (o.language) form.set("language", o.language);
    if (o.prompt) form.set("prompt", o.prompt);
    return parseTranscript(await request(`${url}/audio/transcriptions`, {
      method: "POST", headers: { authorization: `Bearer ${token}` }, body: form, signal,
    }));
  };
}

type Word = { start: number; end: number; word: string };
/** Cohere times each word but gives no sentences. A new one starts at a clear pause, after a full stop, or when it gets long. */
export function wordsToSegments(words: Word[]): Segment[] {
  const out: Segment[] = [];
  for (const w of words) {
    const text = String(w.word ?? "").trim(), cur = out.at(-1);
    if (!text) continue;
    const pause = cur ? w.start - cur.end : 0;
    if (!cur || pause >= 0.7 || /[.!?؟]$/.test(cur.text) || (pause >= 0.3 && cur.text.length >= 60) || cur.text.length >= 200) out.push({ start: w.start, end: w.end, text });
    else { cur.text += ` ${text}`; cur.end = w.end; }
  }
  return out;
}

function cohere(env: Env): Provider | null {
  const token = env.COHERE_API_KEY;
  if (!token) return null;
  const base = env.COHERE_API_BASE ?? "https://api.cohere.com/v2";
  return {
    name: "cohere",
    transcribe: async (audio, o, signal) => {
      const type = COHERE_TYPES[o.filename?.split(".").pop()?.toLowerCase() ?? ""];
      if (!type) throw new ProviderError("file type not supported");
      if (audio.length > COHERE_MAX_FILE_BYTES) throw new ProviderError("file over 25 MB");
      const form = new FormData();
      form.set("model", env.COHERE_TRANSCRIBE_MODEL ?? "cohere-transcribe-2.0");
      form.set("language", o.language ?? "auto");
      form.set("response_format", "verbose_json");
      form.append("timestamp_granularities[]", "word");
      form.set("file", new Blob([audio as BlobPart], { type }), o.filename);
      const r = await request(`${base}/audio/transcriptions`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: form, signal });
      return { ...parseTranscript(r), segments: wordsToSegments(r.words ?? []) };
    },
  };
}

function cloudflare(env: Env): Provider | null {
  const id = env.CLOUDFLARE_ACCOUNT_ID, token = env.CLOUDFLARE_API_TOKEN;
  if (!id || !token) return null;
  const base = `${env.CLOUDFLARE_API_BASE ?? "https://api.cloudflare.com/client/v4"}/accounts/${id}/ai`;
  return {
    name: "cloudflare",
    transcribe: async (audio, o, signal) => {
      const r = await request(`${base}/run/@cf/openai/whisper-large-v3-turbo`, json(token, {
        audio: toBase64(audio), vad_filter: true, condition_on_previous_text: false,
        ...(o.language && { language: o.language }), ...(o.prompt && { initial_prompt: o.prompt }),
      }, signal));
      return parseTranscript(r.result ?? r);
    },
    chat: openAiChat(`${base}/v1`, token, env.CF_CHAT_MODEL ?? "@cf/google/gemma-4-26b-a4b-it", { chat_template_kwargs: { enable_thinking: false } }),
    embed: openAiEmbed(`${base}/v1`, token, "@cf/baai/bge-m3"),
  };
}

function groq(env: Env): Provider | null {
  const token = env.GROQ_API_KEY;
  if (!token) return null;
  const base = env.GROQ_API_BASE ?? "https://api.groq.com/openai/v1";
  const chat = openAiChat(base, token, env.GROQ_CHAT_MODEL ?? "openai/gpt-oss-120b", { reasoning_effort: "low" });
  const transcribe = openAiTranscribe(base, token, env.GROQ_TRANSCRIBE_MODEL ?? "whisper-large-v3-turbo");
  return {
    name: "groq",
    transcribe: async (audio, o, signal) => {
      if (audio.length > GROQ_MAX_FILE_BYTES) throw new ProviderError("file over 25 MB");
      return transcribe(audio, o, signal);
    },
    chat: async (messages, o, signal) => {
      if (estimateTokens(messages) + (o.maxTokens ?? 1500) > GROQ_MAX_TOKENS) throw new ProviderError("prompt too long for the free plan");
      return chat(messages, o, signal);
    },
    // No embed: Groq has no bge-m3, and vectors from another model would break search.
  };
}

function local(env: Env): Provider | null {
  const url = env.LOCAL_AI_URL?.replace(/\/+$/, ""), token = env.LOCAL_AI_TOKEN;
  if (!url || !token) return null;
  return {
    name: "local",
    transcribe: openAiTranscribe(`${url}/v1`, token, "large-v3-turbo"),
    chat: openAiChat(`${url}/v1`, token, env.LOCAL_CHAT_MODEL ?? "gemma4-text", { reasoning_effort: "none" }),
    embed: openAiEmbed(`${url}/v1`, token, "bge-m3"),
  };
}

const FACTORIES: Record<ProviderName, (env: Env) => Provider | null> = { cohere, cloudflare, groq, local };

/** `budgetMs` covers all attempts together. Supabase stops a free function after 150 s. */
export function createAI(env: Env, { budgetMs = 135_000, cloudTimeoutMs = 45_000 } = {}) {
  const inOrder = (setting: string, value: string) => value.split(",").map((s) => s.trim()).filter(Boolean).map((name) => {
    const make = FACTORIES[name as ProviderName];
    if (!make) throw new Error(`${setting}: unknown provider "${name}"`);
    return make(env);
  }).filter((p): p is Provider => p !== null);
  const providers = inOrder("AI_ORDER", env.AI_ORDER || "cloudflare,groq,local");
  // Speech can have its own order, because the most accurate free speech model is not at the first provider.
  const listeners = env.AI_TRANSCRIBE_ORDER ? inOrder("AI_TRANSCRIBE_ORDER", env.AI_TRANSCRIBE_ORDER) : providers;

  async function run<T>(task: "transcribe" | "chat" | "embed", call: (p: Provider, s: AbortSignal) => Promise<T> | undefined, timeoutMs = cloudTimeoutMs): Promise<Result<T>> {
    const attempts: Attempt[] = [];
    const deadline = Date.now() + budgetMs;
    const able = (task === "transcribe" ? listeners : providers).filter((p) => p[task]);
    for (const [i, p] of able.entries()) {
      const left = deadline - Date.now();
      if (left < 1000) break;
      // Our own computer is slower and gets all the time there is, but the next provider must still have its turn.
      const ms = p.name === "local" ? (i < able.length - 1 ? Math.max(1000, left - timeoutMs) : left) : Math.min(left, timeoutMs);
      try {
        return { value: (await call(p, AbortSignal.timeout(ms)))!, provider: p.name, attempts };
      } catch (e) {
        const known = e instanceof ProviderError;
        const reason = known ? e.message : (e as Error)?.name === "TimeoutError" ? "timeout" : "unreachable or invalid response";
        attempts.push({ provider: p.name, reason, quota: known && e.quota });
      }
    }
    throw new AllProvidersFailed(task, attempts);
  }

  return {
    providers: providers.map((p) => p.name),
    transcribe: (audio: Uint8Array, o: TranscribeOptions = {}) => run("transcribe", (p, s) => p.transcribe?.(audio, o, s)),
    chat: (messages: Message[], o: ChatOptions = {}) => run("chat", (p, s) => p.chat?.(messages, o, s), o.timeoutMs),
    embed: (texts: string[]) => run("embed", (p, s) => p.embed?.(texts, s)),
  };
}
