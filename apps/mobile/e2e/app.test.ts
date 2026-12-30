// Uses the app in Chrome as a person would, against the local stack. Needs the web build made for port 54999
// (see README). Run from the project root: POSTGREST=... node --test apps/mobile/e2e/app.test.ts
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { startStack, type Stack } from "../../../supabase/tests/stack.ts";

const dist = fileURLToPath(new URL("../dist/", import.meta.url)), shots = process.env.SHOTS;
const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const EMAIL = "sara@example.com", PASSWORD = "a-long-password";
let stack: Stack, site: Server, base: string, browser: Browser, api: SupabaseClient, user: string, business: string;
const session = crypto.randomUUID();
const check = <T,>(r: { data: T; error: any }): T => { if (r.error) throw new Error(JSON.stringify(r.error)); return r.data; };

before(async () => {
  stack = await startStack(54999);
  site = createServer(async (req, res) => {
    const p = decodeURIComponent(req.url!.split("?")[0]);
    const data = await readFile(dist + p).catch(() => null) ?? await readFile(`${dist}index.html`);
    const type = { js: "text/javascript", css: "text/css", png: "image/png", ttf: "font/ttf", wasm: "application/wasm" }[p.split(".").pop()!] ?? "text/html";
    res.writeHead(200, { "content-type": type, "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "credentialless" }).end(data);
  });
  await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(site.address() as any).port}`;
  if (shots) await mkdir(shots, { recursive: true });

  user = (await stack.addUser(EMAIL, PASSWORD)).id;
  api = createClient(stack.url, "sb_publishable_local", { auth: { persistSession: false } });
  check(await api.auth.signInWithPassword({ email: EMAIL, password: PASSWORD }) as any);
  stack.ai.transcript = [
    { start: 0, end: 4, text: "We agreed the launch is on the tenth of January." },
    { start: 5, end: 9, text: "Ahmed will send the price offer to the client by Thursday." },
    { start: 10, end: 14, text: "الميزانية خمسين ألف جنيه، وسارة هتراجع العقد." },
  ];
  stack.ai.chat = (prompt, schema) => {
    if (schema === "analysis") return { title: "Launch planning", overview: "The team agreed on the launch date and the budget.", key_points: [{ text: "الميزانية خمسين ألف جنيه", sources: [3] }],
      decisions: [{ text: "Launch on 10 January", sources: [1] }], follow_ups: [], tasks: [{ text: "Send the price offer", owner: "Ahmed", due_on: "2026-01-02", sources: [2] }] };
    const n = Number(/(\d+)[^\n]*(?:launch|الميزانية)/i.exec(prompt.split("<sources>")[1] ?? "")?.[1] ?? 0);
    return n ? { found: true, statements: [{ text: "The launch is on 10 January.", sources: [n] }], suggestion: null } : { found: false, statements: [], suggestion: null };
  };
  browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
});
after(async () => { await browser?.close(); site?.close(); await stack?.stop(); });

const text = (p: Page) => p.evaluate(() => document.body.innerText);
const sees = (p: Page, s: string) => p.waitForFunction((x) => document.body.innerText.includes(x), { timeout: 6000 }, s).catch(async () => { if (shots) await p.screenshot({ path: `${shots}/failed.png` }); throw new Error(`"${s}" not on screen:\n${(await text(p)).slice(0, 900)}`); });
/** Presses the visible control that has this exact label. */
async function press(p: Page, label: string) {
  const find = (x: string) => [...document.querySelectorAll<HTMLElement>("[aria-label],a,button,[role=tab]")].findLast((e) => (e.getAttribute("aria-label") === x || e.innerText.trim() === x) && e.checkVisibility() && !e.closest("[aria-hidden=true],[inert]") && e.getBoundingClientRect().width > 0);
  const h = await p.waitForFunction(find, { timeout: 8000 }, label).catch(async () => { throw new Error(`no "${label}" to press:\n${(await text(p)).slice(0, 900)}`); });
  await (h as any).evaluate((e: HTMLElement) => e.scrollIntoView({ block: "center" }));
  await (h as any).click();
}
const fill = async (p: Page, label: string, value: string) => { const e = await p.waitForSelector(`input[aria-label="${label}"], textarea[aria-label="${label}"]`, { visible: true }); await e!.click({ count: 3 }); await e!.type(value); };
async function shot(p: Page, name: string) {
  await new Promise((r) => setTimeout(r, 350));
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${name} scrolls sideways`);
  assert.doesNotMatch(await text(p), /\b(undefined|null|NaN|Invalid Date)\b|\[object/, name);
  if (shots) await p.screenshot({ path: `${shots}/app-${name}.png` });
}
async function open(lang: "en" | "ar", path = "/") {
  const p = await (await browser.createBrowserContext()).newPage();
  (p as any).problems = [];
  p.on("pageerror", (e: any) => { (p as any).problems.push(e.message); console.log("page error:", e.stack?.slice(0, 600) ?? e); });
  p.on("console", (m) => { if (m.type() === "error") console.log("console:", m.text().slice(0, 400)); });
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await p.evaluateOnNewDocument((l) => { if (!localStorage.getItem("lang")) localStorage.setItem("lang", l); }, lang);
  await p.goto(base + path);
  return p;
}
async function signedIn(lang: "en" | "ar") {
  const p = await open(lang), [have, email, password, enter] = lang === "en" ? ["I have an account", "Email", "Password", "Sign in"] : ["عندي حساب", "الإيميل", "كلمة السر", "دخول"];
  await press(p, have); await fill(p, email, EMAIL); await fill(p, password, PASSWORD); await press(p, enter);
  return p;
}

test("a new user signs in and must agree before anything else", async () => {
  const p = await open("en");
  await sees(p, "Record a conversation"); await shot(p, "welcome");
  await press(p, "I have an account"); await fill(p, "Email", EMAIL); await fill(p, "Password", "wrong-password"); await press(p, "Sign in");
  await sees(p, "is not right"); await shot(p, "sign-in");
  await fill(p, "Password", PASSWORD); await press(p, "Sign in");
  await sees(p, "Before your first recording"); await shot(p, "consent");
  await press(p, "I agree"); await sees(p, "No memories yet"); await shot(p, "empty");
  assert.deepEqual((p as any).problems, []);
});

test("the same calls the phone makes turn audio into notes, and the audio is gone", async () => {
  const ws = check(await api.from("workspaces").insert({ name: "Acme", kind: "business" }).select("id").single()) as any;
  business = ws.id;
  const path = `${user}/${session}/0.m4a`, ranges = [{ start: 0, end: 60_000 }];
  const row = { id: session, workspace_id: business, title: "", source: "recording", language: null, started_at: new Date().toISOString(), time_zone: "Africa/Cairo", duration_ms: 60_000, chunk_count: 1, keep_audio: false };
  check(await api.from("sessions").insert(row));
  assert.equal((await api.from("sessions").insert(row)).error?.code, "23505");
  check(await api.from("consents").insert({ kind: "recording", policy_version: "x", session_id: session }));
  const chunks = [{ session_id: session, workspace_id: business, chunk_index: 0, path, ranges }], options = { onConflict: "session_id,chunk_index", ignoreDuplicates: true };
  check(await api.from("session_chunks").upsert(chunks, options)); check(await api.from("session_chunks").upsert(chunks, options));
  check(await api.storage.from("audio").upload(path, new Blob([new Uint8Array(5000)]), { contentType: "audio/mp4" }));
  assert.equal(stack.files.size, 1);
  assert.deepEqual(check(await api.functions.invoke("transcribe", { body: { session_id: session, chunk_index: 0 } })), { state: "done", audio_deleted: true });
  assert.equal(stack.files.size, 0);
  assert.deepEqual(check(await api.functions.invoke("analyze", { body: { session_id: session } })), { decisions: 1, tasks: 1 });
  assert.deepEqual(check(await api.functions.invoke("embed", { body: { session_id: session } })), { passages: 1 });
  await stack.db.query("update tasks set due_on = current_date - 3"); // as if a few days had passed
});

test("notes, sources, search and answers in English", async () => {
  const p = await signedIn("en");
  await press(p, "Workspace: Personal"); await sees(p, "Each workspace is separate"); await shot(p, "workspaces-sheet"); await press(p, "Acme");
  await sees(p, "Launch planning"); await sees(p, "This task is past its date"); await shot(p, "memories");
  await fill(p, "Search what was said", "offer"); await sees(p, "Ahmed will send"); await shot(p, "search");
  // "budget" was never said in English. Only the summary has it.
  await fill(p, "Search what was said", "budget"); await sees(p, "In summaries"); await sees(p, "The team agreed on the launch date and the budget."); await shot(p, "search-summary");
  await fill(p, "Search what was said", "zebra"); await sees(p, "Nothing found in this workspace."); await fill(p, "Search what was said", " ");
  await press(p, "Launch planning"); await sees(p, "Launch on 10 January"); await sees(p, "Audio deleted"); await shot(p, "session");
  await press(p, "Source: We agreed the launch is on the tenth of January."); await sees(p, "0:05"); await shot(p, "transcript");
  await press(p, "Ahmed will send the price offer to the client by Thursday."); await fill(p, "Transcript", "Ahmed will send the price quote by Thursday."); await press(p, "Save"); await sees(p, "price quote by Thursday");
  await press(p, "Back"); await press(p, "Ask"); await sees(p, "Ask about anything said here"); await shot(p, "ask-empty");
  await fill(p, "Ask about this workspace", "When is the launch?"); await press(p, "Send"); await sees(p, "The launch is on 10 January."); await sees(p, "We agreed the launch"); await shot(p, "ask");
  await press(p, "Tasks"); await sees(p, "Send the price offer"); await sees(p, "Overdue"); await shot(p, "tasks");
  await press(p, "Add a task"); await fill(p, "Task", "Call the printer"); await fill(p, "Due date (YYYY-MM-DD)", "2027-02-30");
  assert.equal(await p.evaluate(() => [...document.querySelectorAll("[aria-label=Save]")].at(-1)!.getAttribute("aria-disabled")), "true", "an impossible date is refused");
  await fill(p, "Due date (YYYY-MM-DD)", "2027-02-20"); await shot(p, "task-edit"); await press(p, "Save"); await sees(p, "Call the printer");
  assert.deepEqual((p as any).problems, []);
});

test("speakers are shown, named and corrected", async () => {
  // The phone finds the speakers, so this starts from what it saves.
  const lines = check(await api.from("segments").select("id").eq("session_id", session).order("ordinal"))!;
  check(await api.rpc("set_speakers", { p_session: session, p_segments: lines.map((l) => l.id), p_speakers: lines.map((_, i) => (i % 4) + 1) }));
  const count = Math.min(4, lines.length), p = await signedIn("en");
  await press(p, "Workspace: Personal"); await press(p, "Acme"); await press(p, "Launch planning"); await sees(p, `Speakers: ${count}`);
  await press(p, "Transcript"); await sees(p, "Speaker 2"); await press(p, "Speaker 2"); await fill(p, "Name of this speaker", "Salma"); await press(p, "Save");
  await p.waitForFunction(() => !document.body.innerText.includes("Speaker 2") && document.body.innerText.includes("Salma")); await shot(p, "speakers");
  await press(p, "We agreed the launch is on the tenth of January."); await sees(p, "Who said this?"); await shot(p, "speaker-edit");
  await p.evaluate(() => [...document.querySelectorAll<HTMLElement>('[role=radio][aria-label="Salma"]')].at(-1)!.click()); await press(p, "Save");
  await p.waitForFunction(() => !document.body.innerText.includes("Who said this?"));
  assert.equal((await stack.db.query<any>("select speaker from segments where session_id = $1 and text like 'We agreed%'", [session])).rows[0].speaker, 2);
  await stack.db.query("update segments set speaker = null"); await stack.db.query("update sessions set speaker_names = '{}'");
  assert.deepEqual((p as any).problems, []);
});

test("kept audio plays from the sentence that was pressed", async () => {
  const id = crypto.randomUUID(), path = `${user}/${id}/0.wav`, rate = 8000, seconds = 20, wav = Buffer.alloc(44 + rate * seconds, 128); // 20 seconds of quiet
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + rate * seconds, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write("data", 36); wav.writeUInt32LE(rate * seconds, 40);
  check(await api.from("sessions").insert({ id, workspace_id: business, title: "Kept audio", source: "recording", started_at: new Date(Date.now() - 86_400_000).toISOString(), time_zone: "Africa/Cairo", duration_ms: 80_000, chunk_count: 1, keep_audio: true }));
  // One minute of silence was removed after the first 4 seconds.
  check(await api.from("session_chunks").insert({ session_id: id, workspace_id: business, chunk_index: 0, path, ranges: [{ start: 0, end: 4000 }, { start: 64_000, end: 80_000 }] }));
  check(await api.storage.from("audio").upload(path, wav, { contentType: "audio/wav" }));
  for (const fn of ["transcribe", "analyze", "embed"]) check(await api.functions.invoke(fn, { body: { session_id: id, chunk_index: 0 } }));
  assert.equal(stack.files.size, 1, "kept");
  const p = await signedIn("en");
  await press(p, "Workspace: Personal"); await press(p, "Acme"); await press(p, "Kept audio"); await sees(p, "Audio kept"); await press(p, "Transcript");
  await press(p, "Play 1:05"); await sees(p, "1:06"); await shot(p, "playing"); // said 5 seconds into the shortened file
  await press(p, "Pause"); await press(p, "Close player");
  assert.deepEqual((p as any).problems, []);
  check(await api.from("sessions").delete().eq("id", id)); stack.files.clear();
});

test("a correction made while the AI is down reaches search later, by itself", async () => {
  const state = async () => (await stack.db.query<any>("select status from sessions where id = $1", [session])).rows[0].status;
  const p = await signedIn("en");
  await press(p, "Workspace: Personal"); await press(p, "Acme"); await press(p, "Launch planning"); await press(p, "Transcript");
  stack.ai.down = true;
  try {
    await press(p, "Ahmed will send the price quote by Thursday."); await fill(p, "Transcript", "Ahmed will send the invoice by Thursday."); await press(p, "Save");
    await sees(p, "invoice by Thursday");
    for (let i = 0; i < 40 && await state() !== "failed"; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(await state(), "failed");
  } finally { stack.ai.down = false; }
  await p.reload(); // as when the app is opened again
  for (let i = 0; i < 60 && await state() !== "ready"; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(await state(), "ready");
  assert.match((await stack.db.query<any>("select content from chunks where session_id = $1", [session])).rows[0].content, /invoice/);
});

test("an imported file is not added before the user confirms that everyone agreed", async () => {
  const p = await signedIn("en");
  await sees(p, "No memories yet");
  const [chooser] = await Promise.all([p.waitForFileChooser(), press(p, "Import audio")]);
  await chooser.accept([fileURLToPath(new URL("../package.json", import.meta.url))]);
  await sees(p, "Everyone in this recording"); await shot(p, "import");
  const off = () => p.evaluate(() => document.querySelector('[aria-label="Add this file"]')!.getAttribute("aria-disabled"));
  assert.equal(await off(), "true");
  await press(p, "Everyone in this recording knew and agreed to be recorded");
  assert.notEqual(await off(), "true");
});

test("one workspace never shows in the other", async () => {
  const p = await signedIn("en");
  await sees(p, "No memories yet"); await fill(p, "Search what was said", "launch"); await sees(p, "Nothing found");
  await press(p, "Ask"); await fill(p, "Ask about this workspace", "When is the launch?"); await press(p, "Send"); await sees(p, "I did not find this");
  await shot(p, "ask-not-found");
});

test("the Arabic app", async () => {
  check(await api.rpc("set_ai_access", { p_client: "claude", p_name: "Claude", p_workspaces: [business] }));
  const p = await signedIn("ar");
  await press(p, "المساحة: شخصي"); await press(p, "Acme"); await sees(p, "Launch planning"); await shot(p, "ar-memories");
  assert.equal(await p.evaluate(() => document.documentElement.dir), "rtl");
  await press(p, "Launch planning"); await sees(p, "القرارات"); await shot(p, "ar-session"); await press(p, "رجوع");
  await press(p, "اسأل"); await sees(p, "The launch is on 10 January."); await shot(p, "ar-ask");
  await press(p, "الإعدادات"); await sees(p, "استخدام النهارده"); await shot(p, "ar-settings");
  await press(p, "وصول الذكاء الاصطناعي"); await sees(p, "/functions/v1/mcp"); await sees(p, "Claude"); await shot(p, "ar-ai-access");
  await press(p, "وقّف الوصول"); await sees(p, "مفيش مساعد متوصل");
  await press(p, "رجوع"); await press(p, "الذاكرة"); await press(p, "سجّل"); await sees(p, "كل الموجودين عارفين"); await shot(p, "ar-record");
  assert.deepEqual((p as any).problems, []);
});

test("a second transcript by email is agreed to first, and its text replaces ours", async () => {
  const script = async (key: string, body: unknown) => { const r = await fetch(`${stack.url}/functions/v1/instinct`, { method: "POST", headers: { "x-instinct-key": key }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() as any }; };
  const ar = await signedIn("ar");
  await press(ar, "الإعدادات"); await press(ar, "Instinct"); await sees(ar, "موافق إن كل تسجيل"); await shot(ar, "ar-instinct-off");
  const p = await signedIn("en");
  await press(p, "Settings"); await press(p, "Instinct"); await sees(p, "I agree that every new recording");
  await press(p, "Turn on"); assert.ok(!(await text(p)).includes("Your key"), "nothing happens without agreeing");
  await press(p, "I agree that every new recording is sent from my Gmail to the address I choose"); await press(p, "Turn on");
  await sees(p, "Your key, shown only now"); await sees(p, "Gmail is not connected yet"); await shot(p, "instinct-key");
  const key = /\b[0-9a-f]{64}\b/.exec(await text(p))![0];
  assert.deepEqual(await script(key, { action: "next" }), { status: 200, body: { parts: [] } });
  await press(p, "Back"); await press(p, "Instinct"); await sees(p, "Gmail last connected"); await shot(p, "instinct-on");
  assert.ok(!(await text(p)).includes(key), "the key is not shown again");
  await press(p, "Back"); await press(p, "Memories"); await press(p, "Record"); await sees(p, "also be emailed to Instinct"); await shot(p, "instinct-record"); await press(p, "Back");

  const id = crypto.randomUUID(), path = `${user}/${id}/0.m4a`;
  check(await api.from("sessions").insert({ id, workspace_id: business, title: "Better text", source: "recording", started_at: new Date().toISOString(), time_zone: "Africa/Cairo", duration_ms: 60_000, chunk_count: 1, keep_audio: false }));
  check(await api.from("session_chunks").insert({ session_id: id, workspace_id: business, chunk_index: 0, path, ranges: [{ start: 0, end: 60_000 }] }));
  check(await api.storage.from("audio").upload(path, new Blob([new Uint8Array(5000)]), { contentType: "audio/mp4" }));
  assert.deepEqual(check(await api.functions.invoke("transcribe", { body: { session_id: id, chunk_index: 0 } })), { state: "done", audio_deleted: false });
  for (const f of ["analyze", "embed"]) check(await api.functions.invoke(f, { body: { session_id: id } }));
  const [part] = (await script(key, { action: "next" })).body.parts;
  assert.ok((await (await fetch(part.url)).arrayBuffer()).byteLength >= 5000, "the script can download the audio");
  assert.deepEqual((await script(key, { action: "sent", id: part.id })).body, { audio_deleted: true });
  assert.equal(stack.files.has(path), false);
  await press(p, "Workspace: Personal"); await press(p, "Acme"); await press(p, "Better text"); await sees(p, "Waiting for a better text"); await sees(p, "Audio deleted"); await shot(p, "instinct-waiting");
  const reply = "[00:00] We agreed that the launch is on the tenth of January.\n[00:05] Ahmed Samir will send the price offer to the client by Thursday.\n[00:10] الميزانية خمسين ألف جنيه، وسارة هتراجع العقد.\n\nSummary\nA launch.";
  assert.deepEqual((await script(key, { action: "answer", id: part.id, text: reply })).body, { done: true, result: "saved" });
  await press(p, "Back"); await press(p, "Better text"); await sees(p, "Text improved by Instinct"); await sees(p, "Ahmed Samir will send"); await shot(p, "instinct-done");

  await press(p, "Back"); await press(p, "Settings"); await press(p, "Instinct"); await press(p, "Turn off"); await sees(p, "I agree that every new recording");
  assert.equal((await script(key, { action: "next" })).status, 401);
  check(await api.from("sessions").delete().eq("id", id));
  assert.deepEqual([...(p as any).problems, ...(ar as any).problems], []);
});

test("deleting a session and the account leaves nothing behind", async () => {
  const p = await signedIn("en");
  await press(p, "Workspace: Personal"); await press(p, "Acme"); await press(p, "Launch planning"); await press(p, "Delete session"); await press(p, "Delete"); await sees(p, "No memories yet");
  assert.equal((await stack.db.query("select 1 from sessions")).rows.length, 0);
  // A recording that never finished is still on this phone.
  await p.evaluate((userId) => localStorage.setItem("jobs", JSON.stringify([{ id: "left", userId, workspaceId: "w", file: "original.m4a", source: "recording", title: "", startedAt: "2026-12-29T10:00:00Z", timeZone: "UTC", keepAudio: false, language: null, state: "failed", step: "prepare", error: "unreadable_audio" }])), user);
  await p.reload();
  await press(p, "Settings"); await press(p, "Delete account"); await fill(p, "DELETE", "DELETE"); await shot(p, "delete-account");
  await p.evaluate(() => [...document.querySelectorAll<HTMLElement>('[aria-label="Delete account"]')].at(-1)!.click());
  await sees(p, "I have an account");
  assert.equal(await p.evaluate(() => localStorage.getItem("jobs")), "[]", "and nothing stays on the phone");
  assert.equal((await stack.db.query("select 1 from auth.users")).rows.length, 0);
});
