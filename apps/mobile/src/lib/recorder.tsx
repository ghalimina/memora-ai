// One recorder for the whole app, so recording goes on while the user moves between screens or locks the phone.
import { createContext, use, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState, Platform } from "react-native";
import { AudioQuality, IOSOutputFormat, requestNotificationPermissionsAsync, requestRecordingPermissionsAsync, setAudioModeAsync,
  setIsAudioActiveAsync, useAudioRecorder, useAudioRecorderState, type RecordingOptions } from "expo-audio";
import { randomUUID } from "expo-crypto";
import { addJob, forget, recordingStopped, resume } from "./jobs";

// Formats that stay readable if the app is killed in the middle: AAC frames on Android, uncompressed CAF on iPhone.
const OPTIONS: RecordingOptions = {
  extension: Platform.OS === "ios" ? ".caf" : ".aac", sampleRate: 16000, numberOfChannels: 1, bitRate: 48000, directory: "document", isMeteringEnabled: true,
  android: { outputFormat: "aac_adts", audioEncoder: "aac", audioSource: "mic" },
  ios: { outputFormat: IOSOutputFormat.LINEARPCM, audioQuality: AudioQuality.HIGH, linearPCMBitDepth: 16, linearPCMIsBigEndian: false, linearPCMIsFloat: false },
  web: {},
};

type Start = { userId: string; workspaceId: string; keepAudio: boolean; language: "ar" | "en" | null; people: number | null; phoneWords: boolean };
type Recorder = {
  id: string | null; seconds: number; level: number; paused: boolean;
  /** The system took the microphone, for example for a phone call. */
  interrupted: boolean;
  start(s: Start): Promise<"started" | "no_permission">;
  pause(): void; resume(): void; stop(): Promise<void>; discard(): Promise<void>;
};
const Context = createContext<Recorder | null>(null);
export const useRecorder = () => use(Context)!;

export function RecorderProvider({ children }: { children: ReactNode }) {
  const [id, setId] = useState<string | null>(null), [paused, setPaused] = useState(false);
  const current = useRef<string | null>(null);

  async function finish() {
    const done = current.current;
    if (!done) return;
    current.current = null;
    setId(null); setPaused(false);
    await setAudioModeAsync({ allowsRecording: false, allowsBackgroundRecording: false }).catch(() => {});
    await setIsAudioActiveAsync(false).catch(() => {}); // lets other apps' music continue
    await recordingStopped(done, recorder.uri);
  }
  // Also runs when the user presses Stop in the Android notification.
  const recorder = useAudioRecorder(OPTIONS, (s) => { if (s.isFinished || s.mediaServicesDidReset) void finish(); });
  const state = useAudioRecorderState(recorder, 250);

  useEffect(() => {
    void resume(current.current);
    const app = AppState.addEventListener("change", (s) => { if (s === "active") void resume(current.current); });
    const timer = setInterval(() => { if (AppState.currentState === "active") void resume(current.current); }, 60_000);
    return () => { app.remove(); clearInterval(timer); };
  }, []);

  const value = useMemo<Recorder>(() => ({
    id, paused, seconds: Math.floor((state.durationMillis ?? 0) / 1000), level: state.isRecording ? Math.max(0, Math.min(1, ((state.metering ?? -60) + 60) / 60)) : 0,
    interrupted: Boolean(id) && !paused && !state.isRecording && (state.durationMillis ?? 0) > 1000,
    async start(s) {
      if (current.current) return "started";
      if (!(await requestRecordingPermissionsAsync()).granted) return "no_permission";
      if (Platform.OS === "android") await requestNotificationPermissionsAsync().catch(() => {}); // recording works without it
      await setIsAudioActiveAsync(true).catch(() => {});
      await setAudioModeAsync({ allowsRecording: true, allowsBackgroundRecording: true, playsInSilentMode: true, interruptionMode: "doNotMix" });
      const next = randomUUID();
      await recorder.prepareToRecordAsync({ ...OPTIONS, fileName: next });
      recorder.record();
      current.current = next;
      addJob({ ...s, id: next, file: recorder.uri ?? "", source: "recording", title: "", state: "recording" });
      setPaused(false); setId(next);
      return "started";
    },
    pause() { recorder.pause(); setPaused(true); },
    resume() { recorder.record(); setPaused(false); },
    async stop() { await recorder.stop().catch(() => {}); await finish(); },
    async discard() {
      const gone = current.current;
      current.current = null;
      setId(null); setPaused(false);
      await recorder.stop().catch(() => {});
      if (gone) { await recordingStopped(gone, recorder.uri); forget(gone); }
      await setAudioModeAsync({ allowsRecording: false, allowsBackgroundRecording: false }).catch(() => {});
    },
  }), [id, paused, state]);
  return <Context value={value}>{children}</Context>;
}
