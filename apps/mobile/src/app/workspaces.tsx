import { useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { useT } from "@/lib/i18n";
import { deleteSession } from "@/lib/jobs";
import { useApp, type Workspace } from "@/lib/session";
import { errorCode, supabase } from "@/lib/supabase";
import { useWorkspaceName } from "@/lib/workspace-switch";
import { Button, C, Card, Confirm, Field, Header, Icon, IconButton, Note, S, Screen, Sheet, T } from "@/lib/ui";

export default function Workspaces() {
  const { t, tError } = useT(), app = useApp(), nameOf = useWorkspaceName();
  const [name, setName] = useState(""), [editing, setEditing] = useState<{ id: string; name: string } | null>(null), [removing, setRemoving] = useState<Workspace | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  async function act(q: PromiseLike<{ data?: any; error: any }>, done: (data: any) => void) {
    setBusy(true); setError(null);
    const r = await q;
    if (r.error) setError(tError(await errorCode(r.error))); else { await app.reload(); done(r.data); }
    setBusy(false);
  }
  async function remove(w: Workspace) {
    for (;;) { // the stored audio of each session has to go too, not only the notes
      const r = await supabase.from("sessions").select("id").eq("workspace_id", w.id).limit(100);
      if (r.error) throw r.error;
      if (!r.data.length) break;
      for (const s of r.data) await deleteSession(s.id, app.user!.id);
    }
    const r = await supabase.from("workspaces").delete().eq("id", w.id);
    if (r.error) throw r.error;
    await app.reload();
  }
  return (
    <Screen edges={["top", "bottom"]}>
      <Header title={t("workspace")} onBack={() => router.canGoBack() ? router.back() : router.replace("/")} />
      <T tone="soft">{t("workspacesInfo")}</T>
      {app.workspaces.map((w) => (
        <Card key={w.id} style={S.row}>
          <Icon name={w.kind === "business" ? "briefcase-outline" : "person-outline"} color={C.accent} /><T style={{ flex: 1 }}>{nameOf(w)}</T>
          {w.kind === "business" ? <><IconButton name="create-outline" label={`${t("rename")}: ${w.name}`} onPress={() => setEditing({ id: w.id, name: w.name })} /><IconButton name="trash-outline" label={`${t("delete")}: ${w.name}`} onPress={() => setRemoving(w)} /></> : null}
        </Card>
      ))}
      <View style={{ gap: 12, marginTop: 12 }}>
        <T size="heading" accessibilityRole="header">{t("newWorkspace")}</T>
        <Field label={t("workspaceName")} value={name} onChangeText={setName} maxLength={80} />
        <Note text={error} />
        <Button label={t("create")} busy={busy} disabled={!name.trim()} onPress={() => act(supabase.from("workspaces").insert({ name: name.trim(), kind: "business" }).select("id").single(), (d) => { setName(""); app.choose(d.id); })} />
      </View>
      <Sheet open={Boolean(editing)} onClose={() => setEditing(null)} title={t("rename")}>
        <Field label={t("workspaceName")} value={editing?.name ?? ""} onChangeText={(n) => setEditing((e) => e && { ...e, name: n })} maxLength={80} />
        <Button label={t("save")} busy={busy} disabled={!editing?.name.trim()} onPress={() => act(supabase.from("workspaces").update({ name: editing!.name.trim() }).eq("id", editing!.id), () => setEditing(null))} />
      </Sheet>
      <Confirm open={Boolean(removing)} onClose={() => setRemoving(null)} title={`${t("deleteWorkspace")}: ${removing?.name ?? ""}`} info={t("deleteWorkspaceConfirm")} action={t("deleteWorkspace")} onConfirm={() => remove(removing!)} />
    </Screen>
  );
}
