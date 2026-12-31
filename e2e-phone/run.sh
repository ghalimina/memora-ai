#!/bin/bash
# The full model on a virtual phone: download, record, dark screen, closed app, server that refuses.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); OUT=$PWD/results; mkdir -p "$OUT"; A=ai.memora.team4
flow() { echo "== $1 $(date +%T)"; (cd "$OUT" && timeout 900 maestro test --debug-output "$OUT/debug-$2" --flatten-debug-output "$HERE/$1.yaml") > "$OUT/$2.log" 2>&1 || { echo "FAIL $2"; tail -30 "$OUT/$2.log"; adb exec-out screencap -p > "$OUT/failed-$2.png"; [ "${3:-}" = go-on ] || exit 1; return 1; }; echo "PASS $2 $(date +%T)"; }
ready() { for i in $(seq 200); do set -- $1 $2 $(node "$HERE/count.mjs" "$OUT/server.log"); [ "$3" -ge "$1" ] && return 0; [ $((i % 10)) = 0 ] && echo "  $((i * 4))s: ready $3, lines $4, screen $(adb shell dumpsys power | grep -o 'mWakefulness=[A-Za-z]*')"; sleep 4; done; return 1; }
shot() { adb exec-out screencap -p > "$OUT/$1.png"; }
flow 1-model model
echo "### 1. Record 59 seconds. The screen is set to go dark after 15 seconds and the phone is not charging"
flow 2-record record
node /tmp/grpc/inject.mjs /tmp/talk.pcm "$ANDROID_HOME/emulator/lib"; sleep 1
(for i in $(seq 90); do adb shell dumpsys meminfo $A | grep -E "TOTAL PSS"; sleep 6; done > "$OUT/memory.txt") &
T=$(date +%s); flow 3-finish finish
adb shell dumpsys battery unplug; adb shell settings put system screen_off_timeout 15000
ready 1 x && echo "PASS text and notes $(($(date +%s) - T)) seconds after Finish" || { echo "FAIL not ready after 800 s"; shot stuck-1; }
node "$HERE/heard.mjs" "$OUT/server.log" > "$OUT/heard.txt" && { cat "$OUT/heard.txt"; node "$HERE/score.mjs" "$HERE/talk.txt" "$OUT/heard.txt" 30 && echo "PASS right text" || echo "FAIL wrong text"; }
grep -q UPLOADED "$OUT/server.log" && echo "FAIL audio was uploaded" || echo "PASS no audio left the phone"
echo "most memory: $(sort -t: -k2 -n "$OUT/memory.txt" | tail -1)"
adb shell settings put system screen_off_timeout 1800000; adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard; sleep 2
flow 4-notes notes go-on
echo "### 2. The app is closed in the middle of the text, then opened again"
flow 2-record record-2 go-on && {
node /tmp/grpc/inject.mjs /tmp/talk.pcm "$ANDROID_HOME/emulator/lib"; sleep 1; flow 3-finish finish-2 go-on; sleep 25; adb shell am force-stop $A; echo "closed"; sleep 3; adb shell monkey -p $A -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
node "$HERE/count.mjs" "$OUT/server.log"; T=$(date +%s); ready 2 x && echo "PASS finished $(($(date +%s) - T)) seconds after opening again" || { echo "FAIL"; shot stuck-2; }
grep -c UPLOADED "$OUT/server.log" | sed 's/^/uploads so far: /'; node "$HERE/count.mjs" "$OUT/server.log"; }
echo "### 3. Another app is opened in the middle of the text"
flow 2-record record-3 go-on && {
node /tmp/grpc/inject.mjs /tmp/talk.pcm "$ANDROID_HOME/emulator/lib"; sleep 1; flow 3-finish finish-3 go-on; sleep 10; adb shell am start -a android.settings.SETTINGS >/dev/null; T=$(date +%s)
for i in $(seq 45); do set -- $(node "$HERE/count.mjs" "$OUT/server.log"); [ "$1" -ge 3 ] && break; sleep 4; done; [ "$1" -ge 3 ] && echo "PASS finished in the background after $(($(date +%s) - T)) s" || { echo "not finished after 180 s in the background, so back to the app"; adb shell monkey -p $A -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; ready 3 x && echo "PASS finished after going back" || { echo "FAIL"; shot stuck-3; }; }; }
echo "### 4. The power button turns the screen off in the middle of the text"
flow 2-record record-4 go-on && {
node /tmp/grpc/inject.mjs /tmp/talk.pcm "$ANDROID_HOME/emulator/lib"; sleep 1; flow 3-finish finish-4 go-on; sleep 10; adb shell input keyevent KEYCODE_SLEEP; T=$(date +%s)
N=$(node "$HERE/count.mjs" "$OUT/server.log" | cut -d' ' -f1); for i in $(seq 60); do set -- $(node "$HERE/count.mjs" "$OUT/server.log"); [ "$1" -gt "$N" ] && break; sleep 4; done
[ "$1" -gt "$N" ] && echo "PASS finished with the screen off after $(($(date +%s) - T)) s" || { echo "not finished after 240 s with the screen off, so on again"; adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard; ready $((N + 1)) x && echo "PASS finished after the screen was on" || { echo "FAIL"; shot stuck-4; }; }; }
echo DONE
