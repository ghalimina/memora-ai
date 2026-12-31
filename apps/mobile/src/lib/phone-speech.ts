// The speech model that runs on this phone. It is downloaded once, only if the user asks for it. After that, audio becomes text here.
import { useSyncExternalStore } from "react";
import { Directory, DownloadTask, File, Paths } from "expo-file-system";
import audio, { type Heard } from "@audio";

/** Cohere Transcribe 2.0, the full model that our laptop also runs (Apache 2.0), a fixed version, so the checksum always matches. */
const MODEL = {
  url: "https://huggingface.co/cstr/cohere-transcribe-2.0-GGUF/resolve/22225efed010d41d55c7b6e188111088fab07be4/cohere-transcribe-2-q5_k.gguf",
  name: "full-q5.gguf", bytes: 1517371360, sha256: "f13ebce25f139a2cff7055b185a54238bc63f47f849ca41cedc5592a9761bb41",
};
const SPARE = 200_000_000; // room the phone needs besides the file

type State = { state: "none" | "loading" | "paused" | "checking" | "ready"; progress: number; error?: "offline" | "no_space" | "bad_download" };
const folder = () => new Directory(Paths.document, "speech"), model = () => new File(folder(), MODEL.name), part = () => new File(folder(), `${MODEL.name}.part`);
const saved = () => { const f = part(); return f.exists ? f.size ?? 0 : 0; }, percent = (bytes: number) => Math.min(100, Math.floor(bytes / MODEL.bytes * 100));
let able: boolean | undefined, task: DownloadTask | null = null;
/** Whether this phone is strong enough. Always false on iPhone for now. */
export const canListen = () => (able ??= Boolean(audio?.canListen?.()));

let now: State | undefined;
const listeners = new Set<() => void>();
// The file gets its final name only after its checksum was right, so its presence is enough. A part left by a closed app can be continued.
const current = (): State => (now ??= !canListen() ? { state: "none", progress: 0 } : model().exists ? { state: "ready", progress: 100 } : saved() ? { state: "paused", progress: percent(saved()) } : { state: "none", progress: 0 });
const set = (next: State) => { now = next; listeners.forEach((f) => f()); };
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const usePhoneSpeech = () => useSyncExternalStore(subscribe, current, current);
export const phoneReady = () => current().state === "ready";

const clear = (f: File) => { try { if (f.exists) f.delete(); } catch { /* the next download replaces it */ } };

/** Starts the download, or continues it from what is already on the phone. */
export async function download() {
  if (!canListen() || !["none", "paused"].includes(current().state)) return;
  const have = saved(), stopped = (error?: State["error"]) => set({ state: saved() ? "paused" : "none", progress: percent(saved()), error });
  if (have < MODEL.bytes) {
    if (Paths.availableDiskSpace < MODEL.bytes - have + SPARE) return stopped("no_space");
    folder().create({ intermediates: true, idempotent: true });
    const options = { onProgress: ({ bytesWritten }: { bytesWritten: number }) => {
      const progress = percent(bytesWritten);
      if (task === mine && current().state === "loading" && progress !== current().progress) set({ state: "loading", progress });
    } };
    const mine: DownloadTask = have ? DownloadTask.fromSavable({ url: MODEL.url, fileUri: part().uri, isDirectory: false, resumeData: String(have) }, options) : new DownloadTask(MODEL.url, part(), options);
    task = mine;
    set({ state: "loading", progress: percent(have) });
    try {
      const file = await (have ? mine.resumeAsync() : mine.downloadAsync());
      if (task !== mine) return; // cancelled
      task = null;
      if (!file) return stopped();
    } catch {
      if (task !== mine) return;
      task = null;
      return stopped("offline");
    }
  }
  set({ state: "checking", progress: 100 });
  const sum = await audio!.checksum!(part().uri).catch(() => "");
  if (sum !== MODEL.sha256) { clear(part()); return set({ state: "none", progress: 0, error: "bad_download" }); }
  clear(model());
  await part().move(model());
  set({ state: "ready", progress: 100 });
}
export const pause = () => { task?.pause(); };

/** Stops a download, or deletes the model. */
export async function remove() {
  const t = task;
  task = null;
  try { t?.cancel(); } catch { /* it had already ended */ }
  await audio?.stopListening?.();
  clear(part());
  clear(model());
  set({ state: "none", progress: 0 });
}

export const listen = (uri: string, language: string | null): Promise<Heard> => audio!.listen!(model().uri, uri, language);
/** Gives the memory back. */
export const stopListening = async () => { await audio?.stopListening?.().catch(() => {}); };
