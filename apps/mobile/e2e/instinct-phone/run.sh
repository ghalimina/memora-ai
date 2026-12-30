#!/bin/bash
# bash run.sh <grpc|pulse>: a new recording on the virtual phone, up to the mail that leaves for the assistant
set -u
HERE=$(cd "$(dirname "$0")" && pwd); OUT=$PWD/results; mkdir -p "$OUT/mail"
flow() { echo "== $1 $(date +%T)"; (cd "$OUT" && timeout 600 maestro test --debug-output "$OUT/debug-$1" --flatten-debug-output "$HERE/$1.yaml") > "$OUT/$1.log" 2>&1 || { echo "FAIL $1"; tail -30 "$OUT/$1.log"; adb exec-out screencap -p > "$OUT/failed-$1.png"; maestro hierarchy > "$OUT/failed-$1.json" 2>/dev/null; exit 1; }; echo "PASS $1"; }
gmail() { node "$HERE/gmail.ts" "$(cat "$OUT/../key.txt")" "$OUT/mail" 2>&1 | tee -a "$OUT/gmail.log"; }
if [ "$1" = reply ]; then
  gmail; flow 4-better; exit
fi
flow 1-connect
maestro hierarchy 2>/dev/null | grep -oE '\b[0-9a-f]{64}\b' | head -1 > key.txt # like the user, who copies the key from the screen
[ -s key.txt ] || { echo "no key on the screen"; exit 1; }
gmail
flow 2-record
echo "talking $(date +%T)"
(sleep 25; adb exec-out screencap -p > "$OUT/05-recording.png") &
if [ "$1" = grpc ]; then node /tmp/grpc/inject.mjs /tmp/talk.pcm "$ANDROID_HOME/emulator/lib"; else paplay --device=talk /tmp/talk.wav; fi
sleep 1
flow 3-finish
gmail
cat "$OUT/mail/mail.txt"; ls -l "$OUT/mail"
ffmpeg -hide_banner -i "$OUT"/mail/memora-1.* -af volumedetect -f null - 2>&1 | grep -E "Duration|_volume"
