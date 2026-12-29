import { requireOptionalNativeModule } from "expo";

type Native = {
  /** Loudness (dBFS) of each window of the file, and its real length. */
  measure(uri: string, windowMs: number): Promise<{ durationMs: number; levels: number[] }>;
  /** Writes one file per chunk, keeping only that chunk's [start, end, start, end, ...] times in ms. Returns the new files. */
  cut(uri: string, outputDir: string, chunks: number[][]): Promise<string[]>;
  /** Describes the voice in each [start, end] (ms) of the file as a list of numbers. Alike voices give alike numbers. */
  voices(uri: string, times: number[][]): Promise<(number[] | null)[]>;
};
// Missing in a browser, where the app is only previewed.
export default requireOptionalNativeModule<Native>("MemoraAudio");
