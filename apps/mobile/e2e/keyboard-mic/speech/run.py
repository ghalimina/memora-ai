import json, sys
from faster_whisper import WhisperModel
m = WhisperModel(sys.argv[1], device="cpu", compute_type="int8", cpu_threads=4)
out = {}
for n in "abcd":
    s, i = m.transcribe(f"{sys.argv[2]}/{n}.m4a", language="ar", vad_filter=True, condition_on_previous_text=False)
    out[n] = [x.text.strip() for x in s]; print(n, " ".join(out[n]), flush=True)
json.dump(out, open("out.json", "w", encoding="utf8"), ensure_ascii=False)
