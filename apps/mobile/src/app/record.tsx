import { useEffect, useRef, useState } from "react";
import { Linking, View } from "react-native";
import { router } from "expo-router";
import { clock, useT } from "@/lib/i18n";
import { phoneCanWrite } from "@/lib/jobs";
import { useRecorder } from "@/lib/recorder";
import { useApp } from "@/lib/session";
import { PeopleChoice, type People } from "@/lib/people";
import { WorkspaceSwitch } from "@/lib/workspace-switch";
import { Button, C, Choice, Confirm, Header, Icon, Note, S, Screen, T, Toggle } from "@/lib/ui";

const BARS = 36;
const close = () => router.canGoBack() ? router.back() : router.replace("/");

/** The last seconds of real microphone level, so the user can see that they are being heard. */
function Level() {
  const { level, seconds, paused } = useRecorder();
  const history = useRef<number[]>(Array(BARS).fill(0));
  useEffect(() => { if (!paused) history.current = [...history.current.slice(1), level]; }, [level, seconds, paused]);
  return <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, height: 96 }}>{history.current.map((v, i) => <View key={i} style={{ width: 5, borderRadius: 3, height: 5 + v * 90, backgroundColor: paused ? C.line : C.accent }} />)}</View>;
}

export default function Record() {
  const { t, tError } = useT(), { user, workspace } = useApp(), r = useRecorder();
  const [agreed, setAgreed] = useState(false), [keepAudio, setKeepAudio] = useState(false), [language, setLanguage] = useState<"auto" | "ar" | "en">("auto"), [people, setPeople] = useState<People>("auto"), [phoneWords, setPhoneWords] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState<"mic" | "other" | null>(null), [asking, setAsking] = useState(false);

  async function start() {
    setBusy(true); setError(null);
    try { if (await r.start({ userId: user!.id, workspaceId: workspace!.id, keepAudio, language: language === "auto" ? null : language, people: people === "auto" ? null : Number(people), phoneWords: phoneWords && language !== "en" }) === "no_permission") setError("mic"); }
    catch { setError("other"); } finally { setBusy(false); }
  }

  if (r.id) return (
    <Screen edges={["top", "bottom"]} style={{ flexGrow: 1, justifyContent: "space-between" }}>
      <Header title={r.paused ? t("paused") : t("recording")} onBack={close} />
      <View style={{ alignItems: "center", gap: 28 }}>
        <Level />
        <T accessibilityLabel={clock(r.seconds * 1000)} style={{ fontSize: 60, lineHeight: 72, fontWeight: "300", fontVariant: ["tabular-nums"], writingDirection: "ltr" }}>{clock(r.seconds * 1000)}</T>
        {r.interrupted ? <Note tone="warn" text={t("interrupted")} /> : <T tone="soft" style={{ textAlign: "center" }}>{t("canLock")}</T>}
      </View>
      <View style={{ gap: 10 }}>
        <Button label={t("stop")} icon="stop" busy={busy} onPress={async () => { setBusy(true); await r.stop(); close(); }} />
        <View style={S.row}>
          <Button kind="quiet" style={{ flex: 1 }} icon={r.paused || r.interrupted ? "play" : "pause"} label={r.paused || r.interrupted ? t("resume") : t("pause")} onPress={r.paused || r.interrupted ? r.resume : r.pause} />
          <Button kind="danger" style={{ flex: 1 }} label={t("discard")} onPress={() => setAsking(true)} />
        </View>
      </View>
      <Confirm open={asking} onClose={() => setAsking(false)} title={t("discard")} info={t("discardConfirm")} action={t("discard")} onConfirm={async () => { await r.discard(); close(); }} />
    </Screen>
  );

  return (
    <Screen edges={["top", "bottom"]} footer={<View style={{ padding: 20, paddingTop: 8 }}><Button icon="mic" label={t("start")} busy={busy} disabled={!agreed || !workspace} onPress={start} /></View>}>
      <Header title={t("recordTitle")} onBack={close}><WorkspaceSwitch /></Header>
      <Toggle label={t("everyoneAgrees")} value={agreed} onChange={setAgreed} />
      <Toggle label={t("keepAudio")} info={t("keepAudioInfo")} value={keepAudio} onChange={setKeepAudio} />
      <Choice label={t("spoken")} value={language} onChange={setLanguage} options={[{ value: "auto", label: t("auto") }, { value: "ar", label: t("arabic") }, { value: "en", label: t("english") }]} />
      {language !== "en" && phoneCanWrite() ? <Toggle label={t("phoneWords")} info={t("phoneWordsInfo")} value={phoneWords} onChange={setPhoneWords} /> : null}
      <PeopleChoice value={people} onChange={setPeople} />
      <View style={[S.row, { alignItems: "flex-start" }]}><Icon name="call-outline" size={18} /><T size="small" tone="soft" style={{ flex: 1 }}>{t("callsInfo")}</T></View>
      {error === "mic" ? <><Note text={t("micDenied")} /><Button kind="quiet" label={t("openSettings")} onPress={() => Linking.openSettings()} /></> : <Note text={error ? tError("internal") : null} />}
    </Screen>
  );
}
