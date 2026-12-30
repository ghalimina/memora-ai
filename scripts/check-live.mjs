// Checks, from outside and without signing in, that the server and the website are published correctly.
// Usage: node scripts/check-live.mjs https://<ref>.supabase.co https://<site>.pages.dev
import { POLICY_VERSION } from "../content/legal.mjs";

const [api, site] = process.argv.slice(2).map((u) => u?.replace(/\/+$/, ""));
if (!api) throw new Error("Give the Supabase address, then the website address.");
let bad = 0;
const check = async (name, fn) => {
  let problem;
  try { problem = await fn(); } catch (e) { problem = e.cause?.code ?? e.message; }
  if (problem) bad++;
  console.log(problem ? `FAIL  ${name}: ${problem}` : `ok    ${name}`);
};
const get = (url, init) => fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20000), ...init });

await Promise.all([
  ...["transcribe", "analyze", "embed", "ask", "delete-account", "mcp"].map((f) => check(`function ${f} is there and refuses strangers`, async () => {
    const r = await get(`${api}/functions/v1/${f}`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: "{}" });
    if (r.status !== 401) return r.status === 404 ? "not published" : `answered ${r.status} instead of 401`;
  })),
  check("MCP tells the assistant where to sign in", async () => {
    const r = await get(`${api}/functions/v1/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const at = /resource_metadata="([^"]+)"/.exec(r.headers.get("www-authenticate") ?? "")?.[1];
    if (!at) return "no resource_metadata in WWW-Authenticate";
    const m = await get(at);
    if (!m.ok) return `the metadata page answered ${m.status}`;
    if (!(await m.json()).authorization_servers?.length) return "the metadata names no sign-in server";
  }),
  check("sign-in for assistants is on", async () => {
    const r = await get(`${api}/auth/v1/.well-known/oauth-authorization-server`);
    if (!r.ok) return `answered ${r.status}`;
    if (!(await r.json()).registration_endpoint) return "Claude cannot register itself: turn on dynamic registration";
  }),
  ...(site ? ["", "/privacy", "/terms", "/privacy-ar", "/terms-ar", "/oauth/consent"].map((p) => check(`website ${p || "/"}`, async () => {
    const r = await get(site + p), text = await r.text();
    if (!r.ok) return `answered ${r.status}`;
    if (!text.includes("MEMORA AI") || (p === "/oauth/consent" && !text.includes("/consent.js"))) return "another site is at this address";
    if (/privacy|terms/.test(p) && !text.includes(POLICY_VERSION)) return `an older policy, not ${POLICY_VERSION}`;
    if (!r.headers.get("content-security-policy")?.includes(new URL(api).origin)) return "built for another server, or the _headers file is missing";
  })) : []),
]);
console.log(bad ? `${bad} to fix` : "All good. Next: connect Claude with docs/MCP_SETUP.md and run each tool once.");
if (!site) console.log("The website was not checked: no address was given.");
process.exitCode = bad ? 1 : 0;
