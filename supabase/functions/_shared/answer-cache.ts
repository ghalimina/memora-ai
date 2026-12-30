// Reuses an answer when the same question is asked again about unchanged memories.
// Only the wording is matched, never "similar" questions: a near match could return a wrong answer.
// The database clears a workspace's answers whenever its content changes (see the answer_cache migration).

/** Raise this whenever the prompt, the model or the search changes. */
export const ANSWER_VERSION = 4;

export function normalizeQuestion(q: string): string {
  return q.normalize("NFKC").toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "") // diacritics and tatweel
    .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/\s+/g, " ").trim()
    .replace(/[\s?؟!.،,]+$/, "");
}

/** `localDate` (YYYY-MM-DD) is part of the key because "today" and "this week" change meaning every day. */
export async function answerKey(question: string, localDate: string, language: string): Promise<string> {
  const data = new TextEncoder().encode(JSON.stringify([ANSWER_VERSION, localDate, language, normalizeQuestion(question)]));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A follow-up such as "and when?" depends on earlier messages, so it is never cached. */
export const canCache = (historyLength: number) => historyLength === 0;

type Rpc = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: any; error: unknown }> };

/** `admin` is the service-role client. Check that the user belongs to the workspace BEFORE calling this. */
export async function cachedAnswer<T>(
  admin: Rpc,
  a: { workspaceId: string; question: string; localDate: string; language: string; historyLength: number },
  compute: () => Promise<T>,
): Promise<{ answer: T; cached: boolean }> {
  if (!canCache(a.historyLength)) return { answer: await compute(), cached: false };
  const key = await answerKey(a.question, a.localDate, a.language);
  // The version is read before searching. If content changes meanwhile, the save below is refused.
  const found = await admin.rpc("get_cached_answer", { p_workspace: a.workspaceId, p_key: key });
  const row = found.error ? null : found.data?.[0];
  if (row?.answer) return { answer: row.answer as T, cached: true };
  const answer = await compute();
  if (row) {
    await admin.rpc("save_cached_answer", { p_workspace: a.workspaceId, p_key: key, p_version: row.version, p_answer: answer });
  }
  return { answer, cached: false };
}
