import { useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { formatDate, formatTime, useT } from "@/lib/i18n";
import { useApp, useLoad } from "@/lib/session";
import { errorCode, supabase, SUPABASE_URL } from "@/lib/supabase";
import { useWorkspaceName } from "@/lib/workspace-switch";
import { Button, Card, Header, Note, Screen, T, Toggle } from "@/lib/ui";

type Grant = { client_id: string; client_name: string; workspace_id: string };
type Read = { id: number; client_name: string | null; action: string; workspace_ids: string[]; created_at: string };
const ADDRESS = `${SUPABASE_URL}/functions/v1/mcp`;

export default function AiAccess() {
  const { t, lang, tError } = useT(), { user, workspaces } = useApp(), nameOf = useWorkspaceName();
  const [copied, setCopied] = useState(false), [error, setError] = useState<string | null>(null);
  const grants = useLoad<Grant[]>(() => supabase.from("mcp_grants").select("client_id, client_name, workspace_id").is("revoked_at", null).order("granted_at") as any, [user?.id]);
  const reads = useLoad<Read[]>(() => supabase.from("audit_log").select("id, client_name, action, workspace_ids, created_at").order("created_at", { ascending: false }).limit(20) as any, [user?.id]);
  const clients = [...new Map((grants.data ?? []).map((g) => [g.client_id, g.client_name])).entries()];
  async function set(client: string, name: string, ids: string[]) {
    const r = await supabase.rpc("set_ai_access", { p_client: client, p_name: name, p_workspaces: ids });
    setError(r.error ? tError(await errorCode(r.error)) : null);
    grants.reload();
  }
  return (
    <Screen edges={["top", "bottom"]}>
      <Header title={t("aiAccess")} onBack={() => router.canGoBack() ? router.back() : router.replace("/")} />
      <T tone="soft">{t("aiAccessInfo")}</T>
      <Card>
        <T bold>{t("aiAddress")}</T><T size="small" selectable style={{ writingDirection: "ltr", textAlign: "left" }}>{ADDRESS}</T>
        <Button kind="quiet" icon={copied ? "checkmark" : "copy-outline"} label={copied ? t("copied") : t("copy")} onPress={async () => { await Clipboard.setStringAsync(ADDRESS); setCopied(true); }} />
        <T size="small" tone="soft">{t("aiHow")}</T>
      </Card>
      <T size="heading" accessibilityRole="header">{t("connected")}</T>
      <Note text={error ?? (grants.error ? tError(grants.error) : null)} />
      {grants.data && !clients.length ? <T tone="soft">{t("noneConnected")}</T> : null}
      {clients.map(([id, name]) => {
        const on = new Set(grants.data!.filter((g) => g.client_id === id).map((g) => g.workspace_id));
        return (
          <Card key={id} style={{ gap: 10 }}>
            <T bold content={name || id} />
            {workspaces.map((w) => <Toggle key={w.id} label={nameOf(w)} value={on.has(w.id)} onChange={(v) => set(id, name, v ? [...on, w.id] : [...on].filter((x) => x !== w.id))} />)}
            <Button kind="danger" label={t("disconnect")} onPress={() => set(id, name, [])} />
          </Card>
        );
      })}
      <T size="heading" accessibilityRole="header">{t("recentReads")}</T>
      {reads.data && !reads.data.length ? <T tone="soft">{t("noReads")}</T> : null}
      {reads.data?.map((r) => (
        <View key={r.id}><T size="small" content={`${r.client_name || "?"}: ${r.action}`} /><T size="small" tone="soft">{`${formatDate(r.created_at, lang)} ${formatTime(r.created_at, lang)}  ·  ${r.workspace_ids.map((i) => nameOf(workspaces.find((w) => w.id === i) ?? null)).filter(Boolean).join(", ")}`}</T></View>
      ))}
    </Screen>
  );
}
