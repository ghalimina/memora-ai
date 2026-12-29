// Opens the built site in the installed Chrome against a stand-in for Supabase. Run: node --test apps/web/consent.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const here = fileURLToPath(new URL(".", import.meta.url)), shots = process.env.SHOTS;
const user = { id: "11111111-1111-4111-8111-111111111111", email: "person@example.com", aud: "authenticated", role: "authenticated" };
let api, site, browser, base, calls, details, rpcStatus;

const listen = (handler) => new Promise((ok) => { const s = createServer(handler); s.listen(0, "127.0.0.1", () => ok(s)); });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");

before(async () => {
  api = await listen(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    const path = req.url.split("?")[0], json = body ? JSON.parse(body) : null;
    const send = (status, data) => res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" }).end(data === undefined ? "" : JSON.stringify(data));
    if (req.method === "OPTIONS") return send(200);
    calls.push({ method: req.method, path, body: json });
    if (path === "/auth/v1/token") {
      if (json.password !== "right-password") return send(400, { code: "invalid_credentials", msg: "Invalid login credentials" });
      const exp = Math.floor(Date.now() / 1000) + 3600;
      return send(200, { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: user.id, exp })}.x`, token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: "r", user });
    }
    if (path === "/auth/v1/user") return send(200, user);
    if (path === "/auth/v1/logout") return send(204);
    if (path === "/auth/v1/oauth/authorizations/good") return send(200, details);
    if (path === "/auth/v1/oauth/authorizations/good/consent") return send(200, { redirect_url: `${base}/back?result=${json.action}` });
    if (path === "/rest/v1/workspaces") return send(200, [{ id: "w-business", name: "Acme", kind: "business" }, { id: "w-personal", name: "", kind: "personal" }]);
    if (path === "/rest/v1/rpc/set_ai_access") return send(rpcStatus, rpcStatus === 200 ? null : { message: "no" });
    send(404, { message: "not found" });
  });
  const url = `http://127.0.0.1:${api.address().port}`;
  execFileSync(process.execPath, [`${here}build.mjs`], { env: { ...process.env, SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", SUPPORT_EMAIL: "help@example.com" } });
  const headers = Object.fromEntries((await readFile(`${here}dist/_headers`, "utf8")).split("\n").slice(1).filter(Boolean).map((l) => { const i = l.indexOf(":"); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
  site = await listen(async (req, res) => {
    const p = req.url.split("?")[0], file = p === "/" ? "index.html" : /\.\w+$/.test(p) ? p.slice(1) : `${p.slice(1)}.html`;
    try {
      const data = await readFile(`${here}dist/${file}`);
      res.writeHead(200, { ...headers, "content-type": file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html" }).end(data);
    } catch { res.writeHead(p === "/back" ? 200 : 404).end("ok"); }
  });
  base = `http://127.0.0.1:${site.address().port}`;
  if (shots) await mkdir(shots, { recursive: true });
  browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
});
after(async () => { await browser?.close(); api?.close(); site?.close(); });

async function open(path, lang = "en") {
  calls = []; rpcStatus = 200;
  const context = await browser.createBrowserContext(), page = await context.newPage();
  page.problems = [];
  page.on("pageerror", (e) => page.problems.push(e.message));
  page.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) page.problems.push(m.text()); });
  await page.setViewport({ width: 390, height: 844 });
  await page.evaluateOnNewDocument((l) => { if (!localStorage.getItem("lang")) localStorage.setItem("lang", l); }, lang);
  await page.goto(base + path);
  return page;
}
async function signIn(page, password = "right-password") {
  await page.waitForSelector("input[type=password]");
  await page.type("input[type=email]", user.email); await page.type("input[type=password]", password);
  await page.click("button.main");
}
async function shot(page, name) {
  const r = await page.evaluate(() => { const m = document.querySelector("main").getBoundingClientRect(); return { left: m.left, right: m.right, wide: innerWidth, scroll: document.documentElement.scrollWidth, text: document.body.innerText }; });
  assert.ok(r.left >= 0 && r.right <= r.wide && r.scroll <= r.wide, `${name} does not fit: ${JSON.stringify({ ...r, text: "" })}`);
  assert.doesNotMatch(r.text, /\b(null|undefined|NaN)\b|\[object/, name);
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
}
const call = (path) => calls.filter((c) => c.path === path);
const client = (name = "Claude") => ({ authorization_id: "good", redirect_uri: "https://claude.ai/api/callback", client: { id: "client-1", name, uri: "", logo_uri: "" }, user: { id: user.id, email: user.email }, scope: "openid" });

test("the user signs in, picks one workspace and allows it", async () => {
  details = client();
  const page = await open("/oauth/consent?authorization_id=good");
  await signIn(page, "wrong"); await page.waitForSelector("[role=alert]"); await shot(page, "sign-in");
  await signIn(page); await page.waitForSelector(".choice"); await shot(page, "choose");
  assert.equal(await page.$eval("button.main", (b) => b.disabled), true, "nothing is picked in advance");
  assert.match(await page.$eval("main", (m) => m.textContent), /claude\.ai/);
  await (await page.$$(".choice input"))[0].click();
  await Promise.all([page.waitForNavigation(), page.click("button.main")]);
  assert.equal(page.url(), `${base}/back?result=approve`);
  assert.deepEqual(call("/rest/v1/rpc/set_ai_access").map((c) => c.body), [{ p_client: "client-1", p_name: "Claude", p_workspaces: ["w-business"] }]);
  assert.deepEqual(page.problems, []);
});

test("refusing grants nothing", async () => {
  details = client();
  const page = await open("/oauth/consent?authorization_id=good", "ar");
  await signIn(page); await page.waitForSelector(".choice"); await shot(page, "choose-ar");
  assert.equal(await page.$eval("html", (h) => h.dir), "rtl");
  await Promise.all([page.waitForNavigation(), page.click("button[type=button]:not(.main):not(.link)")]);
  assert.equal(page.url(), `${base}/back?result=deny`);
  assert.equal(call("/rest/v1/rpc/set_ai_access").length, 0);
});

test("if saving the choice fails, the assistant is not approved", async () => {
  details = client();
  const page = await open("/oauth/consent?authorization_id=good");
  await signIn(page); await page.waitForSelector(".choice");
  rpcStatus = 400;
  await (await page.$$(".choice input"))[0].click(); await page.click("button.main");
  await page.waitForSelector("[role=alert]");
  assert.equal(call("/auth/v1/oauth/authorizations/good/consent").length, 0);
});

test("a hostile name or address cannot run code", async () => {
  details = client('<img src=x onerror="window.hacked=1">');
  const page = await open("/oauth/consent?authorization_id=good");
  await signIn(page); await page.waitForSelector(".choice");
  assert.equal(await page.$("img"), null);
  details = { redirect_url: "javascript:window.hacked=1" };
  await page.reload(); await page.waitForSelector("[role=status]");
  await page.waitForFunction(() => /not valid/.test(document.body.textContent));
  assert.equal(await page.evaluate(() => window.hacked), undefined);
});

test("a missing or expired request says so", async () => {
  const page = await open("/oauth/consent");
  await page.waitForFunction(() => /not valid/.test(document.body.textContent));
});

test("the public pages open, with no sideways scrolling and no unfilled text", async () => {
  for (const p of ["/", "/privacy", "/privacy-ar", "/terms", "/terms-ar"]) {
    const page = await open(p);
    const r = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth > innerWidth, text: document.body.textContent, h1: document.querySelectorAll("h1").length }));
    assert.equal(r.wide, false, p); assert.equal(r.h1, 1, p); assert.doesNotMatch(r.text, /[{}]|undefined/, p); assert.match(r.text, /help@example\.com/, p);
    assert.deepEqual(page.problems, [], p);
    if (p !== "/terms" && p !== "/terms-ar") await shot(page, `page${p.replace("/", "-")}`);
  }
});
