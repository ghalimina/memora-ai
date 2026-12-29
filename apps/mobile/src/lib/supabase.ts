import "expo-sqlite/localStorage/install";
import { createClient } from "@supabase/supabase-js";
import { AppState, Platform } from "react-native";

export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
export const SUPPORT_EMAIL = process.env.EXPO_PUBLIC_SUPPORT_EMAIL ?? "";
export const configured = Boolean(SUPABASE_URL && SUPABASE_KEY);

export const supabase = createClient(SUPABASE_URL || "http://localhost", SUPABASE_KEY || "missing", {
  auth: { storage: localStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: "pkce" },
});

if (Platform.OS !== "web") {
  AppState.addEventListener("change", (s) => { if (s === "active") supabase.auth.startAutoRefresh(); else supabase.auth.stopAutoRefresh(); });
}

/** The code of any failure, as a key the app has words for. */
export async function errorCode(e: unknown): Promise<string> {
  const x = e as any;
  if (x?.name === "FunctionsHttpError") return (await x.context?.json?.().catch(() => null))?.error ?? "internal";
  if (x?.name === "FunctionsFetchError" || /network|fetch|timed? ?out|connection/i.test(String(x?.message))) return "offline";
  return typeof x?.code === "string" ? x.code : "internal";
}

export async function callFunction<T>(name: string, body: object): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>(name, { body });
  if (error) throw Object.assign(new Error(name), { code: await errorCode(error) });
  return data as T;
}
