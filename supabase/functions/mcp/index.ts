// The MCP server. Sign-in is OAuth 2.1 through Supabase Auth, and the tools are read-only.
import { pipeline } from "@supabase/middleware";
import { withOAuthProtectedResource, withSupabase } from "@supabase/server";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { createAI } from "../_shared/ai.ts";
import { env, json } from "../_shared/http.ts";
import { buildServer } from "../_shared/mcp-tools.ts";

export default {
  fetch: pipeline([withOAuthProtectedResource(), withSupabase<any>({ auth: "user" })], async (req, ctx) => {
    const user = ctx.userClaims?.id, client = ctx.jwtClaims?.client_id;
    // Only tokens from the consent page. They carry client_id, which is what the access rules look at.
    if (!user || typeof client !== "string") return json({ error: "not_allowed" }, 403);
    const ai = createAI(env(), { budgetMs: 10_000, cloudTimeoutMs: 6_000 });
    const handler = createMcpHandler(() => buildServer({
      db: ctx.supabase as any,
      embed: async (t) => (await ai.embed([t])).value[0],
      async log(action, workspaces) {
        const { error } = await ctx.supabaseAdmin.rpc("log_ai_access", { p_user: user, p_client: client, p_action: action, p_workspaces: workspaces });
        if (error) throw new Error(`log: ${error.message}`);
      },
    }), { onerror: (e) => console.error("mcp request failed:", e.message) });
    return handler.fetch(req);
  }),
};
