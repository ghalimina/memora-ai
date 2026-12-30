import { requireOptionalNativeModule } from "expo";

type Native = {
  /** Loudness (dBFS) of each window of the file, and its real length. */
  measure(uri: string, windowMs: number): Promise<{ durationMs: number; levels: number[] }>;
  /** Writes one file per chunk, keeping only that chunk's [start, end, start, end, ...] times in ms. Returns the new files. */
  cut(uri: string, outputDir: string, chunks: number[][]): Promise<string[]>;
  /** Describes the voice in each [start, end] (ms) of the file as a list of numbers. Alike voices give alike numbers. */
  voices(uri: string, times: number[][]): Promise<(number[] | null)[]>;
  /** Android only. Whether the phone's own speech engine, the one behind the keyboard's microphone, can read a file. */
  canDictate?(): boolean;
  /** Android 13 and later. What that engine hears in each [start, end] (ms) of the file. Null where it heard nothing or refused. */
  dictate?(uri: string, times: number[][], language: string): Promise<(string | null)[]>;
};
// Missing in a browser, where the app is only previewed.
export default requireOptionalNativeModule<Native>("MemoraAudio");
