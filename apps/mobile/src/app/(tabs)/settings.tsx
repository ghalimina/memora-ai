import { useState } from "react";
import { Linking, View } from "react-native";
import { router } from "expo-router";
import { setLang, useT, type Lang } from "@/lib/i18n";
import { forgetUser } from "@/lib/jobs";
import { useRecorder } from "@/lib/recorder";
import { useApp, useLoad } from "@/lib/session";
import { callFunction, supabase, SUPPORT_EMAIL } from "@/lib/supabase";
import { Button, C, Card, Choice, Confirm, Field, Header, Icon, S, Screen, T, type IconName } from "@/lib/ui";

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
      {row("mail-unread-outline", t("instinct"), () => router.push("/instinct"))}
      {row("briefcase-outline", t("workspace"), () => router.push("/workspaces"))}
      <Card><T bold>{t("usage")}</T><T tone="soft">{`${t("audioMinutes")}: ${Math.ceil((usage.data?.audio_seconds ?? 0) / 60)}  ·  ${t("questions")}: ${usage.data?.questions ?? 0}`}</T></Card>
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
