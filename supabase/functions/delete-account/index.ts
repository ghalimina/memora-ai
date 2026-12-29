import { appFunction } from "../_shared/http.ts";
import { AppError } from "../_shared/pipeline.ts";

/** Deletes the user's audio first, then the account. Every other row goes with the account. */
export default appFunction(async ({ user, body, ctx }) => {
  if (body.confirm !== "DELETE") throw new AppError("confirmation_required", 400);
  const bucket = ctx.supabaseAdmin.storage.from("audio");
  for (;;) {
    const { data: folders, error } = await bucket.list(user, { limit: 100 });
    if (error) throw error;
    if (!folders.length) break;
    for (const f of folders) {
      const { data: files, error: e } = await bucket.list(`${user}/${f.name}`, { limit: 1000 });
      if (e) throw e;
      const { error: gone } = await bucket.remove(files.length ? files.map((x) => `${user}/${f.name}/${x.name}`) : [`${user}/${f.name}`]);
      if (gone) throw gone;
    }
  }
  const { error } = await ctx.supabaseAdmin.auth.admin.deleteUser(user);
  if (error) throw error;
  return { deleted: true };
});
