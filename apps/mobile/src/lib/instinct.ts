// The optional second transcript by email. The Gmail script does the sending, see tools/instinct.
import { useEffect } from "react";
import { useApp, useLoad } from "./session";
import { supabase } from "./supabase";

export type Link = { created_at: string; last_seen_at: string | null };
/** The same 20 minutes as the server: a script that stopped is treated as gone. */
export const sending = (l: Link | null) => Boolean(l?.last_seen_at && Date.now() - Date.parse(l.last_seen_at) < 20 * 60_000);

export function useInstinct() {
  const { user } = useApp();
  const { data, error, reload } = useLoad<Link[]>(() => supabase.from("instinct_links").select("created_at, last_seen_at") as any, [user?.id]);
  return { link: data?.[0] ?? null, loading: !data && !error, error, reload };
}

/** Looks for the reply while the session is open, and loads the new text when it comes. */
export function useInstinctState(session: string, onChange: () => void): "waiting" | "done" | null {
  const { data, reload } = useLoad<{ state: string }[]>(() => supabase.from("instinct_mail").select("state").eq("session_id", session) as any, [session]);
  const states = data?.map((m) => m.state) ?? [], waiting = states.some((s) => ["waiting", "sent", "saved"].includes(s)), done = states.filter((s) => s === "answered").length;
  useEffect(() => { if (done) onChange(); }, [done]);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(reload, 30_000);
    return () => clearInterval(timer);
  }, [waiting, reload]);
  return waiting ? "waiting" : done ? "done" : null;
}
