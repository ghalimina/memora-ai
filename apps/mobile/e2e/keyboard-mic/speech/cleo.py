import json, subprocess, sys, time
import torch
from qwen_asr import Qwen3ASRModel
torch.set_num_threads(4)
D = sys.argv[1]
m = Qwen3ASRModel.from_pretrained("mohammedaly22/QwenCleo-ASR", dtype=torch.float32, device_map="cpu", max_new_tokens=512)
def hear(f): return m.transcribe(audio=f, language="Arabic")[0].text.strip()
out = {}
for n in "abcd":
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f"{D}/{n}.m4a", "-ar", "16000", "-ac", "1", f"{n}.wav"], check=True)
    t = time.time(); out[n] = [hear(f"{n}.wav")]; print(n, round(time.time() - t), "s", out[n][0], flush=True)
    json.dump(out, open("out.json", "w", encoding="utf8"), ensure_ascii=False)
# Sentence by sentence, with Whisper's times, as the app would need it.
for n in "ab":
    t = time.time(); r = []
    for x in json.load(open(f"{D}/w-{n}.json", encoding="utf8")):
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f"{n}.wav", "-ss", str(max(0, x["start"] - .12)), "-to", str(x["end"] + .12), "s.wav"], check=True)
        r.append(hear("s.wav"))
    out[n + "-parts"] = r; print(n, "parts", round(time.time() - t), "s", " / ".join(r), flush=True)
    json.dump(out, open("out.json", "w", encoding="utf8"), ensure_ascii=False)
