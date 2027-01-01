# /// script
# requires-python = "==3.12.*"
# dependencies = ["kokoro==0.9.4", "torch==2.12.0", "numpy", "en-core-web-sm @ https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl"]
#
# [tool.uv.sources]
# torch = [{ index = "pytorch-cpu", marker = "sys_platform == 'linux'" }]
#
# [[tool.uv.index]]
# name = "pytorch-cpu"
# url = "https://download.pytorch.org/whl/cpu"
# explicit = true
# ///
"""Record what the elders of a city tell, in an old and croaky voice, on this machine.

    uv run recite.py <city>                       needs ffmpeg and node
    uv run recite.py --samples <folder> [text]    the same words in every voice an elder can have, to choose by ear

Everyone else in the city is recorded by speak.py with KittenTTS, which is quick. An elder's story changes once a week at most, so it can take the slower Kokoro.
Kokoro has no old voices. So a line is read slowly, made lower, and then given what age does to a throat: every second beat of the vocal cords
is weaker than the one before it, which is what a croak is, the beats are uneven, some breath escapes, and the pitch trembles.

Reads data/<city>/elders.json, which elder.py writes, and puts the recordings in data/<city>/elders, with the shape of the mouth as speak.py does.
"""
import json
import os
import re
import subprocess
import sys
import time
import warnings
from pathlib import Path

from speak import FRAME, PAUSE, RATE, alone, aloud, cut, keep, kept, packed, write

HERE = Path(__file__).parent
WAY = 1  # how recordings are made now. One made another way is made again
# The names on the left are those in looks.js. Then Kokoro's voice, how much lower it is made, how fast it is read before that, and how much it croaks, breathes and trembles.
VOICES = {
    "elder-oak": ("bm_lewis", 0.90, 0.92, 0.62, 0.030, 0.010),
    "elder-ash": ("bm_george", 0.88, 0.92, 0.70, 0.035, 0.012),
    "elder-pine": ("am_santa", 0.94, 0.90, 0.55, 0.030, 0.010),
    "elder-elm": ("am_onyx", 0.90, 0.86, 0.60, 0.030, 0.012),
    "elder-willow": ("bf_emma", 0.86, 0.90, 0.72, 0.040, 0.014),
    "elder-birch": ("bf_isabella", 0.84, 0.90, 0.75, 0.040, 0.016),
}
SAMPLE = "Sit down by me a while. I was here before the first wall went up. There was no city then, only one small house, and a question nobody had answered. I remember what we built, what we tore down, and why. Ask me, and I will tell you."


# ---- what age does to a voice ----
def pitch_of(sound, hop=120):
    """How many times a second the vocal cords beat, every two hundredth of a second, and how sure that is. Where there is no voice it carries on from the last."""
    import numpy as np
    step, rate, size = 4, RATE // 4, 240                                       # at a quarter of the detail, which is plenty for this
    low = np.convolve(sound, np.ones(step) / step, "same")[::step]
    low = np.pad(low - low.mean(), (size // 2, size))
    at = np.arange(0, len(sound) // step, hop // step)
    frames = np.stack([low[a : a + size] for a in at]) * np.hanning(size)
    power = np.abs(np.fft.rfft(frames, 2 * size)) ** 2
    same = np.fft.irfft(power)[:, :size]
    window = np.fft.irfft(np.abs(np.fft.rfft(np.hanning(size), 2 * size)) ** 2)[:size]
    near, far = rate // 300, rate // 60
    score = same[:, near:far] / np.maximum(same[:, :1], 1e-9) / (window[near:far] / window[0])
    best = score.argmax(1)
    for shorter in (3, 2):                                                     # twice the time between two beats fits just as well, so take the shortest that does
        k = np.round((best + near) / shorter).astype(int) - near
        ok = (k >= 0) & (score[np.arange(len(k)), np.maximum(k, 0)] > 0.88 * score.max(1))
        best = np.where(ok, k, best)
    sure, pitch = np.clip(score.max(1), 0, 1), rate / (best + near)
    sure[same[:, 0] < 0.002 * same[:, 0].max()] = 0
    last, out = np.median(pitch[sure > 0.6]) if (sure > 0.6).any() else 110.0, []
    for p, s in zip(pitch, sure):
        last = p if s > 0.55 and 0.6 < p / last < 1.7 else last
        out.append(last)
    k = 7
    out = np.median(np.lib.stride_tricks.sliding_window_view(np.pad(out, k // 2, "edge"), k), 1)
    return out, sure


def smooth(x, n):
    import numpy as np
    return np.convolve(np.pad(x, (n // 2, n - 1 - n // 2), "edge"), np.hanning(n + 2)[1:-1] / np.hanning(n + 2).sum(), "valid")


def aged(sound, croak, breath, tremble, seed=1):
    """An old throat. The sound keeps its length, so the mouth still fits."""
    import numpy as np
    rng, n, hop = np.random.default_rng(seed), len(sound), 120
    t = np.arange(n)
    # The pitch trembles about five times a second, never quite evenly.
    wander = smooth(rng.normal(size=n // 600 + 40), 25)[: n // 600 + 2]
    wander = np.interp(t, np.arange(len(wander)) * 600, wander / max(1e-9, np.abs(wander).max()))
    beat = np.sin(2 * np.pi * np.cumsum(5.1 + 0.9 * wander) / RATE)
    drift = np.cumsum(tremble * beat * (0.6 + 0.4 * wander))
    sound = np.interp(np.clip(t + drift - np.linspace(drift[0], drift[-1], n), 0, n - 1), t, sound)
    pitch, sure = pitch_of(sound, hop)
    at = np.arange(len(pitch)) * hop
    f, voiced = np.interp(t, at, pitch), np.clip((np.interp(t, at, smooth(sure, 9)) - 0.35) / 0.3, 0, 1)
    loud = np.sqrt(smooth(sound ** 2, 1201))
    level = loud / max(1e-9, np.percentile(loud, 90))
    # It croaks most where the breath runs out: as a phrase gets quieter, and where the pitch is low.
    tired = np.clip(1.15 - level, 0, 1) * 0.55 + np.clip(1 - f / np.median(f), 0, 0.25) * 1.6 + 0.35 + 0.18 * wander
    beats = np.cumsum(f) / RATE
    count = np.floor(beats).astype(int)
    uneven = rng.normal(size=count[-1] + 3)
    within = beats - count
    part = within * within * (3 - 2 * within)
    shake = uneven[count] * (1 - part) + uneven[count + 1] * part
    weak = 0.5 - 0.5 * np.cos(np.pi * (beats + 0.07 * shake))                     # 0 at one beat and 1 at the next
    depth = np.clip(croak * tired, 0, 0.92) * voiced
    rough = sound * (1 - depth * weak) * (1 + 0.16 * croak * voiced * shake)
    air = rng.normal(size=n)
    air = air - smooth(air, 9)
    air = smooth(air, 3)
    out = rough + air * breath * loud * 1.8 * (0.5 + 0.5 * tired)
    return out * np.sqrt((sound ** 2).mean() / max(1e-12, (out ** 2).mean()))


class Reader:
    def __init__(self):
        os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
        import torch
        from kokoro import KModel
        warnings.filterwarnings("ignore")
        self.device = "mps" if torch.backends.mps.is_available() else "cuda" if torch.cuda.is_available() else "cpu"
        self.model, self.accents = KModel(repo_id="hexgrad/Kokoro-82M").to(self.device).eval(), {}

    def read(self, text, voice, plain=False):
        """The sound of a line, at the pitch it was read, with its mouth. write() makes it lower."""
        import numpy as np
        from kokoro import KPipeline
        name, pitch, pace, croak, breath, tremble = VOICES[voice]
        if name[0] not in self.accents:
            self.accents[name[0]] = KPipeline(lang_code=name[0], repo_id="hexgrad/Kokoro-82M", model=self.model)
        parts, track = [], ""
        for r in self.accents[name[0]](text, voice=name, speed=pace):
            known = [p for p in r.phonemes if p in self.model.vocab]
            shapes, start = cut(known, r.pred_dur.tolist(), not parts)          # ends just after the last sound: Kokoro sometimes murmurs in the silence that follows
            sound = r.audio.cpu().numpy()[start * FRAME : (start + len(shapes)) * FRAME].astype("float64")
            fade = min(RATE // 40, len(sound))
            sound[len(sound) - fade :] *= np.linspace(1, 0, fade)
            if parts:
                parts.append(np.zeros(2 * PAUSE * FRAME))
                track += "-" * 2 * PAUSE
            parts.append(sound)
            track += shapes
        if not track.strip("-"):
            return None, ""
        sound = np.concatenate(parts)
        return (sound if plain else aged(sound, croak, breath, tremble)), track


def stretched(track, pitch):
    """A voice that is made lower takes longer, and so does its mouth."""
    return "".join(track[min(len(track) - 1, int(i * pitch))] for i in range(round(len(track) / pitch)))


def lines_of(city: dict) -> list[dict]:
    """Everything the elders say, with the name of its recording, as the page makes it."""
    told = [{"voice": elder["voice"], "text": text} for elder in city["elders"] for text in [elder["greeting"], *(c["text"] for c in elder["chapters"])]]
    made = subprocess.run(["node", "--input-type=module", "-e", "import { keyOf } from './voices.js'; import { readFileSync } from 'node:fs'; console.log(JSON.stringify(JSON.parse(readFileSync(0, 'utf8')).map((l) => keyOf(l.voice, l.text))));"],
                          input=json.dumps(told), capture_output=True, text=True, encoding="utf-8", check=True, cwd=HERE)
    return [{**line, "key": key} for line, key in zip(told, json.loads(made.stdout))]


def samples(folder: Path, text: str) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    reader = Reader()
    for voice in VOICES:
        began = time.time()
        sound, _ = reader.read(aloud(text), voice)
        write(sound, VOICES[voice][1], folder / f"{voice}.m4a")
        print(f"{voice}: {time.time() - began:.1f} s", flush=True)


def main():
    if len(sys.argv) >= 3 and sys.argv[1] == "--samples":
        return samples(Path(sys.argv[2]), " ".join(sys.argv[3:]) or SAMPLE)
    if len(sys.argv) != 2 or not re.fullmatch(r"\w[\w-]*", sys.argv[1]):
        sys.exit(__doc__)
    home = HERE / "data" / sys.argv[1]
    if not (home / "elders.json").exists():
        sys.exit(f"{home / 'elders.json'} is missing. Run elder.py first.")
    lines = lines_of(json.loads((home / "elders.json").read_text(encoding="utf-8")))
    sounds = json.loads((home / "world.json").read_text(encoding="utf-8")).get("sounds", {})
    said = {line["key"]: [aloud(line["text"], sounds), WAY, *VOICES[line["voice"]]] for line in lines}
    out = home / "elders"
    out.mkdir(exist_ok=True)
    with alone(out):
        index, before = kept(out)
        good = {k: index[k] for k in said if k in index and before.get(k) == said[k] and (out / f"{k}.m4a").exists()}
        todo = [line for line in lines if line["key"] not in good]
        print(f"{len(lines)} lines, {len(todo)} to record", flush=True)
        reader, began = Reader() if todo else None, time.time()
        for n, line in enumerate(todo, 1):
            sound, track = reader.read(said[line["key"]][0], line["voice"])
            if sound is None:
                continue
            pitch = VOICES[line["voice"]][1]
            write(sound, pitch, out / f"{line['key']}.m4a")
            good[line["key"]] = packed(stretched(track, pitch))
            keep(out, good, {k: said[k] for k in good})                       # what is ready can be heard at once
            print(f"{n} of {len(todo)}, {time.time() - began:.0f} s", flush=True)
        keep(out, good, {k: said[k] for k in good})
        for old in out.glob("*.m4a"):
            if old.stem not in good:
                old.unlink()


if __name__ == "__main__":
    main()
