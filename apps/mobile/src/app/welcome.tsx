import { View } from "react-native";
import { router } from "expo-router";
import { setLang, useT, type Key } from "@/lib/i18n";
import { Button, C, Icon, S, Screen, T, type IconName } from "@/lib/ui";

const POINTS: [IconName, Key, Key][] = [["mic-outline", "welcome1", "welcome1b"], ["checkmark-done-outline", "welcome2", "welcome2b"], ["chatbubble-ellipses-outline", "welcome3", "welcome3b"]];

export default function Welcome() {
  const { t, lang } = useT();
  return (
    <Screen edges={["top", "bottom"]} style={{ flexGrow: 1, justifyContent: "space-between" }}>
      <View style={[S.row, { justifyContent: "space-between" }]}><T bold>MEMORA AI</T><Button kind="link" label={lang === "ar" ? "English" : "العربية"} onPress={() => setLang(lang === "ar" ? "en" : "ar")} /></View>
      <View style={{ gap: 28 }}>
        <T size="title" accessibilityRole="header">{t("tagline")}</T>
        {POINTS.map(([icon, title, info]) => (
          <View key={title} style={[S.row, { alignItems: "flex-start", gap: 16 }]}><Icon name={icon} size={26} color={C.accent} /><View style={{ flex: 1 }}><T bold>{t(title)}</T><T tone="soft">{t(info)}</T></View></View>
        ))}
      </View>
      <View style={{ gap: 10 }}>
        <Button label={t("getStarted")} onPress={() => router.push("/sign-in?mode=new")} />
        <Button kind="quiet" label={t("haveAccount")} onPress={() => router.push("/sign-in")} />
      </View>
    </Screen>
  );
}
