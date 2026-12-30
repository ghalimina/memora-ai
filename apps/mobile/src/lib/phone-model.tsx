// The open speech model on this phone. With it, audio becomes text here, also without internet, and is not sent anywhere for that.
import { useSyncExternalStore } from "react";
import { View } from "react-native";
import { Directory, File, Paths } from "expo-file-system";
import audio from "@audio";
import { wordsToSegments, type Segment } from "../../../../supabase/functions/_shared/words.ts";
import { useT, type Key } from "./i18n";
import { Button, C, Card, Icon, Note, S, T } from "./ui";

// Cohere Transcribe 2 Nano (Apache 2.0), made smaller by CrispASR. The address names one exact version, and the file is checked.
const NAME = "cohere-transcribe-2-nano-q5_k.gguf", BYTES = 338_856_000, SHA256 = "3382370e11f8bc6bf69e98873af20fc8fdb04f30bdc57521640f740405f5acbe";
const ADDRESS = `https://huggingface.co/cstr/cohere-transcribe-2.0-nano-GGUF/resolve/e6ea048e799a67d0d41085ccb48d72f34a6aaecb/${NAME}`;

type State = { is: "unsupported" | "none" | "loading" | "checking" | "ready"; part: number; error?: Key };
const folder = () => new Directory(Paths.document, "speech"), model = () => new File(folder(), NAME), unfinished = () => new File(folder(), `${NAME}.part`);
let state: State = { is: "none", part: 0 }, known = false, stop: AbortController | null = null, hidden = localStorage.getItem("phone-model-hidden") === "1";
const listeners = new Set<() => void>();
function set(next: State) { state = next; known = true; listeners.forEach((f) => f()); }
/** Looked up on first use. A file under its final name was already checked. */
function current(): State {
  if (!known) {
    let is: State["is"] = "unsupported";
    try { if (audio?.hear && audio.canHear?.()) is = model().exists ? "ready" : "none"; } catch { /* then the server does it */ }
    state = { is, part: 0 }; known = true;
  }
  return state;
}
export const phoneCanHear = () => current().is === "ready";

export async function downloadModel() {
  if (current().is !== "none") return;
  set({ is: "loading", part: 0 });
  const mine = stop = new AbortController();
  try {
    folder().create({ intermediates: true, idempotent: true });
    if (Paths.availableDiskSpace < BYTES * 1.5) return set({ is: "none", part: 0, error: "modelSpace" });
    if (unfinished().exists) unfinished().delete();
    let shown = 0;
    await File.createDownloadTask(ADDRESS, unfinished(), { signal: mine.signal, onProgress: ({ bytesWritten }) => {
      const part = Math.min(1, bytesWritten / BYTES);
      if (part - shown >= 0.01) set({ is: "loading", part: shown = part });
    } }).downloadAsync();
    set({ is: "checking", part: 1 });
    const file = unfinished();
    if (!file.exists || file.size !== BYTES || (await file.digest("SHA-256")).toLowerCase() !== SHA256) throw new Error("not the expected file");
    await file.move(model());
    set({ is: "ready", part: 1 });
  } catch {
    try { if (unfinished().exists) unfinished().delete(); } catch { /* the next try starts by deleting it */ }
    set({ is: "none", part: 0, error: mine.signal.aborted ? undefined : "modelFailed" });
  }
}
export function deleteModel() {
  stop?.abort();
  if (current().is !== "ready") return;
  void audio?.stopHearing?.().catch(() => {});
  if (model().exists) model().delete();
  set({ is: "none", part: 0 });
}

/** One file from `cut` to sentences, on this phone. */
export async function hearOnPhone(wav: string, language: string | null): Promise<Segment[]> {
  const [text, ...lines] = (await audio!.hear!(model().uri, wav, language ?? "auto")).split("\n");
  const words = lines.map((l) => l.split("\t")).map(([start, end, word]) => ({ start: Math.max(0, Number(start)), end: Math.max(Number(start), Number(end)), word }));
  if (text.trim() && !words.length) throw new Error("no times"); // the server's models give times, and every sentence needs one
  // Nobody says seven words a second. A model that repeats itself does, and then the server does it.
  if (words.length > 20 && words.length > 7 * Math.max(...words.map((w) => w.end))) throw new Error("not speech");
  return wordsToSegments(words);
}
export const restPhone = () => audio?.stopHearing?.().catch(() => {});

/** On the first screen until the user chooses, and always in the settings. */
export function PhoneModel({ always }: { always?: boolean }) {
  const { t } = useT(), s = useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, current, current);
  if (s.is === "unsupported" || (!always && (hidden || s.is === "ready"))) return null;
  return (
    <Card>
      <View style={S.row}><Icon name="phone-portrait-outline" color={C.accent} /><T bold style={{ flex: 1 }}>{t("modelTitle")}</T></View>
      <T size="small" tone={s.is === "ready" ? "good" : "soft"} accessibilityLiveRegion="polite">{s.is === "loading" ? `${t("modelLoading")} ${Math.round(s.part * 100)}%` : t(s.is === "checking" ? "modelChecking" : s.is === "ready" ? "modelReady" : "modelInfo")}</T>
      <Note text={s.error ? t(s.error) : null} />
      {s.is === "none" ? <Button kind="quiet" icon="download-outline" label={t("modelGet")} onPress={downloadModel} /> : null}
      {s.is === "none" && !always ? <Button kind="link" label={t("modelLater")} onPress={() => { hidden = true; localStorage.setItem("phone-model-hidden", "1"); set({ ...s }); }} /> : null}
      {s.is === "loading" ? <Button kind="link" label={t("cancel")} onPress={() => stop?.abort()} /> : null}
      {s.is === "ready" ? <Button kind="link" label={t("modelDelete")} onPress={deleteModel} /> : null}
    </Card>
  );
}
