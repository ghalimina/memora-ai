import { useEffect, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import { randomUUID } from "expo-crypto";
import { clock, facts, formatDate, formatTime, localDate, useT, type Key } from "@/lib/i18n";
import { addUpload, forget, retry, useJobs, type Job } from "@/lib/jobs";
import { PeopleChoice, type People } from "@/lib/people";
import { PhoneModel } from "@/lib/phone-model";
import { useRecorder } from "@/lib/recorder";
import { useApp, useLoad } from "@/lib/session";
import { errorCode, supabase } from "@/lib/supabase";
import { WorkspaceSwitch } from "@/lib/workspace-switch";
import { Button, C, Card, Confirm, Empty, Field, Header, Icon, IconButton, Loading, Note, Quote, S, Screen, Sheet, T, Toggle } from "@/lib/ui";

type Row = { id: string; title: string; started_at: string; duration_ms: number; status: string; summaries: { overview: string } | null };
type Hit = { session_id: string; session_title: string; started_at: string; start_ms: number; content: string; segment_ids: string[] };
type SummaryHit = { session_id: string; title: string; started_at: string; overview: string };
type Suggestion = { id: string; kind: "overdue_task" | "decision_without_follow_up"; tasks: { title: string; session_id: string | null; segment_ids: string[] } | null; decisions: { text: string; session_id: string; segment_ids: string[] } | null };

const STEPS: Record<Job["step"], Key> = { prepare: "prepare", upload: "uploading", transcribe: "transcribe", speakers: "tellingApart", analyze: "analyze", embed: "embed" };
export const openSource = (session: string, segment?: string) => router.push({ pathname: "/session/[id]", params: { id: session, ...(segment && { segment }) } });

function JobCard({ job }: { job: Job }) {
  const { t, tError } = useT();
  const [asking, setAsking] = useState(false);
  const done = job.parts?.filter((p) => p.done || p.heard).length ?? 0;
  const text = job.state === "failed" ? tError(job.error ?? "internal")
    : job.state === "waiting" ? t(job.error === "quota_reached" ? "waitingQuota" : job.error === "offline" ? "waitingOffline" : "waitingAi")
    : job.state === "queued" ? t("queued") : `${t(STEPS[job.step])}${job.step === "transcribe" && (job.parts?.length ?? 0) > 1 ? ` ${done}/${job.parts!.length}` : ""}`;
  return (
    <Card style={{ borderColor: job.state === "failed" ? C.bad : C.accent }}>
      <View style={S.row}>
        <Icon name={job.state === "failed" ? "alert-circle-outline" : job.state === "waiting" ? "time-outline" : "sync-outline"} color={job.state === "failed" ? C.bad : C.accent} />
        <View style={{ flex: 1 }}>{job.title ? <T bold content={job.title} numberOfLines={1} /> : <T bold>{t("recordTitle")}</T>}<T size="small" tone={job.state === "failed" ? "bad" : "soft"} accessibilityLiveRegion="polite">{text}</T></View>
        {job.state === "failed" ? <IconButton name="trash-outline" label={t("delete")} onPress={() => setAsking(true)} /> : null}
      </View>
      {job.state === "failed" || job.state === "waiting" ? <Button kind="quiet" label={t("retry")} onPress={() => retry(job.id)} /> : null}
      <Confirm open={asking} onClose={() => setAsking(false)} title={t("discard")} info={t("discardConfirm")} action={t("delete")} onConfirm={() => forget(job.id)} />
    </Card>
  );
}

export default function Memories() {
  const { t, lang, tError } = useT(), { user, workspace } = useApp(), recorder = useRecorder();
  const jobs = useJobs().filter((j) => j.userId === user?.id && j.workspaceId === workspace?.id && j.state !== "recording");
  const [query, setQuery] = useState(""), [hits, setHits] = useState<{ said: Hit[]; summaries: SummaryHit[] } | null>(null), [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ uri: string; name: string } | null>(null), [agreed, setAgreed] = useState(false), [people, setPeople] = useState<People>("auto"), [busy, setBusy] = useState(false);
  const sessions = useLoad<Row[]>(() => supabase.from("sessions").select("id, title, started_at, duration_ms, status, summaries(overview)").eq("workspace_id", workspace!.id).order("started_at", { ascending: false }).limit(100) as any, [workspace?.id]);
  const attention = useLoad<Suggestion[]>(async () => {
    await supabase.rpc("refresh_suggestions", { p_today: localDate() });
    return await supabase.from("suggestions").select("id, kind, tasks(title, session_id, segment_ids), decisions(text, session_id, segment_ids)").eq("workspace_id", workspace!.id).eq("status", "new").order("created_at", { ascending: false }).limit(3) as any;
  }, [workspace?.id]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return setHits(null);
    let live = true;
    const timer = setTimeout(async () => {
      const [said, summaries] = await Promise.all([
        supabase.rpc("search_memories", { p_query: q, p_workspace: workspace!.id, p_limit: 20 }),
        supabase.rpc("search_summaries", { p_query: q, p_workspace: workspace!.id, p_limit: 10 }),
      ]);
      if (!live) return;
      const failed = said.error ?? summaries.error;
      setError(failed ? tError(await errorCode(failed)) : null);
      setHits({ said: (said.data ?? []) as Hit[], summaries: (summaries.data ?? []) as SummaryHit[] });
    }, 300);
    return () => { live = false; clearTimeout(timer); };
  }, [query, workspace?.id]);

  async function importAudio() {
    setError(null);
    const r = await DocumentPicker.getDocumentAsync({ type: "audio/*", copyToCacheDirectory: true });
    if (r.canceled) return;
    setAgreed(false); setPeople("auto"); setPicked(r.assets[0]);
  }
  /** Only after the user confirms that the people in it agreed, because that confirmation is saved with the session. */
  async function addPicked() {
    setBusy(true);
    try { await addUpload(picked!.uri, picked!.name, { id: randomUUID(), userId: user!.id, workspaceId: workspace!.id, keepAudio: false, language: null, people: people === "auto" ? null : Number(people) }); }
    catch { setError(tError("unreadable_audio")); }
    finally { setBusy(false); setPicked(null); }
  }
  async function resolve(s: Suggestion, status: "dismissed" | "done") {
    await supabase.from("suggestions").update({ status }).eq("id", s.id);
    attention.reload();
  }
  async function makeTask(s: Suggestion) {
    const r = await supabase.from("tasks").insert({ workspace_id: workspace!.id, title: s.decisions!.text.slice(0, 500) });
    if (r.error) return setError(tError(await errorCode(r.error)));
    await resolve(s, "done");
  }

  const waiting = new Set(jobs.map((j) => j.id));
  const rows = (sessions.data ?? []).filter((s) => !waiting.has(s.id));
  // Shown together, so suggestions that arrive late do not push the list under the user's finger.
  const settled = Boolean(attention.data || attention.error);
  const day = (iso: string) => { const d = localDate(new Date(iso)); return d === localDate() ? t("today") : d === localDate(new Date(Date.now() - 864e5)) ? t("yesterday") : formatDate(iso, lang); };

  return (
    <Screen footer={
      <View style={[S.row, { padding: 12, paddingHorizontal: 20, borderTopWidth: 1, borderTopColor: C.line }]}>
        <Button style={{ flex: 1 }} icon={recorder.id ? "radio-button-on" : "mic"} label={recorder.id ? `${t("recording")}  ${clock(recorder.seconds * 1000)}` : t("record")} onPress={() => router.push("/record")} />
        <IconButton name="folder-open-outline" label={t("upload")} onPress={importAudio} />
      </View>}>
      <Header title={t("memories")}><WorkspaceSwitch /></Header>
      <Field label={t("search")} value={query} onChangeText={setQuery} returnKeyType="search" autoCorrect={false} clearButtonMode="while-editing" />
      <Note text={error ?? (sessions.error ? tError(sessions.error) : null)} />
      {hits ? (hits.said.length || hits.summaries.length ? <>
        {hits.summaries.length ? <T size="heading" accessibilityRole="header">{t("inSummaries")}</T> : null}
        {hits.summaries.map((s) => (
          <Card key={s.session_id} label={s.title || t("untitled")} onPress={() => openSource(s.session_id)}>
            <T bold content={s.title || t("untitled")} numberOfLines={2} /><T size="small" tone="soft" content={s.overview} numberOfLines={3} /><T size="small" tone="soft">{day(s.started_at)}</T>
          </Card>
        ))}
        {hits.said.length ? <T size="heading" accessibilityRole="header">{t("inTranscripts")}</T> : null}
        {hits.said.map((h) => (
        <Card key={h.session_id + h.start_ms}><T size="small" bold content={h.session_title || t("untitled")} /><Quote text={h.content} ms={h.start_ms} where={day(h.started_at)} onPress={() => openSource(h.session_id, h.segment_ids[0])} /></Card>
        ))}
      </> : <Empty icon="search-outline" title={t("noResults")} />) : (
        <>
          <PhoneModel />
          {jobs.map((j) => <JobCard key={j.id} job={j} />)}
          {sessions.data && attention.data?.length ? <T size="heading" accessibilityRole="header">{t("attention")}</T> : null}
          {sessions.data && attention.data?.map((s) => {
            const from = s.tasks ?? s.decisions;
            return (
              <Card key={s.id}>
                <T size="small" tone="warn">{t(s.kind === "overdue_task" ? "suggestionTask" : "suggestionDecision")}</T>
                <T content={s.tasks?.title ?? s.decisions?.text ?? ""} />
                <View style={[S.row, { flexWrap: "wrap", gap: 16 }]}>
                  {s.decisions ? <Button kind="link" label={t("makeTask")} onPress={() => makeTask(s)} /> : null}
                  {from?.session_id ? <Button kind="link" label={t("source")} onPress={() => openSource(from.session_id!, from.segment_ids[0])} /> : null}
                  <Button kind="link" label={t("dismiss")} onPress={() => resolve(s, "dismissed")} />
                </View>
              </Card>
            );
          })}
          {!sessions.error && !(sessions.data && settled) ? <Loading /> : null}
          {sessions.data && settled && !rows.length && !jobs.length ? <Empty icon="mic-outline" title={t("noMemories")} info={t("noMemoriesInfo")} /> : null}
          {settled && rows.map((s, i) => (
            <View key={s.id} style={{ gap: 10 }}>
              {i === 0 || day(rows[i - 1].started_at) !== day(s.started_at) ? <T size="small" tone="soft" bold accessibilityRole="header">{day(s.started_at)}</T> : null}
              <Card label={s.title || t("untitled")} onPress={() => openSource(s.id)}>
                <T bold content={s.title || t("untitled")} numberOfLines={2} />
                {s.summaries?.overview ? <T size="small" tone="soft" content={s.summaries.overview} numberOfLines={2} /> : null}
                <T size="small" tone={s.status === "ready" ? "soft" : "warn"}>{s.status === "ready" ? facts(formatTime(s.started_at, lang), clock(s.duration_ms)) : t("processing")}</T>
              </Card>
            </View>
          ))}
        </>
      )}
      <Sheet open={Boolean(picked)} onClose={() => { if (!busy) setPicked(null); }} title={t("upload")}>
        <T tone="soft" content={picked?.name ?? ""} numberOfLines={2} />
        <Toggle label={t("everyoneAgreed")} value={agreed} onChange={setAgreed} />
        <PeopleChoice value={people} onChange={setPeople} />
        <Button label={t("addFile")} busy={busy} disabled={!agreed} onPress={addPicked} />
        <Button kind="quiet" label={t("cancel")} disabled={busy} onPress={() => setPicked(null)} />
      </Sheet>
    </Screen>
  );
}
