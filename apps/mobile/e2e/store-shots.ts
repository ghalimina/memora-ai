// Takes the store screenshots from the demo account, in both languages and in the sizes the stores ask for.
// The app must already be filled (evals/run.ts fill). Run from the project root:
//   DEMO_EMAIL=... DEMO_PASSWORD=... node apps/mobile/e2e/store-shots.ts <output folder>
// It uses the web build in apps/mobile/dist, which decides the server it talks to.
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import puppeteer, { type Page } from "puppeteer-core";
import { WORKSPACE } from "../../../evals/demo.ts";

const out = process.argv[2], { DEMO_EMAIL, DEMO_PASSWORD } = process.env;
if (!out || !DEMO_EMAIL || !DEMO_PASSWORD) throw new Error("Give the output folder, DEMO_EMAIL and DEMO_PASSWORD.");
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const SIZES = { play: { width: 360, height: 640, deviceScaleFactor: 3 }, apple: { width: 440, height: 956, deviceScaleFactor: 3 } }; // 1080x1920 and 1320x2868
const WORDS = {
  en: { have: "I have an account", email: "Email", password: "Password", enter: "Sign in", agree: "I agree", personal: "Workspace: Personal", ask: "Ask", tasks: "Tasks", box: "Ask about this workspace", send: "Send", record: "Record", memories: "Memories", back: "Back", question: "What is wrong with the delivery fee?", session: "Lotus", clear: "Clear conversation", thinking: "Looking through" },
  ar: { have: "عندي حساب", email: "الإيميل", password: "كلمة السر", enter: "دخول", agree: "موافق", personal: "المساحة: شخصي", ask: "اسأل", tasks: "المهام", box: "اسأل عن المساحة دي", send: "ابعت", record: "سجّل", memories: "الذاكرة", back: "رجوع", question: "زرار الطلب هيبقى لونه إيه؟", session: "لوتس", clear: "امسح المحادثة", thinking: "بدوّر في" },
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const site = createServer(async (req, res) => {
  const p = decodeURIComponent(req.url!.split("?")[0]);
  const data = await readFile(dist + p).catch(() => null) ?? await readFile(`${dist}index.html`);
  const type = { js: "text/javascript", css: "text/css", png: "image/png", ttf: "font/ttf", wasm: "application/wasm" }[p.split(".").pop()!] ?? "text/html";
  res.writeHead(200, { "content-type": type, "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "credentialless" }).end(data);
});
await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });

async function press(p: Page, label: string) {
  const find = (x: string) => [...document.querySelectorAll<HTMLElement>("[aria-label],a,button,[role=tab]")].findLast((e) => (e.getAttribute("aria-label") === x || e.innerText.trim() === x) && e.checkVisibility() && !e.closest("[aria-hidden=true],[inert]") && e.getBoundingClientRect().width > 0);
  const h = await p.waitForFunction(find, { timeout: 8000 }, label).catch(async () => { throw new Error(`no "${label}":\n${(await p.evaluate(() => document.body.innerText)).slice(0, 700)}`); });
  await (h as any).evaluate((e: HTMLElement) => e.scrollIntoView({ block: "center" })); await (h as any).click(); await wait(900);
}
const fill = async (p: Page, label: string, value: string) => { const e = await p.waitForSelector(`input[aria-label="${label}"], textarea[aria-label="${label}"]`, { visible: true }); await e!.click(); await e!.type(value); };

for (const lang of ["en", "ar"] as const) {
  const w = WORDS[lang], p = await (await browser.createBrowserContext()).newPage();
  await p.evaluateOnNewDocument((l) => localStorage.setItem("lang", l), lang);
  await p.setViewport(SIZES.play);
  await p.goto(`http://127.0.0.1:${(site.address() as any).port}/`);
  const shot = async (name: string) => {
    for (const [store, size] of Object.entries(SIZES)) {
      await mkdir(`${out}/${store}/${lang}`, { recursive: true });
      await p.setViewport(size); await wait(700);
      await p.screenshot({ path: `${out}/${store}/${lang}/${name}.png` });
    }
    await p.setViewport(SIZES.play); await wait(300);
  };
  await press(p, w.have); await fill(p, w.email, DEMO_EMAIL); await fill(p, w.password, DEMO_PASSWORD); await press(p, w.enter); await wait(2500);
  if ((await p.evaluate(() => document.body.innerText)).includes(w.agree)) await press(p, w.agree);
  await press(p, w.personal); await press(p, WORKSPACE); await wait(1500); await shot("1-memories");
  const first = await p.evaluateHandle((x) => [...document.querySelectorAll<HTMLElement>("div,span")].find((e) => !e.children.length && e.innerText.includes(x) && e.checkVisibility()), w.session);
  if (!first.asElement()) throw new Error("No session about the project on the first screen");
  await (first as any).click(); await wait(1500); await shot("2-notes"); await press(p, w.back);
  await press(p, w.ask); await wait(1200);
  if (await p.$(`[aria-label="${w.clear}"]`)) { await press(p, w.clear); await press(p, w.clear); await wait(1200); } // an older conversation would push the answer off the screen
  await fill(p, w.box, w.question); await press(p, w.send);
  await p.waitForFunction((x) => !document.body.innerText.includes(x), { timeout: 100_000 }, w.thinking); await wait(1500); await shot("3-ask");
  await press(p, w.tasks); await wait(1200); await shot("4-tasks");
  await press(p, w.memories); await press(p, w.record); await wait(1200); await shot("5-consent");
  console.log("done", lang);
}
await browser.close(); site.close();
