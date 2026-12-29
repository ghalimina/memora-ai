// Checks that filling and asking work from start to end. The AI is simulated, so the score here means nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import { promisify } from "node:util";
import { startStack } from "../supabase/tests/stack.ts";
import { questions, sessions } from "./demo.ts";

test("the demo account fills once, and every question gets a score", { skip: !process.env.POSTGREST && "needs PostgREST" }, async () => {
  const stack = await startStack(0), report = new URL("test-report.md", import.meta.url);
  try {
    await stack.addUser("demo@example.com", "a-long-password");
    stack.ai.chat = (_prompt, schema) => schema === "analysis"
      ? { title: "Demo", overview: "Demo.", key_points: [], decisions: [], follow_ups: [], tasks: [] }
      : { found: true, statements: [{ text: "Salma", sources: [1] }], suggestion: null };
    const run = (step: string) => promisify(execFile)(process.execPath, ["evals/run.ts", step], { env: { ...process.env, SUPABASE_URL: stack.url, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local",
      SUPABASE_SECRET_KEY: "sb_secret_local", DEMO_EMAIL: "demo@example.com", DEMO_PASSWORD: "a-long-password", EVAL_PAUSE_MS: "0", EVAL_REPORT: report.pathname.replace(/^\/(\w:)/, "$1") } });
    await run("fill");
    assert.equal((await run("fill")).stdout.match(/ready/g)?.length, sessions.length, "filling again changes nothing");
    assert.equal((await stack.db.query("select 1 from sessions where status = 'ready'")).rows.length, sessions.length);
    await run("ask");
    const text = await readFile(report, "utf8");
    assert.match(text, /Shown from another workspace: 0/);
    assert.equal(text.split("\n").filter((l) => /^\| (right|wrong|missed|MADE UP|LEAK)/.test(l)).length, questions.length);
    assert.match(text, /\| right \| answer \| business \| Who is our main contact/);
  } finally { await stack.stop(); await rm(report, { force: true }); }
});
