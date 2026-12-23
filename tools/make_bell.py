"""Tworzy dzwonek na koniec przerwy: trzy uderzenia, ok. 2,6 s."""
import math, struct, wave
from pathlib import Path

RATE = 44100
notes = [(0.0, 880.0), (0.28, 1108.7), (0.56, 1318.5)]
n = int(RATE * 2.6)
samples = []
for i in range(n):
    t = i / RATE
    v = 0.0
    for start, f in notes:
        d = t - start
        if d < 0:
            continue
        env = min(1, d / 0.004) * math.exp(-d * 2.6)
        v += env * (math.sin(2 * math.pi * f * d) + 0.45 * math.sin(2 * math.pi * 2.76 * f * d) * math.exp(-d * 5))
    samples.append(v * min(1, (n - i) / (RATE * 0.2)))
peak = max(abs(s) for s in samples)
out = Path(__file__).resolve().parent.parent / "ios" / "App" / "dzwonek.wav"
with wave.open(str(out), "wb") as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(RATE)
    w.writeframes(b"".join(struct.pack("<h", int(s / peak * 31000)) for s in samples))
