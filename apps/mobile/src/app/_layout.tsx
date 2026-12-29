import { useEffect } from "react";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { View } from "react-native";
import { AppProvider, useApp } from "@/lib/session";
import { RecorderProvider } from "@/lib/recorder";
import { matchDirection, useT } from "@/lib/i18n";
import { configured } from "@/lib/supabase";
import { Button, C, Loading, Note, Screen } from "@/lib/ui";

void SplashScreen.preventAutoHideAsync();

function Routes() {
  const app = useApp(), { t, tError } = useT();
  useEffect(() => { void matchDirection(); }, []);
  useEffect(() => { if (app.ready) void SplashScreen.hideAsync(); }, [app.ready]);
  if (!app.ready) return null;
  if (!configured) return <Screen><Note text={t("notConfigured")} /></Screen>;
  if (app.user && !app.recovering && app.consented === null) {
    return <Screen>{app.error ? <><Note text={tError(app.error)} /><Button label={t("retry")} onPress={app.reload} /></> : <Loading />}</Screen>;
  }
  const inside = Boolean(app.user) && !app.recovering;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }}>
      <Stack.Protected guard={inside && app.consented === true}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="record" options={{ presentation: "modal", gestureEnabled: false }} />
        <Stack.Screen name="session/[id]" />
        <Stack.Screen name="workspaces" />
        <Stack.Screen name="ai-access" />
      </Stack.Protected>
      <Stack.Protected guard={inside && app.consented === false}><Stack.Screen name="consent" /></Stack.Protected>
      <Stack.Protected guard={app.recovering}><Stack.Screen name="new-password" /></Stack.Protected>
      <Stack.Protected guard={!app.user}>
        <Stack.Screen name="welcome" />
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
      <Stack.Screen name="auth" />
      <Stack.Screen name="legal/[doc]" />
    </Stack>
  );
}

export default function Layout() {
  return (
    <SafeAreaProvider>
      <AppProvider><RecorderProvider><View style={{ flex: 1, backgroundColor: C.bg }}><StatusBar style="light" /><Routes /></View></RecorderProvider></AppProvider>
    </SafeAreaProvider>
  );
}
