"""Time one engine on a pull request's lines, from text to .m4a. Temporary: python bench.py <kitten|piper|linnet> <models folder> <processes> <threads>"""
import json, multiprocessing, os, resource, subprocess, sys, time
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))
ENGINE, MODELS, PROCESSES, THREADS = sys.argv[1], Path(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
LINES, OUT = json.loads((HERE / "lines.json").read_text()), Path("/tmp/out")
PIPER = {"bf": ["en_GB-cori-medium", "en_GB-alba-medium"], "bm": ["en_GB-northern_english_male-medium", "en_GB-vctk-medium"]}
LOW = {"bf": ["en_US-amy-low"], "bm": ["en_US-danny-low"]}


def encode(sound, rate, file):
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", "-", "-ar", "24000", "-c:a", "aac", "-b:a", "36k", "-f", "ipod", file], input=sound.astype("<f4").tobytes(), check=True)


def ready():
    global one
    import numpy as np
    began = time.time()
    if ENGINE == "kitten":
        import threading, torch
        torch.set_num_threads(THREADS)
        import speak
        from kittenml.kittentts2_tiny.model import KittenTTS2Tiny
        reader = speak.Reader.__new__(speak.Reader)
        reader.model, reader.turn = KittenTTS2Tiny("KittenML/kitten-tts-2-pico", threads=THREADS), threading.Lock()
        reader.read("Ready.", "bf_emma")
        def one(n, voice, text):
            sound, track = reader.read(text, voice)
            speak.write(sound, speak.VOICES[voice][1], OUT / f"{n}.m4a")
            return len(track) / 40
    elif ENGINE.startswith("piper"):
        import onnxruntime
        real = onnxruntime.SessionOptions
        def options():
            made = real()
            made.intra_op_num_threads = THREADS
            return made
        onnxruntime.SessionOptions = options
        from piper_tts import PiperVoice, SynthesisConfig
        names = LOW if ENGINE == "piper-low" else PIPER
        voices = {name: PiperVoice.load(MODELS / f"{name}.onnx", include_alignments=True) for group in names.values() for name in group}
        def one(n, voice, text):
            group = names["b" + voice[1]]
            name = group[sorted({v for v, _ in LINES}).index(voice) % len(group)]
            parts = list(voices[name].synthesize(text, SynthesisConfig(speaker_id=0 if "vctk" in name else None), include_alignments=True))
            assert all(p.phoneme_alignments for p in parts), "no sound lengths"
            sound = np.concatenate([p.audio_float_array for p in parts])
            encode(sound, parts[0].sample_rate, OUT / f"{n}.m4a")
            return len(sound) / parts[0].sample_rate
    else:
        import linnet_tts
        model = linnet_tts.Model(next(MODELS.rglob("*fp16.safetensors")), next(MODELS.rglob("tokenizer.model")))
        model.set_threads(THREADS)
        voices = {p.stem[-2]: model.load_voice(p) for p in MODELS.rglob("*.npy")}
        def one(n, voice, text):
            sound = model.synthesize(text, voices[voice[1]], threads=THREADS)
            encode(sound, model.sample_rate, OUT / f"{n}.m4a")
            return len(sound) / model.sample_rate
    globals()["loaded"] = time.time() - began


def job(item):
    return one(*item), loaded, resource.getrusage(resource.RUSAGE_SELF).ru_maxrss


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    began = time.time()
    with multiprocessing.get_context("spawn").Pool(PROCESSES, ready) as pool:
        first, done = None, []
        for result in pool.imap_unordered(job, [(n, *line) for n, line in enumerate(LINES)]):
            first = first or time.time() - began
            done.append(result)
    whole = time.time() - began
    print(json.dumps({"processes": PROCESSES, "threads": THREADS, "lines": len(done), "whole_s": round(whole, 1), "first_line_s": round(first, 1), "load_s": round(max(r[1] for r in done), 1), "speech_min": round(sum(r[0] for r in done) / 60, 1),
                      "ms_a_line": round((whole - first) / len(done) * 1000), "mb_a_process": max(r[2] for r in done) // 1024, "files": len([f for f in OUT.glob("*.m4a") if f.stat().st_size])}))
