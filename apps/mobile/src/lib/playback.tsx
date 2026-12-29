// Plays audio the user chose to keep, from the moment a sentence was said.
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { setAudioModeAsync, setIsAudioActiveAsync, useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { toChunkMs, toOriginalMs, type Range } from "../../../../supabase/functions/_shared/silence.ts";
import { clock, useT } from "./i18n";
import { supabase } from "./supabase";
import { C, IconButton, Note, S, T } from "./ui";

export type AudioPart = { chunk_index: number; path: string; ranges: Range[] };
/** `ms` is a time in the original recording. A new object plays again, even from the same place. */
export type PlayFrom = { chunk: number; ms: number };

export function Playback({ parts, from, onMove, onClose }: { parts: AudioPart[]; from: PlayFrom; onMove: (to: PlayFrom) => void; onClose: () => void }) {
  const { t } = useT();
  const [file, setFile] = useState<{ path: string; url: string } | null>(null), [failed, setFailed] = useState(false);
  const part = parts.find((p) => p.chunk_index === from.chunk), next = parts.find((p) => p.chunk_index > from.chunk);
  useEffect(() => {
    if (!part) return setFailed(true);
    let on = true;
    setFailed(false);
    void (async () => {
      const r = await supabase.storage.from("audio").createSignedUrl(part.path, 3600);
      if (!on) return;
      if (r.error) return setFailed(true);
      // Recording turns the phone's audio off when it ends, so it is turned on again here.
      await setIsAudioActiveAsync(true).catch(() => {});
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, interruptionMode: "doNotMix" }).catch(() => {});
      if (on) setFile({ path: part.path, url: r.data.signedUrl });
    })();
    return () => { on = false; };
  }, [part?.path]);

  return (
    <View style={[S.row, { paddingHorizontal: 16, paddingVertical: 8, gap: 8, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.raised }]}>
      {failed ? <View style={{ flex: 1 }}><Note text={t("cannotPlay")} /></View>
        : part && file?.path === part.path ? <Player key={file.url} url={file.url} part={part} from={from} onFail={() => setFailed(true)} onEnd={() => next?.ranges[0] ? onMove({ chunk: next.chunk_index, ms: next.ranges[0].start }) : onClose()} />
        : <T tone="soft" style={{ flex: 1 }}>{t("loading")}</T>}
      <IconButton name="close" label={t("closePlayer")} onPress={onClose} />
    </View>
  );
}

function Player({ url, part, from, onFail, onEnd }: { url: string; part: AudioPart; from: PlayFrom; onFail: () => void; onEnd: () => void }) {
  const { t } = useT();
  const player = useAudioPlayer(url, { updateInterval: 250 }), status = useAudioPlayerStatus(player), ended = useRef(false), started = useRef<PlayFrom | null>(null);
  useEffect(() => {
    if (!status.isLoaded || started.current === from) return; // it can report loading again after each jump
    started.current = from;
    ended.current = false;
    void player.seekTo(toChunkMs(part.ranges, from.ms) / 1000).then(() => player.play()).catch(() => {});
  }, [status.isLoaded, from]);
  useEffect(() => { if (status.error) onFail(); }, [status.error]);
  useEffect(() => {
    if (!status.didJustFinish || ended.current) return;
    ended.current = true;
    onEnd();
  }, [status.didJustFinish]);
  return (
    <>
      <IconButton name={status.playing ? "pause" : "play"} color={C.accent} label={status.playing ? t("pausePlayer") : t("play")} onPress={() => status.playing ? player.pause() : player.play()} />
      <T style={{ flex: 1, fontVariant: ["tabular-nums"] }}>{clock(toOriginalMs({ index: part.chunk_index, ranges: part.ranges }, status.currentTime * 1000))}</T>
    </>
  );
}
