// Films the app answering from a real sound file, without a phone, an account or a paid service.
// Real: the app, the database rules, the server code, speech to text, the notes and the answers (our own PC runs the models).
// Local stand-ins: sign-in and file storage. A phone also records, removes silence and tells speakers apart. This does not show that.
//
// Needs: local-ai/start.ps1 running, ffmpeg, and the web build for port 54999 (see README).
// Run from the project root: POSTGREST=... node apps/mobile/e2e/record-demo.ts <conversation.m4a> <lines.json> <output folder>
// lines.json: [{ "who": "سلمى", "text": "...", "start": 0, "end": 3.2 }]
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import puppeteer, { type Frame } from "puppeteer-core";
import { startStack } from "../../../supabase/tests/stack.ts";

const [audioFile, linesFile, out] = process.argv.slice(2);
if (!out) throw new Error("Give the sound file, the lines file and the output folder.");
const root = fileURLToPath(new URL("../../../", import.meta.url)), dist = fileURLToPath(new URL("../dist/", import.meta.url));
const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const EMAIL = "salma@example.com", PASSWORD = "a-long-password", WORKSPACE = "نور للتصميم";
const lines: { who: string; text: string; start: number; end: number }[] = JSON.parse(await readFile(linesFile, "utf8"));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const check = <T,>(r: { data: T; error: any }): T => { if (r.error) throw new Error(JSON.stringify(r.error)); return r.data; };
await mkdir(out, { recursive: true });

const stack = await startStack(54999);
// From here the server code calls the real models instead of the test answers.
Object.assign(process.env, {
  LOCAL_AI_URL: process.env.REAL_AI_URL ?? "http://127.0.0.1:8787", LOCAL_CHAT_MODEL: process.env.REAL_CHAT_MODEL ?? "gemma4-text",
  LOCAL_AI_TOKEN: process.env.REAL_AI_TOKEN ?? (await readFile(`${root}.local/token.txt`, "utf8")).trim(),
});

const STAGE = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;width:1600px;height:900px;overflow:hidden;background:#0e1514;color:#eef4f2;font-family:"Segoe UI",Tahoma,sans-serif;display:grid;grid-template-columns:1fr 520px;align-items:center}
#side{padding:0 90px 0 40px}#step{color:#7fd1c0;font-size:24px;margin:0 0 14px}h1{font-size:50px;line-height:1.35;margin:0 0 18px;font-weight:650;text-wrap:balance}#info{font-size:27px;line-height:1.7;color:#b9c7c3;margin:0;white-space:pre-line}
#said{margin-top:26px;display:grid;gap:12px;font-size:28px;line-height:1.55}#said b{color:#7fd1c0}#said div{opacity:.38}#said .now{opacity:1}
iframe{width:400px;height:836px;border:0;border-radius:34px;box-shadow:0 0 0 10px #22302d;background:#111}#phone{display:grid;place-items:center}</style>
<div id="side"><p id="step"></p><h1 id="title"></h1><p id="info"></p><div id="said"></div></div><div id="phone"><iframe id="app"></iframe></div></html>`;
const site = createServer(async (req, res) => {
  const p = decodeURIComponent(req.url!.split("?")[0]);
  const data = p === "/stage" ? STAGE : await readFile(dist + p).catch(() => null) ?? await readFile(`${dist}index.html`);
  const type = { js: "text/javascript", css: "text/css", png: "image/png", ttf: "font/ttf", wasm: "application/wasm" }[p.split(".").pop()!] ?? "text/html; charset=utf-8";
  res.writeHead(200, { "content-type": type, "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "credentialless" }).end(data);
});
await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(site.address() as any).port}`;

const user = (await stack.addUser(EMAIL, PASSWORD)).id;
const api = createClient(stack.url, "sb_publishable_local", { auth: { persistSession: false } });
check(await api.auth.signInWithPassword({ email: EMAIL, password: PASSWORD }) as any);
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 900, deviceScaleFactor: 1 });
await page.evaluateOnNewDocument(() => {
  localStorage.setItem("lang", "ar");
  // Shows where the app is pressed.
  addEventListener("pointerdown", (e) => {
    const d = document.createElement("div");
    d.style.cssText = `position:fixed;left:${e.clientX - 20}px;top:${e.clientY - 20}px;width:40px;height:40px;border-radius:50%;background:#7fd1c099;z-index:99999;pointer-events:none;transition:.6s;`;
    document.body.append(d); requestAnimationFrame(() => { d.style.opacity = "0"; d.style.transform = "scale(1.8)"; }); setTimeout(() => d.remove(), 700);
  }, true);
});
await page.goto(`${base}/stage`);
const app = async (): Promise<Frame> => (await (await page.$("#app"))!.contentFrame())!;
const open = async () => { await page.evaluate((u) => { document.querySelector<HTMLIFrameElement>("#app")!.src = u; }, `${base}/?${Date.now()}`); await wait(2500); };

const text = async () => (await app()).evaluate(() => document.body.innerText);
const sees = async (s: string, timeout = 8000) => { await (await app()).waitForFunction((x) => document.body.innerText.includes(x), { timeout }, s).catch(async () => { throw new Error(`"${s}" not on screen:\n${(await text()).slice(0, 900)}`); }); };
async function press(label: string, starts = false) {
  const find = (x: string, s: boolean) => { const all = [...document.querySelectorAll<HTMLElement>("[aria-label],a,button,[role=tab]")].filter((e) => { const l = e.getAttribute("aria-label") ?? "", i = e.innerText.trim(); return (s ? l.startsWith(x) || i.startsWith(x) : l === x || i === x) && e.checkVisibility() && !e.closest("[aria-hidden=true],[inert]") && e.getBoundingClientRect().width > 0; }); return s ? all[0] : all.at(-1); };
  const h = await (await app()).waitForFunction(find, { timeout: 8000 }, label, starts).catch(async () => { throw new Error(`no "${label}" to press:\n${(await text()).slice(0, 900)}`); });
  await (h as any).evaluate((e: HTMLElement) => e.scrollIntoView({ block: "center" }));
  await wait(350); await (h as any).click();
}
async function fill(label: string, value: string, delay = 45) {
  const e = (await (await app()).waitForSelector(`input[aria-label="${label}"], textarea[aria-label="${label}"]`, { visible: true }))!;
  await e.click({ count: 3 }); await e.type(value, { delay });
}
const say = (step: string, title: string, info = "") => page.evaluate((s, t, i) => { document.querySelector("#step")!.textContent = s; document.querySelector("#title")!.textContent = t; document.querySelector("#info")!.textContent = i; document.querySelector("#said")!.innerHTML = ""; }, step, title, info);

// Each scene is one file, so long waits are left out. The real time is written on the screen instead.
const scenes: string[] = [];
let voiceScene = -1, voiceAt = 0;
async function scene(name: string, run: () => Promise<void>) {
  const path = `${out}/${String(scenes.length).padStart(2, "0")}-${name}.webm` as `${string}.webm`;
  const film = await page.screencast({ path });
  scenes.push(path);
  try { await run(); } finally { await film.stop(); }
  await page.screenshot({ path: path.replace(".webm", ".png") });
  console.log("filmed", name);
}
const log: Record<string, unknown> = { made: new Date().toISOString(), speech: "computer voices", models: { speech: "whisper large-v3-turbo", chat: process.env.LOCAL_CHAT_MODEL, search: "bge-m3" } };
try {
  await open();
  await scene("start", async () => {
    await say("MEMORA AI", "من كلام مسموع، لملخص ومهام وإجابات بمصدرها", "التطبيق والسيرفر والذكاء الاصطناعي شغالين فعلًا، على جهازنا ومن غير أي خدمة مدفوعة.\nأصوات المحادثة متولدة بالكمبيوتر، والأسامي متألفة.\nالتسجيل من الموبايل نفسه بيتصوّر لوحده.");
    await wait(6500);
  });
  await scene("sign-in", async () => {
    await say("1", "دخول، وبعده موافقة واضحة", "مفيش أي حاجة بتتعالج قبل الموافقة.");
    await press("عندي حساب"); await fill("الإيميل", EMAIL, 25); await fill("كلمة السر", PASSWORD, 25); await press("دخول");
    await sees("قبل أول تسجيل"); await wait(4000); await press("موافق"); await sees("لسه مفيش ذكريات"); await wait(1200);
  });
  await scene("workspace", async () => {
    await say("2", "مساحة منفصلة لكل شغل", "الشغل في ناحية، والشخصي في ناحية.");
    await press("المساحة: شخصي"); await wait(900); await press("مساحة شغل جديدة"); await fill("اسم الشركة أو المشروع", WORKSPACE); await press("إنشاء"); await wait(2000);
  });
  const ws = (check(await api.from("workspaces").select("id").eq("name", WORKSPACE).single()) as any).id;
  await open();
  if (!(await text()).includes(WORKSPACE)) { await press("المساحة: شخصي"); await press(WORKSPACE); }
  await scene("conversation", async () => {
    await say("3", "المحادثة", "");
    voiceScene = scenes.length - 1;
    const from = Date.now(); voiceAt = 0.4; await wait(400);
    for (const [i, l] of lines.entries()) {
      const left = l.start * 1000 - (Date.now() - from - 400); if (left > 0) await wait(left);
      await page.evaluate((all, now) => { document.querySelector("#said")!.innerHTML = all.map((x: any, k: number) => `<div class="${k === now ? "now" : ""}"><b>${x.who}:</b> ${x.text}</div>`).slice(Math.max(0, now - 3), now + 1).join(""); }, lines, i);
    }
    await wait(Math.max(0, lines.at(-1)!.end * 1000 - (Date.now() - from - 400)) + 700);
  });

  const id = crypto.randomUUID(), bytes = await readFile(audioFile), ext = audioFile.split(".").pop()!, path = `${user}/${id}/0.${ext}`;
  const length = Math.round(Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", audioFile])) * 1000);
  check(await api.from("sessions").insert({ id, workspace_id: ws, title: "", source: "upload", language: "ar", started_at: new Date().toISOString(), time_zone: "Africa/Cairo", duration_ms: length, chunk_count: 1, keep_audio: false }));
  check(await api.from("consents").insert({ kind: "recording", policy_version: "demo", session_id: id }));
  check(await api.from("session_chunks").insert({ session_id: id, workspace_id: ws, chunk_index: 0, path, ranges: [{ start: 0, end: length }] }));
  check(await api.storage.from("audio").upload(path, bytes, { contentType: "audio/mp4" }));
  const took: Record<string, number> = {};
  for (const fn of ["transcribe", "analyze", "embed"]) {
    const t = Date.now(), r = await api.functions.invoke(fn, { body: { session_id: id, chunk_index: 0 } });
    if (r.error) throw new Error(`${fn}: ${await (r.error as any).context?.text?.()}`);
    took[fn] = Math.round((Date.now() - t) / 100) / 10; console.log(fn, took[fn], JSON.stringify(r.data));
  }
  Object.assign(log, { audio_seconds: Math.round(length / 1000), took_seconds: took, audio_files_left: stack.files.size });
  await open();
  const s = check(await api.from("sessions").select("title, segments(text, ordinal), summaries(overview, key_points, follow_ups), decisions(text), tasks(title, owner_name, due_on)").eq("id", id).single()) as any;
  log.notes = s;

  await scene("notes", async () => {
    await say("4", "الملخص والقرارات والمهام", `الوقت الحقيقي على جهازنا: ${Math.round(took.transcribe)} ثانية لتحويل الصوت لنص، و${Math.round(took.analyze)} ثانية للملاحظات.\nالصوت اتمسح أول ما النص اتحفظ.`);
    await wait(1500); await press(s.title); await sees("الصوت اتمسح"); await wait(5000);
    await (await app()).evaluate(() => { const l = [...document.querySelectorAll<HTMLElement>("*")].filter((e) => e.scrollHeight > e.clientHeight + 80 && /auto|scroll/.test(getComputedStyle(e).overflowY)).at(-1); l?.scrollBy({ top: 420, behavior: "smooth" }); });
    await wait(5000);
  });
  await scene("source", async () => {
    await say("5", "كل معلومة ومعاها الجملة اللي جت منها", "دوسة واحدة بتفتح مكانها في النص.");
    await press("المصدر", true); await wait(5500);
  });
  await open();
  await scene("tasks", async () => {
    await say("6", "المهام: مين، وهيعمل إيه، وإمتى", "طلعت لوحدها من الكلام.");
    await press("المهام"); await wait(5500);
  });
  const asked: unknown[] = []; log.questions = asked;
  const ask = async (q: string) => {
    await fill("اسأل عن المساحة دي", q); await press("ابعت");
    const t = Date.now(); let row: any;
    while (Date.now() - t < 100_000) { await wait(300); row = (await api.from("chat_messages").select("id, role, content, grounded, citations").order("created_at", { ascending: false }).order("role").limit(1)).data?.[0]; if (row?.role === "assistant" && (asked.at(-1) as any)?.row !== JSON.stringify(row) && !(await text()).includes("بدوّر في ذاكرتك")) break; }
    asked.push({ q, seconds: Math.round((Date.now() - t) / 100) / 10, answer: row?.content || "ملقتش ده", grounded: row?.grounded, quotes: row?.citations?.flat().map((c: any) => c.quote), row: JSON.stringify(row) });
    console.log(q, "->", JSON.stringify(row?.content), row?.grounded);
  };
  await scene("ask", async () => {
    await say("7", "اسأل بكلامك العادي", "الإجابة من الكلام اللي اتقال بس، ومعاها المصدر.");
    await press("اسأل"); await wait(700);
    for (const q of ["الإطلاق إمتى؟", "الميزانية كام؟", "مين هيصلح صفحة الدفع؟", "مين هيبعت عرض السعر، وإمتى؟"]) { await ask(q); await wait(3800); }
  });
  await scene("not-said", async () => {
    await say("8", "ولو متقالش، بيقول إنه ملقاش", "التطبيق مبيألفش إجابة.");
    await ask("رقم تليفون العميل كام؟"); await sees("ملقتش ده"); await wait(4500);
  });
  await scene("separate", async () => {
    await say("9", "المساحة الشخصية متشوفش كلام الشغل", "نفس السؤال، ومفيش إجابة. الفصل متنفذ في قاعدة البيانات نفسها.");
    await press(`المساحة: ${WORKSPACE}`); await wait(700); await press("شخصي"); await wait(900); await ask("الميزانية كام؟"); await sees("ملقتش ده"); await wait(4500);
  });
  await scene("end", async () => { await say("MEMORA AI", "افتكر اللي اتقال، ومعاه الجملة اللي بتثبته", "تكلفة التشغيل: صفر."); await wait(3500); });
} finally {
  for (const a of (log.questions as any[]) ?? []) delete a.row;
  await writeFile(`${out}/result.json`, JSON.stringify(log, null, 2));
  await browser.close(); site.close(); await stack.stop();
}

// One 1080p file. The conversation's sound is placed at the moment its scene starts.
const seconds = (f: string) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "packet=pts_time", "-of", "csv=p=0", f], { encoding: "utf8", maxBuffer: 1e8 }).trim().split(/\s+/).at(-1)!.replace(",", ""));
const before = Math.round((scenes.slice(0, voiceScene).reduce((n, f) => n + seconds(f), 0) + voiceAt) * 1000);
execFileSync("ffmpeg", ["-v", "error", "-y", ...scenes.flatMap((f) => ["-i", f]), "-i", audioFile, "-filter_complex",
  `${scenes.map((_, i) => `[${i}:v]fps=30,scale=1920:1080,setsar=1,setpts=PTS-STARTPTS[v${i}]`).join(";")};${scenes.map((_, i) => `[v${i}]`).join("")}concat=n=${scenes.length}:v=1[v];[${scenes.length}:a]adelay=${before}:all=1,apad[a]`,
  "-map", "[v]", "-map", "[a]", "-shortest", "-c:v", "libx264", "-crf", "21", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", `${out}/memora-demo.mp4`]);
console.log(`Made ${out}/memora-demo.mp4`);
process.exit(0);
