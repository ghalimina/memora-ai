// Puts this laptop's speech to text online for the live app: starts speech.ts, opens a free Cloudflare tunnel,
// and tells our Supabase server the new address, which changes at every start.
// Start: node local-ai/online.ts <project ref>   Needs cloudflared, and one earlier `npx supabase login`.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ref = process.argv[2] ?? "";
if (!/^[a-z]{20}$/.test(ref)) { console.error("Usage: node local-ai/online.ts <Supabase project ref>"); process.exit(1); }
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

const children: ChildProcess[] = [];
function run(name: string, command: string, args: string[], stdio: "inherit" | "pipe") {
  const c = spawn(command, args, { stdio: ["ignore", stdio, stdio] });
  c.on("error", (e) => { console.error(`${name} did not start: ${e.message}`); process.exit(1); });
  c.on("exit", () => { console.error(`${name} stopped. Run this command again.`); process.exit(1); });
  children.push(c);
  return c;
}
process.on("exit", () => children.forEach((c) => c.kill()));
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(s, () => process.exit(0));

run("Speech to text", process.execPath, [at("speech.ts")], "inherit");
const tunnel = run("The tunnel", "cloudflared", ["tunnel", "--no-autoupdate", "--url", "http://127.0.0.1:8787"], "pipe");
const url = await new Promise<string>((ok) => {
  let seen = "";
  for (const s of [tunnel.stdout!, tunnel.stderr!]) s.on("data", (d) => {
    seen = (seen + d).slice(-20_000);
    const m = seen.match(/https:\/\/[a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com/);
    if (m) ok(m[0]);
  });
});

const token = readFileSync(at("../.local/token.txt"), "utf8").trim();
const healthy = () => fetch(`${url}/health`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);
// Cloudflare can take many minutes to publish a new address (cloudflared issue 1835). It is looked up over HTTPS first:
// asking the normal way too early makes this network remember "does not exist".
const published = () => fetch(`https://cloudflare-dns.com/dns-query?name=${new URL(url).hostname}&type=A`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(5000) })
  .then((r) => r.json()).then((j: any) => j.Answer?.length > 0, () => false);
console.log("Waiting for Cloudflare to publish the address. This can take up to 30 minutes. Whisper online does the work until then.");
const began = Date.now(), end = began + 30 * 60_000;
while (Date.now() < end && !(await published())) await wait(10_000);
console.log(`Published or given up after ${Math.round((Date.now() - began) / 1000)} seconds.`);
let ready = false;
for (let i = 0; i < 40 && !(ready = await healthy()); i++) await wait(3000);
if (!ready) { console.error("The tunnel opened, but the laptop did not answer through it. The server was not changed."); process.exit(1); }

// In a file, not on the command line, where other programs could read the token.
const settings = at("../.local/speech.env");
writeFileSync(settings, `LOCAL_AI_URL=${url}\nLOCAL_AI_TOKEN=${token}\nAI_ORDER=cloudflare,groq\nAI_TRANSCRIBE_ORDER=local,cloudflare,groq\n`);
const saved = spawnSync(`npx --yes supabase secrets set --env-file "${settings}" --remote=${ref} --yes`, { shell: true, encoding: "utf8" });
rmSync(settings);
if (saved.status !== 0) { console.error("Supabase was not updated:", (saved.stderr || saved.stdout).replaceAll(token, "***").slice(-500)); process.exit(1); }
console.log("\nREADY: the live app now uses this laptop for speech to text.\nKeep this window open and the laptop awake. When it is closed, Whisper online takes over by itself.");
