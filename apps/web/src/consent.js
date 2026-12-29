// The page an AI assistant sends the user to. They sign in and pick exactly what it may read.
import { createClient } from "@supabase/supabase-js";

const T = {
  en: { signIn: "Sign in to MEMORA AI", why: "An AI assistant wants to connect to your memories.", email: "Email", password: "Password", enter: "Sign in", wrong: "The email or password is not right.",
    title: (n) => `Let ${n} read your memories?`, dest: "After you allow it, you go back to", check: "Continue only if you started this yourself.", pick: "What can it read?", personal: "Personal", business: "Business",
    rules: "It can search and read sessions, summaries and tasks in the workspaces you pick. It cannot change or delete anything. You can stop it at any time in the app, under AI access.",
    allow: "Allow", deny: "Do not allow", other: "Use another account", as: "Signed in as", bad: "This link is not valid or has expired. Start again from your AI assistant.", fail: "That did not work. Try again.", wait: "One moment…", lang: "العربية" },
  ar: { signIn: "سجّل دخولك في MEMORA AI", why: "فيه مساعد ذكي عايز يتوصل بذاكرتك.", email: "الإيميل", password: "كلمة السر", enter: "دخول", wrong: "الإيميل أو كلمة السر مش صح.",
    title: (n) => `تسمح لـ ${n} يقرأ ذاكرتك؟`, dest: "بعد ما توافق هترجع لـ", check: "كمّل بس لو إنت اللي بدأت الخطوة دي.", pick: "يقدر يقرأ إيه؟", personal: "شخصي", business: "شغل",
    rules: "هيقدر يبحث ويقرأ الجلسات والملخصات والمهام في المساحات اللي تختارها. مش هيقدر يغيّر أو يمسح أي حاجة. وتقدر توقفه في أي وقت من التطبيق، من «وصول الذكاء الاصطناعي».",
    allow: "أسمح", deny: "لا", other: "ادخل بحساب تاني", as: "داخل بحساب", bad: "الرابط ده مش صالح أو انتهى. ابدأ من جديد من المساعد.", fail: "محصلش. جرّب تاني.", wait: "لحظة…", lang: "English" },
};
let lang = (localStorage.getItem("lang") ?? navigator.language).startsWith("ar") ? "ar" : "en";
const db = createClient(__SUPABASE_URL__, __SUPABASE_KEY__, { auth: { storage: sessionStorage, detectSessionInUrl: false } });
const id = new URLSearchParams(location.search).get("authorization_id");
const root = document.querySelector("main");
let draw = () => {};

/** Text always goes in as text, never as HTML: the assistant chooses its own name. */
function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children.filter((c) => c !== null));
  return e;
}
function show(render) {
  draw = () => {
    const t = T[lang];
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    root.replaceChildren(
      el("header", {}, el("span", { textContent: "MEMORA AI" }), el("button", { className: "link", type: "button", textContent: t.lang, onclick: () => { lang = lang === "ar" ? "en" : "ar"; localStorage.setItem("lang", lang); draw(); } })),
      ...render(t).filter((e) => e !== null));
  };
  draw();
}
const message = (key) => show((t) => [el("p", { textContent: t[key], role: "status" })]);

/** Assistants on this computer use localhost or their own scheme. Anything that could run a script is refused. */
function leave(url) {
  if (/^(javascript|data|vbscript|blob|file):/i.test(url.trim())) return message("bad");
  location.assign(url);
}

function signIn(error) {
  show((t) => {
    const email = el("input", { type: "email", required: true, autocomplete: "username" });
    const password = el("input", { type: "password", required: true, autocomplete: "current-password" });
    const go = el("button", { className: "main", textContent: t.enter });
    const form = el("form", {}, el("label", {}, t.email, email), el("label", {}, t.password, password), error ? el("p", { className: "bad", role: "alert", textContent: t[error] }) : null, go);
    form.onsubmit = async (e) => {
      e.preventDefault();
      go.disabled = true;
      const r = await db.auth.signInWithPassword({ email: email.value, password: password.value });
      if (r.error) signIn("wrong"); else start();
    };
    return [el("h1", { textContent: t.signIn }), el("p", { className: "soft", textContent: t.why }), form];
  });
}

function choose(details, workspaces, picked = new Set(), error) {
  const name = details.client.name || "?", target = new URL(details.redirect_uri);
  show((t) => {
    const allow = el("button", { className: "main", type: "button", textContent: t.allow, disabled: !picked.size });
    const deny = el("button", { type: "button", textContent: t.deny });
    const boxes = workspaces.map((w) => el("label", { className: "choice" },
      el("input", { type: "checkbox", checked: picked.has(w.id), onchange: (e) => { e.target.checked ? picked.add(w.id) : picked.delete(w.id); allow.disabled = !picked.size; } }),
      el("bdi", { textContent: w.kind === "personal" ? t.personal : `${w.name} (${t.business})` })));
    const decide = async (yes) => {
      allow.disabled = deny.disabled = true;
      const set = (ids) => db.rpc("set_ai_access", { p_client: details.client.id, p_name: name, p_workspaces: ids });
      if (yes && (await set([...picked])).error) return choose(details, workspaces, picked, "fail");
      const r = yes ? await db.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true }) : await db.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true });
      if (r.error) { if (yes) await set([]); return choose(details, workspaces, picked, "fail"); }
      leave(r.data.redirect_url);
    };
    allow.onclick = () => decide(true);
    deny.onclick = () => decide(false);
    return [
      el("h1", {}, el("bdi", { textContent: t.title(name) })),
      el("p", {}, `${t.dest} `, el("bdi", { textContent: target.host || target.protocol, style: "font-weight:600" }), ". ", t.check),
      el("fieldset", {}, el("legend", { textContent: t.pick }), ...boxes),
      el("p", { className: "soft", textContent: t.rules }),
      error ? el("p", { className: "bad", role: "alert", textContent: t[error] }) : null, allow, deny,
      el("p", { className: "soft" }, `${t.as} `, el("bdi", { textContent: details.user.email }), " ", el("button", { className: "link", type: "button", textContent: t.other, onclick: async () => { await db.auth.signOut({ scope: "local" }); signIn(); } })),
    ];
  });
}

async function start() {
  message("wait");
  if (!id) return message("bad");
  if (!(await db.auth.getSession()).data.session) return signIn();
  const { data, error } = await db.auth.oauth.getAuthorizationDetails(id);
  if (error) return message("bad");
  if (data.redirect_url) return leave(data.redirect_url);
  const w = await db.from("workspaces").select("id, name, kind").order("kind").order("name");
  if (w.error) return message("fail");
  choose(data, w.data);
}
start();
