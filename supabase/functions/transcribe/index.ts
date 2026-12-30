import { appFunction, deps, uuid } from "../_shared/http.ts";
import { AppError, readHeard, transcribe } from "../_shared/pipeline.ts";

export default appFunction(({ user, body, ctx }) => {
  const chunk = body.chunk_index;
  if (!Number.isInteger(chunk) || (chunk as number) < 0) throw new AppError("bad_request", 400);
  return transcribe(deps(ctx), user, uuid(body.session_id), chunk as number, readHeard(body.segments));
});
