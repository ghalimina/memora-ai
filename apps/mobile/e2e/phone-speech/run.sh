#!/bin/bash
# The app downloads the real model on a virtual phone, records, and writes the text without internet.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); OUT=$PWD/results; mkdir -p "$OUT"
flow() { echo "== $1 $(date +%T)"; (cd "$OUT" && timeout 900 maestro test --debug-output "$OUT/debug-$1" --flatten-debug-output "$HERE/$1.yaml") > "$OUT/$1.log" 2>&1 || { echo "FAIL $1"; tail -30 "$OUT/$1.log"; adb exec-out screencap -p > "$OUT/failed-$1.png"; exit 1; }; echo "PASS $1 $(date +%T)"; }
flow 1-model
flow 2-record
node /tmp/grpc/inject.mjs /tmp/talk.pcm "$ANDROID_HOME/emulator/lib"; sleep 1
adb shell cmd connectivity airplane-mode enable; sleep 2
(for i in $(seq 40); do adb shell dumpsys meminfo ai.memora.team4 | grep -E "TOTAL PSS" ; sleep 5; done > "$OUT/memory.txt") &
T=$(date +%s); flow 3-offline; echo "written $(($(date +%s) - T)) seconds after Finish, with no internet"
adb shell cmd connectivity airplane-mode disable; sleep 5
flow 4-notes
sleep 4
node "$HERE/heard.mjs" "$OUT/server.log" > "$OUT/heard.txt" || exit 1
cat "$OUT/heard.txt"; node evals/score.mjs "$HERE/talk.txt" "$OUT/heard.txt" 30 || exit 1
sort -k3 -n "$OUT/memory.txt" | tail -1
grep "audio/transcriptions" "$OUT/server.log" && { echo "FAIL: audio was sent to a speech service"; exit 1; }
grep UPLOADED "$OUT/server.log" && { echo "FAIL: audio was uploaded"; exit 1; }
echo "no audio left the phone"
