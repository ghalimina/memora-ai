import { useEffect, useRef, useState, type ComponentRef } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from "react-native";
import type { Answer, Citation } from "../../../../../supabase/functions/_shared/evidence.ts";
import { facts, formatDate, localDate, useT, type Key } from "@/lib/i18n";
import { useApp, useLoad } from "@/lib/session";
import { callFunction, supabase } from "@/lib/supabase";
import { WorkspaceSwitch } from "@/lib/workspace-switch";
import { Button, C, Confirm, Empty, Header, Icon, IconButton, isRtl, Note, Quote, S, Screen, T } from "@/lib/ui";
import { openSource } from "./index";

type Message = { id: string; role: "user" | "assistant"; content: string; grounded: boolean | null; citations: Citation[][] };
const IDEAS: Key[] = ["ask1", "ask2", "ask3"];

export default function Ask() {
  const { t, lang, rtl, tError } = useT(), { workspace } = useApp();
  const [text, setText] = useState(""), [pending, setPending] = useState<string | null>(null), [error, setError] = useState<string | null>(null), [asking, setAsking] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const chat = useLoad<Message[]>(async () => {
    const r = await supabase.from("chat_messages").select("id, role, content, grounded, citations").eq("workspace_id", workspace!.id).order("created_at", { ascending: false }).order("role").limit(40);
    return { data: r.data?.reverse() as Message[] ?? null, error: r.error };
  }, [workspace?.id]);
  const messages = chat.data ?? [];
  useEffect(() => { setPending(null); setError(null); }, [workspace?.id]);

  async function send(question = text.trim()) {
    if (!question || pending) return;
    setText(""); setPending(question); setError(null);
    try {
      await callFunction<Answer>("ask", { workspace_id: workspace!.id, question, local_date: localDate(), language: isRtl(question, rtl) ? "ar" : "en", history: messages.slice(-6).map((m) => ({ role: m.role, content: m.content || "-" })) });
      chat.reload();
    } catch (e: any) { setError(tError(e.code)); setText(question); setPending(null); }
  }
  useEffect(() => { if (pending && messages.at(-2)?.content === pending) setPending(null); }, [chat.data]);

  const bubble = (q: string) => <View style={{ alignSelf: "flex-end", maxWidth: "85%", backgroundColor: C.raised, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 }}><T content={q} /></View>;
  return (
    <Screen scroll={false}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView ref={scroll} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 18, flexGrow: 1 }}>
          <Header title={t("ask")}>{messages.length ? <IconButton name="trash-outline" label={t("clearChat")} onPress={() => setAsking(true)} /> : null}<WorkspaceSwitch /></Header>
          {chat.data && !messages.length && !pending ? (
            <Empty icon="chatbubble-ellipses-outline" title={t("askEmpty")} info={t("askEmptyInfo")}><View style={{ gap: 8, marginTop: 12, alignSelf: "stretch" }}>{IDEAS.map((k) => <Button key={k} kind="quiet" label={t(k)} onPress={() => send(t(k))} />)}</View></Empty>
          ) : null}
          {messages.map((m) => m.role === "user" ? <View key={m.id}>{bubble(m.content)}</View> : (
            <View key={m.id} style={{ gap: 14 }}>
              {m.grounded ? m.content.split("\n").map((line, i) => (
                <View key={i} style={{ gap: 8 }}><T content={line} />{(m.citations[i] ?? []).map((c) => <Quote key={c.segment_id} text={c.quote} ms={c.start_ms} where={facts(c.session_title || t("untitled"), formatDate(c.started_at, lang))} onPress={() => openSource(c.session_id, c.segment_id)} />)}</View>
              )) : <View style={S.row}><Icon name="help-circle-outline" /><T tone="soft" style={{ flex: 1 }}>{t("notFound")}</T></View>}
            </View>
          ))}
          {pending ? <>{bubble(pending)}<T tone="soft" accessibilityLiveRegion="polite">{t("thinking")}…</T></> : null}
          <Note text={error ?? (chat.error ? tError(chat.error) : null)} />
        </ScrollView>
        <View style={[S.row, { padding: 12, borderTopWidth: 1, borderTopColor: C.line, alignItems: "flex-end" }]}>
          <TextInput accessibilityLabel={t("askPlaceholder")} placeholder={t("askPlaceholder")} placeholderTextColor={C.soft} value={text} onChangeText={setText} multiline maxLength={1000}
            style={[S.input, { flex: 1, maxHeight: 130, textAlign: isRtl(text, rtl) ? "right" : "left" }]} />
          <IconButton name={rtl ? "arrow-back-circle" : "arrow-forward-circle"} size={34} label={t("send")} color={text.trim() && !pending ? C.accent : C.line} onPress={() => send()} />
        </View>
      </KeyboardAvoidingView>
      <Confirm open={asking} onClose={() => setAsking(false)} title={t("clearChat")} info={t("clearChatConfirm")} action={t("clearChat")} onConfirm={async () => { const r = await supabase.from("chat_messages").delete().eq("workspace_id", workspace!.id); if (r.error) throw r.error; chat.reload(); }} />
    </Screen>
  );
}
