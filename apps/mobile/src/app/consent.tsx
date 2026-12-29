import { useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { useT, type Key } from "@/lib/i18n";
import { useApp } from "@/lib/session";
import { errorCode, supabase } from "@/lib/supabase";
import { Button, C, Header, Icon, Note, S, Screen, T, type IconName } from "@/lib/ui";

const POINTS: [IconName, Key][] = [["trash-outline", "consent1"], ["server-outline", "consent2"], ["lock-closed-outline", "consent3"]];

export default function Consent() {
  const { t, tError } = useT(), app = useApp();
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  async function agree() {
    setBusy(true); setError(null);
    try { await app.agree(); } catch (e) { setError(tError(await errorCode(e))); } finally { setBusy(false); }
  }
  return (
    <Screen edges={["top", "bottom"]} style={{ flexGrow: 1 }}>
      <Header title={t("consentTitle")} />
      <View style={{ gap: 20, flex: 1 }}>
        {POINTS.map(([icon, k]) => <View key={k} style={[S.row, { alignItems: "flex-start" }]}><Icon name={icon} color={C.accent} /><T style={{ flex: 1 }}>{t(k)}</T></View>)}
        <Button kind="link" label={t("privacy")} onPress={() => router.push("/legal/privacy")} style={{ alignSelf: "flex-start" }} />
      </View>
      <Note text={error} />
      <Button label={t("consentAgree")} busy={busy} onPress={agree} />
      <Button kind="quiet" label={t("consentLater")} onPress={() => supabase.auth.signOut({ scope: "local" })} />
    </Screen>
  );
}
