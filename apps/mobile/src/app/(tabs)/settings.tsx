import { useState } from "react";
import { Linking, Platform, View } from "react-native";
import { router } from "expo-router";
import { setLang, useT, type Lang } from "@/lib/i18n";
import { forgetUser, useJobs } from "@/lib/jobs";
import { canListen, download, pause, remove, usePhoneSpeech } from "@/lib/phone-speech";
import { useRecorder } from "@/lib/recorder";
import { useApp, useLoad } from "@/lib/session";
import { callFunction, supabase, SUPPORT_EMAIL } from "@/lib/supabase";
import { Button, C, Card, Choice, Confirm, Field, Header, Icon, Note, S, Screen, T, type IconName } from "@/lib/ui";

/** Downloads, pauses and deletes the speech model that runs on the phone. */
function PhoneSpeech() {
  const { t, tError } = useT(), { state, progress, error } = usePhoneSpeech(), working = useJobs().some((j) => j.state === "working");
  if (Platform.OS !== "android") return null;
  if (!canListen()) return <Card><T bold>{t("phoneSpeech")}</T><T size="small" tone="soft">{t("phoneSpeechNo")}</T></Card>;
  return (
    <Card style={{ gap: 10 }}>
      <T bold>{t("phoneSpeech")}</T>
      <T size="small" tone={state === "ready" ? "good" : "soft"} accessibilityLiveRegion="polite">
        {state === "ready" ? t("phoneSpeechOn") : state === "checking" ? t("checkingFile") : state === "none" ? t("phoneSpeechInfo") : `${t("downloading")} ${progress}%`}
      </T>
      <Note text={error ? tError(error) : null} />
      {state === "none" ? <Button icon="download-outline" label={t("download")} onPress={() => void download()} /> : null}
      {state === "loading" ? <Button kind="quiet" label={t("pause")} onPress={pause} /> : null}
      {state === "paused" ? <Button label={t("resume")} onPress={() => void download()} /> : null}
      {state === "loading" || state === "paused" ? <Button kind="quiet" label={t("cancel")} onPress={() => remove()} /> : null}
      {state === "ready" ? <Button kind="quiet" label={t("removeModel")} disabled={working} onPress={() => remove()} /> : null}
    </Card>
  );
}

export default function Settings() {
  const { t, lang, rtl } = useT(), { user } = useApp(), recorder = useRecorder();
  const [asking, setAsking] = useState(false), [typed, setTyped] = useState("");
  const usage = useLoad<{ audio_seconds: number; questions: number }>(() => supabase.from("usage_daily").select("audio_seconds, questions").eq("day", new Date().toISOString().slice(0, 10)).maybeSingle() as any, [user?.id]);
  const row = (icon: IconName, label: string, onPress: () => void) => (
    <Card label={label} onPress={onPress} style={S.row}><Icon name={icon} color={C.accent} /><T style={{ flex: 1 }}>{label}</T><Icon name={rtl ? "chevron-back" : "chevron-forward"} size={18} /></Card>
  );
  return (
    <Screen>
      <Header title={t("settings")} />
      <T tone="soft" style={{ writingDirection: "ltr" }}>{user?.email}</T>
      {row("sparkles-outline", t("aiAccess"), () => router.push("/ai-access"))}
      {row("briefcase-outline", t("workspace"), () => router.push("/workspaces"))}
      <Card><T bold>{t("usage")}</T><T tone="soft">{`${t("audioMinutes")}: ${Math.ceil((usage.data?.audio_seconds ?? 0) / 60)}  ·  ${t("questions")}: ${usage.data?.questions ?? 0}`}</T></Card>
      <PhoneSpeech />
      <Choice<Lang> label={t("language")} value={lang} onChange={(l) => { if (!recorder.id) void setLang(l); }} options={[{ value: "ar", label: "العربية" }, { value: "en", label: "English" }]} />
      <T size="small" tone="soft">{t("languageRestart")}</T>
      {row("document-text-outline", t("privacy"), () => router.push("/legal/privacy"))}
      {row("reader-outline", t("terms"), () => router.push("/legal/terms"))}
      {row("mail-outline", t("support"), () => void Linking.openURL(`mailto:${SUPPORT_EMAIL}`))}
      <View style={{ gap: 10, marginTop: 8 }}>
        <Button kind="quiet" label={t("signOut")} disabled={Boolean(recorder.id)} onPress={() => supabase.auth.signOut({ scope: "local" })} />
        <Button kind="danger" label={t("deleteAccount")} disabled={Boolean(recorder.id)} onPress={() => { setTyped(""); setAsking(true); }} />
      </View>
      <Confirm open={asking} onClose={() => setAsking(false)} title={t("deleteAccount")} info={t("deleteAccountConfirm")} action={t("deleteAccount")} disabled={typed !== "DELETE"}
        onConfirm={async () => { await callFunction("delete-account", { confirm: "DELETE" }); forgetUser(user!.id); await supabase.auth.signOut({ scope: "local" }); }}>
        <Field label="DELETE" value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} keyboardType="default" />
      </Confirm>
    </Screen>
  );
}
