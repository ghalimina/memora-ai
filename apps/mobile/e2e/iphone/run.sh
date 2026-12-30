#!/bin/bash
# Tries the app on an iPhone simulator, on a Mac: bash apps/mobile/e2e/iphone/run.sh <path to the .app> <results folder>
# Needs Maestro, Node 24, `npm ci` in the project root, and POSTGREST=path to PostgREST 13. The app must be built for http://127.0.0.1:54999.
set -u
export MAESTRO_DRIVER_STARTUP_TIMEOUT=240000 # a cloud Mac can need minutes to start the test tool
APP=$1; OUT=$2; HERE=$(cd "$(dirname "$0")" && pwd); ID=ai.memora.team4
mkdir -p "$OUT"
node "$HERE/server.ts" > "$OUT/server.log" 2>&1 & SERVER=$!
trap 'kill $SERVER' EXIT
for i in $(seq 60); do grep -q ready "$OUT/server.log" && break; sleep 1; done
grep -q ready "$OUT/server.log" || { cat "$OUT/server.log"; exit 1; }

PHONE=$(xcrun simctl list devices available -j | node -e 'const d=JSON.parse(require("fs").readFileSync(0)).devices;const all=Object.entries(d).filter(([k])=>k.includes("iOS")).flatMap(([k,v])=>v.map(x=>({...x,os:k.split("iOS-")[1]}))).filter(x=>/^iPhone \d+/.test(x.name));const p=all.at(-1);console.error(p?.name,p?.os);console.log(p?.udid??"")' 2> "$OUT/phone.txt")
cat "$OUT/phone.txt"; test -n "$PHONE" || exit 1
xcrun simctl boot "$PHONE"; xcrun simctl bootstatus "$PHONE" -b | tail -1
xcrun simctl install "$PHONE" "$APP" || exit 1
xcrun simctl privacy "$PHONE" grant microphone $ID

# A spoken file in the phone's own folder, for the import test. The gap in the middle has to be cut out by the app.
say -o "$OUT/meeting.aiff" "We agreed the launch is on the tenth of January. [[slnc 9000]] Ahmed will send the price offer to the client by Thursday."
afconvert -f m4af -d aac -r 44100 "$OUT/meeting.aiff" "$OUT/meeting.m4a" 2>/dev/null || afconvert -f m4af -d aac "$OUT/meeting.aiff" "$OUT/meeting.m4a"
rm "$OUT/meeting.aiff"
xcrun simctl launch "$PHONE" com.apple.DocumentsApp; sleep 8; xcrun simctl terminate "$PHONE" com.apple.DocumentsApp
FILES=$(xcrun simctl get_app_container "$PHONE" com.apple.DocumentsApp groups | awk '/FileProvider.LocalStorage/{print $2}')
echo "phone files: $FILES"
[ -n "$FILES" ] && mkdir -p "$FILES/File Provider Storage" && cp "$OUT/meeting.m4a" "$FILES/File Provider Storage/"

# The first look does not depend on the test tool.
xcrun simctl launch "$PHONE" $ID; sleep 12; xcrun simctl io "$PHONE" screenshot "$OUT/00-first-open.png"
for i in 1 2 3; do maestro --device "$PHONE" hierarchy > /dev/null 2>&1 && break; echo "test tool not ready, try $i"; done
for FLOW in "$HERE"/*.yaml; do
  NAME=$(basename "$FLOW" .yaml)
  [ -f "$OUT/failed-1-sign-in.png" ] && echo "SKIP $NAME" && continue # nothing works without signing in
  xcrun simctl io "$PHONE" recordVideo --codec h264 --force "$OUT/$NAME.mp4" > /dev/null 2>&1 & VIDEO=$!
  (cd "$OUT" && maestro --device "$PHONE" test --debug-output "$OUT/debug-$NAME" --flatten-debug-output "$FLOW") > "$OUT/$NAME.log" 2>&1 && echo "PASS $NAME" || { echo "FAIL $NAME"; tail -25 "$OUT/$NAME.log"; xcrun simctl io "$PHONE" screenshot "$OUT/failed-$NAME.png"; maestro --device "$PHONE" hierarchy > "$OUT/failed-$NAME.json" 2>/dev/null; }
  kill -INT $VIDEO; wait $VIDEO 2>/dev/null
done | tee "$OUT/summary.txt"
sleep 11
cp ~/Library/Logs/DiagnosticReports/MEMORA* "$OUT/" 2>/dev/null && echo "CRASH REPORTS FOUND" | tee -a "$OUT/summary.txt"
tail -3 "$OUT/server.log"
! grep -q "FAIL\|CRASH" "$OUT/summary.txt"
