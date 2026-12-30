import { requireOptionalNativeModule } from "expo";

export type Heard = { text: string; words: { start: number; end: number; word: string }[] };
type Native = {
  /** Loudness (dBFS) of each window of the file, and its real length. */
  measure(uri: string, windowMs: number): Promise<{ durationMs: number; levels: number[] }>;
  /** Writes one file per chunk, keeping only that chunk's [start, end, start, end, ...] times in ms. Returns the new files. */
  cut(uri: string, outputDir: string, chunks: number[][]): Promise<string[]>;
  /** Describes the voice in each [start, end] (ms) of the file as a list of numbers. Alike voices give alike numbers. */
  voices(uri: string, times: number[][]): Promise<(number[] | null)[]>;
  // Only on Android for now.
  /** Whether this phone is strong enough to turn speech into text by itself. */
  canListen?(): boolean;
  /** Turns one part (up to 35 seconds) into text with the downloaded model, which stays in memory until stopListening. */
  listen?(model: string, uri: string, language: string | null): Promise<Heard>;
  stopListening?(): Promise<void>;
  /** SHA-256 of a file. */
  checksum?(uri: string): Promise<string>;
};
// Missing in a browser, where the app is only previewed.
export default requireOptionalNativeModule<Native>("MemoraAudio");
