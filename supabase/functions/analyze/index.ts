import { appFunction, deps, uuid } from "../_shared/http.ts";
import { analyze } from "../_shared/pipeline.ts";

export default appFunction(({ user, body, ctx }) => analyze(deps(ctx), user, uuid(body.session_id)));
