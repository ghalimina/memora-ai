import { appFunction, deps, text, uuid } from "../_shared/http.ts";
import { AppError, ask } from "../_shared/pipeline.ts";

export default appFunction(({ user, body, ctx }) => {
  if (typeof body.local_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.local_date)) throw new AppError("bad_request", 400);
  const history = (Array.isArray(body.history) ? body.history : []).slice(-6).map((m: any) => ({
    role: m?.role === "assistant" ? "assistant" as const : "user" as const, content: text(m?.content, 4000),
  }));
  return ask(deps(ctx), user, {
    workspaceId: uuid(body.workspace_id), question: text(body.question, 1000), localDate: body.local_date,
    language: body.language === "en" ? "en" : "ar", history,
  });
});
