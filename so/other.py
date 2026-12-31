# other.py <out>: silence, noise, a very short word, and English
import sys, json, wave, subprocess, urllib.request, numpy as np
def save(n, x):
    w = wave.open(f"{sys.argv[1]}/part-other-{n}.wav", "wb"); w.setparams((1, 2, 16000, 0, "NONE", "")); w.writeframes(np.clip(x, -32768, 32767).astype(np.int16).tobytes()); w.close()
def rd(n):
    w = wave.open(f"{sys.argv[1]}/{n}.wav"); return np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32)
r = np.random.default_rng(1); talk = rd("talk")
save("1silence", np.zeros(160000)); save("2noise", r.standard_normal(320000) * 900); save("3second", talk[8000:24000]); save("4tiny", talk[8000:11200])
seg = talk[: 16000 * 27]; save("5noisy", seg + r.standard_normal(len(seg)) * np.sqrt((seg ** 2).mean()) / 3); save("6quiet", seg / 20)
try:
    rows = json.loads(urllib.request.urlopen("https://datasets-server.huggingface.co/rows?dataset=hf-internal-testing/librispeech_asr_dummy&config=clean&split=validation&offset=0&length=3", timeout=60).read())["rows"]
    out = []
    for k in rows:
        a = urllib.request.urlopen(k["row"]["audio"][0]["src"], timeout=60).read()
        out.append(np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", "-", "-ar", "16000", "-ac", "1", "-f", "s16le", "-"], input=a, capture_output=True, check=True).stdout, np.int16).astype(np.float32))
    save("7english", np.concatenate(out)); save("8mixed", np.concatenate([talk[: 16000 * 8], out[0], talk[16000 * 8: 16000 * 14]])); print("ENGLISH", " ".join(k["row"]["text"] for k in rows))
except Exception as e: print("no English:", type(e).__name__)
