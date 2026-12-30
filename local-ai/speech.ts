// Speech to text on our own laptop, without a graphics card: Cohere Transcribe 2.0 (open model), run by CrispASR.
// Start: node local-ai/speech.ts   (Node 24, nothing to install. The files go in .local/speech, see README.md)
// It listens on this computer only, needs a token on every call, and never logs audio or text.
// The speech program writes each part to a temporary file and deletes it. That folder is also emptied at every start and stop.
import { spawn } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { constants, setPriority } from "node:os";
import { fileURLToPath } from "node:url";
import { wordsToSegments } from "../supabase/functions/_shared/ai.ts";

const MAX_BYTES = 25 * 1024 * 1024;
const BYTES_PER_SECOND = 32_000; // 16 kHz mono WAV, the only thing the app sends
/** About 80 seconds of work on a laptop. The server gives up after 90, so anything more is refused at once and Whisper takes it. */
export const MAX_WAITING_SECONDS = 110;

const digest = (s: string) => createHash("sha256").update(s).digest();

export function speechServer({ engine, token }: { engine: string; token: string }) {
  let waiting = 0, last: Promise<unknown> = Promise.resolve();
  const send = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body)); };

  async function read(req: IncomingMessage): Promise<Buffer | null> {
    const parts: Buffer[] = [];
    let size = 0;
    for await (const p of req) { size += p.length; if (size > MAX_BYTES) return null; parts.push(p); }
    return Buffer.concat(parts);
  }

  async function hear(file: Blob, language: string) {
    const form = new FormData();
    form.set("file", file, "audio.wav");
    form.set("language", language);
    form.set("response_format", "verbose_json");
    form.set("timestamp_granularities[]", "word");
    const r = await fetch(`${engine}/v1/audio/transcriptions`, { method: "POST", body: form });
    if (!r.ok) throw new Error(`engine ${r.status}`);
    const j: any = await r.json();
    return { text: String(j.text ?? ""), language: j.language, duration: j.duration, segments: wordsToSegments((j.segments ?? []).flatMap((s: any) => s.words ?? [])) };
  }

  return createServer(async (req, res) => {
    try {
      if (!timingSafeEqual(digest(req.headers.authorization ?? ""), digest(`Bearer ${token}`))) return send(res, 401, { error: "unauthorized" });
      if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: (await fetch(`${engine}/health`)).ok, waiting });
      if (req.method !== "POST" || req.url !== "/v1/audio/transcriptions") return send(res, 404, { error: "not found" });
      const body = await read(req);
      if (!body) return send(res, 413, { error: "file over 25 MB" });
      const form = await new Response(new Uint8Array(body), { headers: { "content-type": req.headers["content-type"] ?? "" } }).formData().catch(() => null);
      const file = form?.get("file");
      if (!(file instanceof Blob)) return send(res, 400, { error: "no file" });
      if (Buffer.from(await file.slice(0, 4).arrayBuffer()).toString("latin1") !== "RIFF") return send(res, 415, { error: "only WAV" });
      const seconds = file.size / BYTES_PER_SECOND;
      if (waiting + seconds > MAX_WAITING_SECONDS) return send(res, 503, { error: "busy" });
      waiting += seconds;
      // One at a time: two together would each take twice as long and need more memory.
      const job = last.then(() => (res.destroyed ? null : hear(file, String(form!.get("language") || "auto"))));
      last = job.catch(() => {}).finally(() => { waiting = Math.max(0, Math.round((waiting - seconds) * 1000) / 1000); });
      const heard = await job;
      if (heard) send(res, 200, heard);
    } catch (e) {
      console.error("failed:", (e as Error).name);
      if (!res.headersSent) send(res, 502, { error: "could not transcribe" });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const local = fileURLToPath(new URL("../.local/", import.meta.url)), folder = `${local}speech/`, tokenFile = `${local}token.txt`, temp = `${folder}temp`;
  const clear = () => { try { rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* still in use: the next start empties it */ } };
  const program = `${folder}crispasr.exe`, model = `${folder}cohere-transcribe-2-q5_k.gguf`;
  for (const f of [program, model]) if (!existsSync(f)) { console.error(`Missing: ${f}`); process.exit(1); }
  mkdirSync(local, { recursive: true });
  if (!existsSync(tokenFile)) writeFileSync(tokenFile, randomBytes(32).toString("hex"));
  clear();
  mkdirSync(temp, { recursive: true });
  const child = spawn(program, ["--server", "--host", "127.0.0.1", "--port", "8788", "-m", model, "-l", "auto", "-t", "4"], { stdio: "ignore", env: { ...process.env, TEMP: temp, TMP: temp } });
  child.on("spawn", () => { try { setPriority(child.pid!, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* it only keeps the laptop pleasant to use */ } });
  child.on("error", (e) => { console.error("The speech program did not start:", e.message); process.exit(1); });
  child.on("exit", (code) => { console.error(`The speech program stopped (${code}).`); process.exit(1); });
  process.on("exit", () => { child.kill(); clear(); });
  for (const s of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(s, () => process.exit(0));
  speechServer({ engine: "http://127.0.0.1:8788", token: readFileSync(tokenFile, "utf8").trim() })
    .listen(8787, "127.0.0.1", () => console.log("Speech to text: http://127.0.0.1:8787 (token in .local/token.txt). Keep this window open. Ctrl+C stops it."));
}
