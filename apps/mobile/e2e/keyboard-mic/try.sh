mkdir -p results
adb install -g apps/mobile/e2e/keyboard-mic/app/build/outputs/apk/debug/app-debug.apk
sleep 30 # the phone's own services are still starting
adb logcat -c
adb shell am start -n ai.memora.keyboardmic/ai.memora.audio.TestActivity
for i in $(seq 1 60); do adb logcat -d -s KBMIC:I MemoraAudio:W | grep -q DONE && break; sleep 5; done
adb exec-out screencap -p > results/screen.png
adb logcat -d -s KBMIC:I MemoraAudio:W | tee results/result.txt
adb logcat -d | grep -iE "recogni|speech|s3|soda" | grep -v BaseS3Header | tail -600 > results/engine.txt || true
