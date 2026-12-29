import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { legal, POLICY_VERSION } from "../../../../../content/legal.mjs";
import { useT } from "@/lib/i18n";
import { SUPPORT_EMAIL } from "@/lib/supabase";
import { Header, Screen, T } from "@/lib/ui";

export default function Legal() {
  const { lang } = useT();
  const doc = legal[lang][useLocalSearchParams<{ doc: string }>().doc === "terms" ? "terms" : "privacy"];
  return (
    <Screen edges={["top", "bottom"]}>
      <Header title={doc.title} onBack={() => router.canGoBack() ? router.back() : router.replace("/")} />
      <T size="small" tone="soft">{POLICY_VERSION}</T>
      <T>{doc.intro}</T>
      {(doc.sections as [string, string[]][]).map(([title, items]) => (
        <View key={title} style={{ gap: 6 }}><T size="heading" accessibilityRole="header">{title}</T>{items.map((i) => <T key={i} tone="soft">{i.replace("{email}", SUPPORT_EMAIL)}</T>)}</View>
      ))}
    </Screen>
  );
}
