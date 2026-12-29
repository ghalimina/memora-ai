// Builds the static site into apps/web/dist. Needs SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and SUPPORT_EMAIL.
import { build } from "esbuild";
import { mkdir, writeFile, copyFile } from "node:fs/promises";
import { legal, POLICY_VERSION } from "../../content/legal.mjs";

const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key, SUPPORT_EMAIL: email } = process.env;
if (!url || !key || !email) throw new Error("Set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and SUPPORT_EMAIL first.");
if (key.startsWith("sb_secret_") || key.includes("service_role")) throw new Error("That is a secret key. Use the publishable key.");
const at = (p) => new URL(p, import.meta.url), out = (p) => at(`dist/${p}`);
await mkdir(out("oauth/"), { recursive: true });

const page = ({ lang = "en", title, body, main = "", script = "" }) => `<!doctype html>
<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><link rel="stylesheet" href="/style.css">${script}</head><body><main${main}>${body}</main></body></html>`;
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const fill = (s) => esc(s).replace("{email}", `<a href="mailto:${esc(email)}"><bdi>${esc(email)}</bdi></a>`);

const names = { en: { home: "MEMORA AI", other: "العربية" }, ar: { home: "MEMORA AI", other: "English" } };
for (const [lang, docs] of Object.entries(legal)) for (const [name, d] of Object.entries(docs)) {
  const file = (l) => l === "en" ? name : `${name}-ar`;
  await writeFile(out(`${file(lang)}.html`), page({ lang, title: `${d.title} | MEMORA AI`, body: `
<header><a href="/">${names[lang].home}</a><a href="/${file(lang === "en" ? "ar" : "en")}">${names[lang].other}</a></header>
<h1>${esc(d.title)}</h1><p class="soft"><bdi>${POLICY_VERSION}</bdi></p><p>${esc(d.intro)}</p>
${d.sections.map(([h, items]) => `<h2>${esc(h)}</h2><ul>${items.map((i) => `<li>${fill(i)}</li>`).join("")}</ul>`).join("\n")}` }));
}
await writeFile(out("index.html"), page({ title: "MEMORA AI", body: `
<header><span>MEMORA AI</span></header><h1>Remember what was said, with the sentence that proves it.</h1>
<p>MEMORA AI records the conversations you choose, writes the notes and tasks, and answers your questions from what was really said.</p>
<h2>Help</h2><p>Write to ${fill("{email}")}.</p><p><a href="/privacy">Privacy policy</a> · <a href="/terms">Terms of use</a></p>
<div lang="ar" dir="rtl"><h2>MEMORA AI بالعربي</h2><p>بيسجل المحادثات اللي تختارها، ويكتب الملاحظات والمهام، ويرد على أسئلتك من الكلام اللي اتقال فعلًا.</p>
<p><a href="/privacy-ar">سياسة الخصوصية</a> · <a href="/terms-ar">شروط الاستخدام</a></p></div>` }));
await writeFile(out("oauth/consent.html"), page({ title: "Connect an AI assistant | MEMORA AI", main: ' class="narrow"', body: "", script: '<script type="module" src="/consent.js"></script>' }));
await copyFile(at("src/style.css"), out("style.css"));
await build({ entryPoints: [at("src/consent.js").pathname.replace(/^\/([A-Z]:)/, "$1")], outfile: out("consent.js").pathname.replace(/^\/([A-Z]:)/, "$1"), bundle: true, minify: true, format: "esm", target: "es2022",
  define: { __SUPABASE_URL__: JSON.stringify(url), __SUPABASE_KEY__: JSON.stringify(key) } });
// No framing, so another site cannot trick someone into pressing Allow.
await writeFile(out("_headers"), `/*
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src ${new URL(url).origin}; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Strict-Transport-Security: max-age=31536000
`);
console.log("Built apps/web/dist");
