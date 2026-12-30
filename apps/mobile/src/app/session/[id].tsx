import { useEffect, useRef, useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { clock, facts, formatDate, formatTime, useT } from "@/lib/i18n";
import { deleteSession, indexAgain } from "@/lib/jobs";
import { useInstinctState } from "@/lib/instinct";
import { Playback, type AudioPart, type PlayFrom } from "@/lib/playback";
import { useRecorder } from "@/lib/recorder";
import { useApp, useLoad } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { Button, C, Card, Choice, Confirm, Empty, Field, Header, Icon, IconButton, Loading, Note, Quote, S, Screen, Sheet, T } from "@/lib/ui";

type Segment = { id: string; chunk_index: number; start_ms: number; text: string; edited_at: string | null; speaker: number | null };
type Item = { id?: string; text: string; segment_ids: string[] };
type Full = {
  id: string; title: string; started_at: string; duration_ms: number; status: string; audio_deleted_at: string | null; keep_audio: boolean; speaker_names: Record<string, string>;
  segments: Segment[]; session_chunks: AudioPart[]; summaries: { overview: string; key_points: Item[]; follow_ups: Item[] } | null; decisions: Item[];
  tasks: { id: string; title: string; owner_name: string | null; due_on: string | null; status: string; segment_ids: string[] }[];
};

/** One colour for each speaker. The name is always written too. */
const VOICES = ["#7cc4ff", "#ffb86b", "#8be28b", "#e59bff", "#ffd95e", "#ff9a9a"];

export default function SessionScreen() {
  const { id, segment } = useLocalSearchParams<{ id: string; segment?: string }>();
  const { t, lang, tError } = useT(), { user } = useApp();
  const [view, setView] = useState<"notes" | "transcript">(segment ? "transcript" : "notes"), [focus, setFocus] = useState(segment);
  const [editing, setEditing] = useState<{ segment?: Segment; speaker?: number | null; text: string } | null>(null), [asking, setAsking] = useState(false), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState<PlayFrom | null>(null), recording = Boolean(useRecorder().id);
  const list = useRef<FlatList<Segment>>(null);
  const { data: s, error: loadError, reload } = useLoad<Full>(async () => {
    const r = await supabase.from("sessions").select("id, title, started_at, duration_ms, status, audio_deleted_at, keep_audio, speaker_names, session_chunks(chunk_index, path, ranges), summaries(overview, key_points, follow_ups), decisions(id, text, segment_ids), tasks(id, title, owner_name, due_on, status, segment_ids)").eq("id", id).single();
    if (r.error) return r as any;
    const segments: Segment[] = [];
    for (let from = 0; ; from += 1000) { // the server returns at most 1000 rows at a time
      const p = await supabase.from("segments").select("id, chunk_index, start_ms, text, edited_at, speaker").eq("session_id", id).order("chunk_index").order("ordinal").range(from, from + 999);
      if (p.error) return p as any;
      segments.push(...p.data);
      if (p.data.length < 1000) break;
    }
    return { data: { ...r.data, segments }, error: null };
  }, [id]);

  const better = useInstinctState(id, reload);
  const lines = new Map(s?.segments.map((x) => [x.id, x]));
  const at = focus ? s?.segments.findIndex((x) => x.id === focus) ?? -1 : -1;
  useEffect(() => {
    if (view !== "transcript" || at < 0) return;
    const timer = setTimeout(() => list.current?.scrollToIndex({ index: at, viewPosition: 0.3, animated: false }), 50);
    return () => clearTimeout(timer);
  }, [view, at]);
  const show = (segmentId: string) => { setFocus(segmentId); setView("transcript"); };
  const back = () => router.canGoBack() ? router.back() : router.replace("/");
  const source = (ids: string[]) => { const x = lines.get(ids[0]); return x ? <Quote text={x.text} ms={x.start_ms} onPress={() => show(x.id)} /> : null; };

  async function save() {
    const e = editing!, text = e.text.trim();
    const naming = !e.segment && Boolean(e.speaker); // an empty name goes back to "Speaker 1"
    if (!text && !naming) return;
    setBusy(true); setError(null);
    try {
      const r = e.segment
        ? await supabase.from("segments").update({ speaker: e.speaker ?? null, ...(text !== e.segment.text && { text, edited_at: new Date().toISOString() }) }).eq("id", e.segment.id)
        : naming ? await supabase.from("sessions").update({ speaker_names: { ...s!.speaker_names, [e.speaker!]: text.slice(0, 60) || undefined } }).eq("id", id)
        : await supabase.from("sessions").update({ title: text.slice(0, 200) }).eq("id", id);
      if (r.error) throw r.error;
      setEditing(null); reload();
      if (e.segment && text !== e.segment.text) { await indexAgain(id, user!.id); reload(); } // search has to learn the corrected words
    } catch (x: any) { setError(tError(x?.code)); } finally { setBusy(false); }
  }

  if (!s) return <Screen><Header title="" onBack={back} />{loadError ? <Note text={tError(loadError)} /> : <Loading />}</Screen>;
  // Only the person who recorded has the audio, and playing would spoil a recording that is running.
  const audio = s.keep_audio && !s.audio_deleted_at && !recording ? s.session_chunks.filter((p) => p.path.startsWith(`${user?.id}/`)).sort((a, b) => a.chunk_index - b.chunk_index) : [];
  const speakers = [...new Set(s.segments.flatMap((x) => x.speaker ?? []))].sort((a, b) => a - b);
  const nameOf = (n: number) => s.speaker_names[n] ?? `${t("speaker")} ${n}`;
  const top = (
    <View style={{ gap: 12, paddingBottom: 12 }}>
      <Header onBack={back}><IconButton name="create-outline" label={t("rename")} onPress={() => setEditing({ text: s.title })} /><IconButton name="trash-outline" label={t("deleteSession")} onPress={() => setAsking(true)} /></Header>
      <T size="title" accessibilityRole="header" content={s.title || t("untitled")} style={{ fontSize: 24, lineHeight: 34 }} />
      <View style={[S.row, { flexWrap: "wrap", gap: 8 }]}>
        <T size="small" tone="soft">{facts(formatDate(s.started_at, lang), formatTime(s.started_at, lang), clock(s.duration_ms), speakers.length > 1 && `${t("speakers")}: ${speakers.length}`)}</T>
        {s.audio_deleted_at ? <View style={[S.row, { gap: 4 }]}><Icon name="shield-checkmark-outline" size={16} color={C.good} /><T size="small" tone="good">{`${t("audioDeleted")} ${formatTime(s.audio_deleted_at, lang)}`}</T></View>
          : s.keep_audio ? <T size="small" tone="warn">{t("audioKept")}</T> : null}
      </View>
      {better ? <T size="small" tone={better === "done" ? "good" : "soft"}>{t(better === "done" ? "instinctDone" : "instinctWaiting")}</T> : null}
      {s.status !== "ready" ? <Note tone="warn" text={t("processing")} /> : null}
      <Note text={error} />
      <Choice value={view} onChange={setView} options={[{ value: "notes", label: t("summary") }, { value: "transcript", label: t("transcript") }]} />
    </View>
  );
  const group = (title: string, items: Item[]) => items.length ? <View style={{ gap: 10 }}><T size="heading" accessibilityRole="header">{title}</T>{items.map((i) => <Card key={i.id ?? i.text}><T content={i.text} />{source(i.segment_ids)}</Card>)}</View> : null;

  return (
    <>
      {view === "transcript" ? (
        <Screen scroll={false} edges={audio.length ? ["top", "bottom"] : ["top"]} footer={playing && audio.length ? <Playback parts={audio} from={playing} onMove={setPlaying} onClose={() => setPlaying(null)} /> : null}>
          <FlatList ref={list} data={s.segments} keyExtractor={(x) => x.id} ListHeaderComponent={top} contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
            onScrollToIndexFailed={(e) => { list.current?.scrollToOffset({ offset: e.averageItemLength * e.index, animated: false }); setTimeout(() => list.current?.scrollToIndex({ index: e.index, viewPosition: 0.3, animated: false }), 120); }}
            ListEmptyComponent={<Empty icon="volume-mute-outline" title={t("nothingSaid")} />}
            renderItem={({ item, index }) => (<>
              {item.speaker && speakers.length > 1 && item.speaker !== s.segments[index - 1]?.speaker ? (
                <Pressable accessibilityRole="button" accessibilityLabel={nameOf(item.speaker)} accessibilityHint={t("rename")} onPress={() => setEditing({ speaker: item.speaker, text: s.speaker_names[item.speaker!] ?? "" })}
                  style={[S.row, { gap: 8, minHeight: 44, paddingTop: 10, paddingHorizontal: 10 }]}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: VOICES[(item.speaker - 1) % VOICES.length] }} />
                  <T size="small" bold content={nameOf(item.speaker)} style={{ color: VOICES[(item.speaker - 1) % VOICES.length] }} />
                </Pressable>) : null}
              <View style={[{ flexDirection: "row", gap: 12, paddingHorizontal: 10, borderRadius: 10 }, item.id === focus && { backgroundColor: C.raised, borderStartWidth: 3, borderStartColor: C.accent }]}>
                <Pressable disabled={!audio.length} accessibilityRole={audio.length ? "button" : undefined} accessibilityLabel={audio.length ? `${t("play")} ${clock(item.start_ms)}` : undefined} hitSlop={{ left: 10 }}
                  onPress={() => { setFocus(item.id); setPlaying({ chunk: item.chunk_index, ms: item.start_ms }); }} style={{ width: 56, paddingVertical: 10, gap: 2 }}>
                  <T size="small" tone={audio.length || item.id === focus ? "accent" : "soft"} style={{ fontVariant: ["tabular-nums"], lineHeight: 25 }}>{clock(item.start_ms)}</T>
                  {audio.length ? <Icon name="play-circle-outline" size={20} color={C.accent} /> : null}
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={item.text} accessibilityHint={t("edit")} onPress={() => setEditing({ segment: item, speaker: item.speaker, text: item.text })} style={{ flex: 1, paddingVertical: 10 }}><T content={item.text} /></Pressable>
              </View></>)} />
        </Screen>
      ) : (
        <Screen>
          {top}
          {s.summaries?.overview ? <T content={s.summaries.overview} /> : s.status === "ready" ? <Empty icon="volume-mute-outline" title={t("nothingSaid")} /> : null}
          {group(t("decisions"), s.decisions)}
          {s.tasks.length ? <T size="heading" accessibilityRole="header">{t("tasks")}</T> : null}
          {s.tasks.map((k) => (
            <Card key={k.id}><T content={k.title} style={k.status === "done" && { textDecorationLine: "line-through", color: C.soft }} />
              {k.owner_name || k.due_on ? <T size="small" tone="warn">{facts(k.owner_name, k.due_on && formatDate(k.due_on, lang))}</T> : null}{source(k.segment_ids)}</Card>))}
          {group(t("followUps"), s.summaries?.follow_ups ?? [])}
          {group(t("keyPoints"), s.summaries?.key_points ?? [])}
        </Screen>
      )}
      <Sheet open={Boolean(editing)} onClose={() => setEditing(null)} title={editing?.segment ? t("edit") : t("rename")}>
        {editing?.segment && speakers.length > 1 ? <Choice label={t("whoSaid")} value={String(editing.speaker)} onChange={(v) => setEditing((e) => e && { ...e, speaker: Number(v) })} options={speakers.map((n) => ({ value: String(n), label: nameOf(n) }))} /> : null}
        <Field label={editing?.segment ? t("transcript") : editing?.speaker ? t("speakerName") : t("rename")} value={editing?.text ?? ""} onChangeText={(text) => setEditing((e) => e && { ...e, text })} multiline={Boolean(editing?.segment)} maxLength={editing?.segment ? 5000 : editing?.speaker ? 60 : 200} />
        <Button label={t("save")} busy={busy} onPress={save} />
      </Sheet>
      <Confirm open={asking} onClose={() => setAsking(false)} title={t("deleteSession")} info={t("deleteSessionConfirm")} action={t("delete")} onConfirm={async () => { await deleteSession(id, user!.id); back(); }} />
    </>
  );
}
