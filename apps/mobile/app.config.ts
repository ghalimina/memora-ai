import type { ExpoConfig } from "expo/config";

const config: ExpoConfig = {
  name: "MEMORA AI",
  slug: "alaa", // the name of the project on expo.dev. Users never see it
  scheme: "memora",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "dark",
  backgroundColor: "#0c1018",
  ios: {
    bundleIdentifier: "ai.memora.team4",
    supportsTablet: false,
    config: { usesNonExemptEncryption: false },
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyCollectedDataTypes: ["EmailAddress", "Name", "AudioData", "OtherUserContent"].map((t) => ({
        NSPrivacyCollectedDataType: `NSPrivacyCollectedDataType${t}`, NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false,
        NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"],
      })),
    },
  },
  android: {
    package: "ai.memora.team4",
    allowBackup: false, // notes must not leave through a device backup
    adaptiveIcon: { backgroundColor: "#0c1018", foregroundImage: "./assets/icon-foreground.png" },
    blockedPermissions: ["android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE", "android.permission.SYSTEM_ALERT_WINDOW"],
  },
  web: { output: "single" },
  plugins: [
    "expo-router",
    ["expo-audio", {
      microphonePermission: "MEMORA AI records the conversations you choose, so it can write your notes. تسجيل المحادثات اللي بتختارها لكتابة ملاحظاتك.",
      enableBackgroundRecording: true, enableBackgroundPlayback: false,
    }],
    ["expo-splash-screen", { backgroundColor: "#0c1018", image: "./assets/splash.png", imageWidth: 140 }],
    ["expo-localization", { supportsRTL: true, supportedLocales: ["en", "ar"] }],
    "expo-sqlite",
    "expo-web-browser",
  ],
  experiments: { typedRoutes: true },
  extra: { eas: { projectId: process.env.EAS_PROJECT_ID ?? "fd741837-4d57-4dc8-9c5c-8fa883f28380" } },
};
export default config;
