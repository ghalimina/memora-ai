import { useState } from "react";
import { Pressable, View } from "react-native";
import { facts, formatDate, localDate, useT } from "@/lib/i18n";
import { useApp, useLoad } from "@/lib/session";
import { errorCode, supabase } from "@/lib/supabase";
import { WorkspaceSwitch } from "@/lib/workspace-switch";
import { Button, C, Choice, Empty, Field, Header, Icon, IconButton, Loading, Note, S, Screen, Sheet, T } from "@/lib/ui";
import { openSource } from "./index";

type Task = { id: string; title: string; owner_name: string | null; due_on: string | null; status: "open" | "done"; session_id: string | null; segment_ids: string[] };
type Draft = { id?: string; title: string; owner_name: string; due_on: string };
const validDate = (s: string) => !s || (/^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toJSON()?.slice(0, 10) === s);

export default function Tasks() {
  const { t, lang, tError } = useT(), { workspace } = useApp();
  const [status, setStatus] = useState<Task["status"]>("open"), [draft, setDraft] = useState<Draft | null>(null), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const tasks = useLoad<Task[]>(() => supabase.from("tasks").select("id, title, owner_name, due_on, status, session_id, segment_ids").eq("workspace_id", workspace!.id).eq("status", status).order("due_on", { nullsFirst: false }).order("created_at", { ascending: false }).limit(200) as any, [workspace?.id, status]);
  async function act(q: PromiseLike<{ error: any }>) {
    setBusy(true);
    const r = await q;
    setBusy(false);
    setError(r.error ? tError(await errorCode(r.error)) : null);
    if (!r.error) { setDraft(null); tasks.reload(); }
  }
  const save = () => {
    const d = draft!, row = { title: d.title.trim(), owner_name: d.owner_name.trim() || null, due_on: d.due_on || null };
    return act(d.id ? supabase.from("tasks").update(row).eq("id", d.id) : supabase.from("tasks").insert({ ...row, workspace_id: workspace!.id }));
  };
  return (
    <Screen footer={<View style={{ padding: 12, paddingHorizontal: 20, borderTopWidth: 1, borderTopColor: C.line }}><Button kind="quiet" icon="add" label={t("addTask")} onPress={() => setDraft({ title: "", owner_name: "", due_on: "" })} /></View>}>
      <Header title={t("tasks")}><WorkspaceSwitch /></Header>
      <Choice value={status} onChange={setStatus} options={[{ value: "open", label: t("open") }, { value: "done", label: t("done") }]} />
      <Note text={draft ? null : error ?? (tasks.error ? tError(tasks.error) : null)} />
      {!tasks.data && !tasks.error ? <Loading /> : null}
      {tasks.data && !tasks.data.length ? <Empty icon="checkmark-circle-outline" title={t("noTasks")} info={t("noTasksInfo")} /> : null}
      {tasks.data?.map((k) => {
        const late = k.status === "open" && k.due_on !== null && k.due_on < localDate();
        return (
          <View key={k.id} style={[S.card, S.row, { alignItems: "flex-start" }]}>
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: k.status === "done" }} accessibilityLabel={k.title} hitSlop={12} onPress={() => act(supabase.from("tasks").update({ status: k.status === "done" ? "open" : "done" }).eq("id", k.id))}><Icon name={k.status === "done" ? "checkmark-circle" : "ellipse-outline"} size={26} color={k.status === "done" ? C.good : C.soft} /></Pressable>
            <Pressable accessibilityRole="button" accessibilityHint={t("edit")} style={{ flex: 1 }} onPress={() => setDraft({ id: k.id, title: k.title, owner_name: k.owner_name ?? "", due_on: k.due_on ?? "" })}>
              <T content={k.title} />
              {k.owner_name || k.due_on ? <T size="small" tone={late ? "bad" : "soft"}>{facts(k.owner_name, k.due_on && `${late ? t("overdue") : t("due")} ${formatDate(k.due_on, lang)}`)}</T> : null}
            </Pressable>
            {k.session_id ? <IconButton name="document-text-outline" label={t("source")} color={C.accent} onPress={() => openSource(k.session_id!, k.segment_ids[0])} /> : null}
          </View>
        );
      })}
      <Sheet open={Boolean(draft)} onClose={() => setDraft(null)} title={draft?.id ? t("edit") : t("addTask")}>
        <Field label={t("taskTitle")} value={draft?.title ?? ""} onChangeText={(title) => setDraft((d) => d && { ...d, title })} maxLength={500} multiline />
        <Field label={t("owner")} value={draft?.owner_name ?? ""} onChangeText={(owner_name) => setDraft((d) => d && { ...d, owner_name })} maxLength={100} />
        <Field label={t("dueDate")} value={draft?.due_on ?? ""} onChangeText={(due_on) => setDraft((d) => d && { ...d, due_on })} keyboardType="numbers-and-punctuation" maxLength={10} />
        <Note text={draft ? error : null} />
        <Button label={t("save")} busy={busy} disabled={!draft?.title.trim() || !validDate(draft.due_on)} onPress={save} />
        {draft?.id ? <Button kind="danger" label={t("delete")} onPress={() => act(supabase.from("tasks").delete().eq("id", draft.id!))} /> : null}
      </Sheet>
    </Screen>
  );
}
