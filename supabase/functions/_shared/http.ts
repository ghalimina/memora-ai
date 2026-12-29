// Common start of every function the app calls: check the user, read the body, hide internal errors.
import { withSupabase, type SupabaseContext } from "@supabase/server";
import { createAI, type Env } from "./ai.ts";
import { AppError, type Deps } from "./pipeline.ts";

export function env(): Env {
  const g = globalThis as any;
  return g.Deno ? g.Deno.env.toObject() : g.process.env;
}

export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

export function deps(ctx: SupabaseContext<any>): Deps {
  const e = env(), bucket = ctx.supabaseAdmin.storage.from("audio");
  return {
    admin: ctx.supabaseAdmin as unknown as Deps["admin"],
    ai: createAI(e),
    limits: { audioSeconds: Number(e.MAX_AUDIO_SECONDS_PER_DAY ?? 3600), questions: Number(e.MAX_QUESTIONS_PER_DAY ?? 40) },
    audio: {
      async download(path) {
        const { data, error } = await bucket.download(path);
        if (error) throw new AppError("audio_missing", 404);
        return new Uint8Array(await data.arrayBuffer());
      },
      async remove(path) {
        const { error } = await bucket.remove([path]);
        if (error) throw error;
      },
      async exists(path) {
        const cut = path.lastIndexOf("/"), name = path.slice(cut + 1);
        const { data, error } = await bucket.list(path.slice(0, cut), { search: name, limit: 100 });
        if (error) throw error;
        return data.some((f) => f.name === name);
      },
    },
  };
}

type Call = { user: string; body: Record<string, unknown>; ctx: SupabaseContext<any> };

export function appFunction(run: (c: Call) => Promise<unknown>) {
  return {
    fetch: withSupabase<any>({ auth: "user" }, async (req, ctx) => {
      try {
        // An AI assistant's token is also a valid user token. It may only use the MCP server.
        if (ctx.jwtClaims?.client_id || !ctx.userClaims?.id) return json({ error: "not_allowed" }, 403);
        if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
        const body = await req.json().catch(() => null);
        if (!body || typeof body !== "object") return json({ error: "bad_request" }, 400);
        return json(await run({ user: ctx.userClaims.id, body, ctx }));
      } catch (e) {
        if (e instanceof AppError) return json({ error: e.code }, e.status);
        console.error("function failed:", e instanceof Error ? e.message : "unknown"); // never the content
        return json({ error: "internal" }, 500);
      }
    }),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function uuid(v: unknown): string {
  if (typeof v !== "string" || !UUID.test(v)) throw new AppError("bad_request", 400);
  return v;
}
export function text(v: unknown, max: number): string {
  if (typeof v !== "string" || !v.trim() || v.length > max) throw new AppError("bad_request", 400);
  return v.trim();
}
