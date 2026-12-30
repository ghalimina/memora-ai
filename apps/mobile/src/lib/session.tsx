// Who is signed in, whether they agreed to processing, and which workspace is open.
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFocusEffect } from "expo-router";
import type { Session } from "@supabase/supabase-js";
import { POLICY_VERSION } from "../../../../content/legal.mjs";
import { errorCode, supabase } from "./supabase";
import { onFinished } from "./jobs";

export type Workspace = { id: string; name: string; kind: "personal" | "business" };
type App = {
  ready: boolean; user: Session["user"] | null; recovering: boolean; endRecovery(): void;
  consented: boolean | null; agree(): Promise<void>;
  workspaces: Workspace[]; workspace: Workspace | null; choose(id: string): void; reload(): Promise<void>; error: string | null;
};
const Context = createContext<App | null>(null);
export const useApp = () => use(Context)!;

export function AppProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null), [ready, setReady] = useState(false), [recovering, setRecovering] = useState(false);
  const [consented, setConsented] = useState<boolean | null>(null), [workspaces, setWorkspaces] = useState<Workspace[]>([]), [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState(() => localStorage.getItem("workspace"));
  const userId = session?.user.id;

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, s) => { setSession(s); setReady(true); if (event === "PASSWORD_RECOVERY") setRecovering(true); });
    return () => data.subscription.unsubscribe();
  }, []);

  const reload = useCallback(async () => {
    if (!userId) return;
    const [c, w] = await Promise.all([
      supabase.from("consents").select("id").eq("kind", "processing").eq("policy_version", POLICY_VERSION).limit(1),
      supabase.from("workspaces").select("id, name, kind").order("created_at"),
    ]);
    if (c.error || w.error) return setError(await errorCode(c.error ?? w.error));
    setError(null); setConsented(c.data.length > 0); setWorkspaces(w.data as Workspace[]);
    localStorage.setItem("account", JSON.stringify({ userId, consented: c.data.length > 0, workspaces: w.data }));
  }, [userId]);
  // The last known state comes first, so recording also works without a connection.
  useEffect(() => {
    const last = JSON.parse(localStorage.getItem("account") ?? "null"), mine = last?.userId === userId ? last : null;
    setConsented(mine?.consented ?? null); setWorkspaces(mine?.workspaces ?? []); setError(null);
    void reload();
  }, [reload]);

  const value = useMemo<App>(() => ({
    ready, user: session?.user ?? null, recovering, endRecovery: () => setRecovering(false), consented, workspaces, error, reload,
    workspace: workspaces.find((w) => w.id === chosen) ?? workspaces.find((w) => w.kind === "personal") ?? null,
    choose(id) { localStorage.setItem("workspace", id); setChosen(id); },
    async agree() {
      const r = await supabase.from("consents").insert({ kind: "processing", policy_version: POLICY_VERSION });
      if (r.error) throw r.error;
      setConsented(true);
    },
  }), [ready, session, recovering, consented, workspaces, error, chosen, reload]);
  return <Context value={value}>{children}</Context>;
}

/** Loads when the screen opens, when `deps` change, and when new notes are ready. */
export function useLoad<R>(load: () => PromiseLike<{ data: R | null; error: any }>, deps: unknown[]) {
  const [data, setData] = useState<R | null>(null), [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const loadedAt = useRef(0);
  useEffect(() => { setData(null); }, deps); // never show one workspace's notes under another's name
  useEffect(() => {
    let live = true;
    loadedAt.current = Date.now();
    load().then(async (r) => { if (live) { if (r.error) setError(await errorCode(r.error)); else { setError(null); setData(r.data); } } });
    return () => { live = false; };
  }, [...deps, version]);
  // Coming back to the screen loads again. The first focus event can be missed, so the first load does not wait for it.
  useFocusEffect(useCallback(() => { if (Date.now() - loadedAt.current > 1000) reload(); }, [reload]));
  useEffect(() => onFinished(reload), [reload]);
  useEffect(() => { // the message goes away by itself once the internet is back
    if (error !== "offline") return;
    const again = setTimeout(reload, 8000);
    return () => clearTimeout(again);
  }, [error, version, reload]);
  return { data, error, reload };
}
