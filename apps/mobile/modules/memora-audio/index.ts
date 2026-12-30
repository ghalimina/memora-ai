import { requireOptionalNativeModule } from "expo";

type Native = {
  /** Loudness (dBFS) of each window of the file, and its real length. */
  measure(uri: string, windowMs: number): Promise<{ durationMs: number; levels: number[] }>;
  /** Writes one file per chunk, keeping only that chunk's [start, end, start, end, ...] times in ms. Returns the new files. */
  cut(uri: string, outputDir: string, chunks: number[][]): Promise<string[]>;
  /** Describes the voice in each [start, end] (ms) of the file as a list of numbers. Alike voices give alike numbers. */
  voices(uri: string, times: number[][]): Promise<(number[] | null)[]>;
  /** Whether this phone is new enough to turn speech into text itself. Missing where the app cannot do it at all. */
  canHear?(): boolean;
  /** Turns one file from `cut` into text on this phone: the text, then a line "start<TAB>end<TAB>word" (seconds) for each word. */
  hear?(model: string, wav: string, language: string): Promise<string>;
  /** Gives the model's memory back. */
  stopHearing?(): Promise<void>;
};
// Missing in a browser, where the app is only previewed.
export default requireOptionalNativeModule<Native>("MemoraAudio");
