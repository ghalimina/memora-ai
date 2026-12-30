// Runs the real Gmail script (tools/instinct/Code.gs) once, with a folder in place of Gmail: node gmail.ts <key> <folder>
// What it sends is written to the folder. A reply is read from reply.txt in the same folder.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import vm from "node:vm";
const [key, dir] = process.argv.slice(2), at = (f: string) => `${dir}/${f}`;
mkdirSync(dir, { recursive: true });
const read = (f: string, or: any) => existsSync(at(f)) ? JSON.parse(readFileSync(at(f), "utf8")) : or, write = (f: string, v: unknown) => writeFileSync(at(f), JSON.stringify(v, null, 1));
const props = read("props.json", {}), box: any[] = read("box.json", []);
const thread = (t: any) => ({ getFirstMessageSubject: () => t.subject, addLabel: () => { t.done = true; },
  getMessages: () => [["me@gmail.com", t.text], ...(existsSync(at("reply.txt")) ? [["Assistant <assistant@mail.example.com>", readFileSync(at("reply.txt"), "utf8")]] : [])].map(([from, text]) => ({ getFrom: () => from, getPlainBody: () => text })) });
const g = {
  console, LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props[k] ?? null, setProperty: (k: string, v: string) => { props[k] = v; }, deleteProperty: (k: string) => { delete props[k]; } }) },
  UrlFetchApp: { fetch(url: string, o: any) {
    if (!o) return { getBlob: () => ({ setName: (name: string) => ({ name, bytes: execFileSync("curl", ["-sSf", url], { maxBuffer: 1e8 }) }) }) };
    const r = execFileSync("curl", ["-sS", "-X", "POST", url, "-H", "content-type: application/json", ...Object.entries(o.headers).flatMap(([k, v]) => ["-H", `${k}: ${v}`]), "--data-binary", "@-", "-w", "\n%{http_code}"], { input: o.payload, encoding: "utf8", maxBuffer: 1e8 }).split("\n");
    const code = Number(r.pop());
    console.log("server", JSON.parse(o.payload).action, code, r.join("\n").slice(0, 200));
    return { getResponseCode: () => code, getContentText: () => r.join("\n") };
  } },
  GmailApp: { getUserLabelByName: () => "done", createLabel: () => "done", search: () => box.filter((t) => !t.done).map(thread),
    sendEmail(to: string, subject: string, text: string, o: any) { const f = o.attachments[0]; writeFileSync(at(f.name), f.bytes); writeFileSync(at("mail.txt"), `To: ${to}\nSubject: ${subject}\nAttachment: ${f.name}, ${f.bytes.length} bytes\n\n${text}\n`); box.push({ to, subject, text }); console.log("sent", subject, f.name, f.bytes.length); } },
};
const code = readFileSync(new URL("../../../../tools/instinct/Code.gs", import.meta.url), "utf8").replace("https://YOUR-PROJECT.supabase.co", "http://127.0.0.1:54999").replace("PASTE THE KEY FROM THE APP", key).replace("PASTE THE ASSISTANT EMAIL ADDRESS", "assistant@mail.example.com");
vm.runInNewContext(`${code}\nrun()`, g);
write("props.json", props); write("box.json", box);
