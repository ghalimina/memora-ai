import { Platform } from "react-native";
import { Tabs } from "expo-router";
import { useT, type Key } from "@/lib/i18n";
import { C, Icon, type IconName } from "@/lib/ui";

const TABS: [string, Key, IconName][] = [["index", "memories", "albums-outline"], ["ask", "ask", "chatbubble-ellipses-outline"], ["tasks", "tasks", "checkmark-circle-outline"], ["settings", "settings", "settings-outline"]];

export default function Layout() {
  const { t } = useT();
  return (
    <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: C.bg }, tabBarActiveTintColor: C.accent, tabBarInactiveTintColor: C.soft, tabBarStyle: { backgroundColor: C.card, borderTopColor: C.line, ...(Platform.OS === "web" && { height: 64 }) }, tabBarLabelStyle: { fontSize: 12, lineHeight: 18 }, tabBarHideOnKeyboard: true }}>
      {TABS.map(([name, title, icon]) => <Tabs.Screen key={name} name={name} options={{ title: t(title), tabBarAccessibilityLabel: t(title), tabBarIcon: ({ color }) => <Icon name={icon} color={color as string} size={24} /> }} />)}
    </Tabs>
  );
}
