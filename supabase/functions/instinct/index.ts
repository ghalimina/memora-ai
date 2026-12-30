// Called by the script in the user's Gmail with its own key, and by the app to clean up.
import { createHash } from "node:crypto";
import { withSupabase } from "@supabase/server";
import { appFunction, deps, json, text } from "../_shared/http.ts";
import { answer, next, sent, tidy } from "../_shared/instinct.ts";
import { AppError, rpc } from "../_shared/pipeline.ts";

const app = appFunction(async ({ user, ctx }) => ({ removed: await tidy(deps(ctx), user) }));

const script = withSupabase<any>({ auth: "none" }, async (req, ctx) => {
  try {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const d = deps(ctx), key = req.headers.get("x-instinct-key")!;
    const user = await rpc(d, "instinct_user", { p_key_hash: createHash("sha256").update(key).digest("hex") });
    if (!user) return json({ error: "not_allowed" }, 401);
    const body = await req.json().catch(() => null);
    if (body?.action === "sent") return json(await sent(d, user, body.id));
    if (body?.action === "answer") return json(await answer(d, user, body.id, text(body.text, 60_000)));
    if (body?.action !== "next") throw new AppError("bad_request", 400);
    return json(await next(d, { async sign(path) {
      const { data, error } = await ctx.supabaseAdmin.storage.from("audio").createSignedUrl(path, 600);
      if (error) throw error;
      return data.signedUrl;
    } }, user));
  } catch (e) {
    if (e instanceof AppError) return json({ error: e.code }, e.status);
    console.error("instinct failed:", e instanceof Error ? e.message : "unknown"); // never the content
    return json({ error: "internal" }, 500);
  }
});

export default { fetch: (req: Request) => req.headers.get("x-instinct-key") ? script(req) : app.fetch(req) };
