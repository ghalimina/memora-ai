# talks.py <out>: real Egyptian speech from videos (public set, with text), several speakers one after the other
import sys, json, urllib.request, random, subprocess, wave, time, numpy as np
def get(u):
    for k in range(5):
        try: return urllib.request.urlopen(u, timeout=60).read()
        except Exception as e: print("again", type(e).__name__); time.sleep(3 * k + 2)
    raise SystemExit("no data")
for seed, off in ((1, 0), (2, 300), (3, 700)):
    rows = [r["row"] for r in json.loads(get(f"https://datasets-server.huggingface.co/rows?dataset=MAdel121/arabic-egy-cleaned&config=default&split=test&offset={off}&length=60"))["rows"]]
    random.seed(seed); out, info, at = [], [], 0
    for r in rows:
        if at > 140 * 16000: break
        if r["duration"] < 2: continue
        a = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", "-", "-ar", "16000", "-ac", "1", "-f", "s16le", "-"], input=get(r["audio"][0]["src"]), capture_output=True, check=True).stdout, np.int16).astype(np.float32)
        g = np.zeros(int(16000 * random.choice([.1, .4, 1])), np.float32)
        info.append([at / 16000, (at + len(a)) / 16000, r["text"]]); out += [a, g]; at += len(a) + len(g)
    x = np.concatenate(out); f = f"{sys.argv[1]}/egy{seed}.wav"
    w = wave.open(f, "wb"); w.setparams((1, 2, 16000, 0, "NONE", "")); w.writeframes(np.clip(x, -32768, 32767).astype(np.int16).tobytes()); w.close()
    json.dump(info, open(f + ".json", "w"), ensure_ascii=False); print(f, len(info), "clips", len(x) / 16000, "s")
