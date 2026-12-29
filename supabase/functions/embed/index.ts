import { appFunction, deps, uuid } from "../_shared/http.ts";
import { embed } from "../_shared/pipeline.ts";

export default appFunction(({ user, body, ctx }) => embed(deps(ctx), user, uuid(body.session_id)));
