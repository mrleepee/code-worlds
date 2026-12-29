# /// script
# requires-python = "==3.12.*"
# dependencies = ["kittenml==0.9.9", "torch==2.12.0", "torchaudio==2.11.1", "numba==0.68.1", "en-core-web-sm @ https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl"]
#
# [tool.uv.sources]
# torch = [{ index = "pytorch-cpu", marker = "sys_platform == 'linux'" }]
# torchaudio = [{ index = "pytorch-cpu", marker = "sys_platform == 'linux'" }]
#
# [[tool.uv.index]]  # on Linux the usual torch brings gigabytes for a graphics card, which isn't used
# name = "pytorch-cpu"
# url = "https://download.pytorch.org/whl/cpu"
# explicit = true
# ///
"""Record a city's voices with KittenTTS 2 Pico, on this machine.

    uv run speak.py <city>          needs ffmpeg and node
    uv run speak.py <city> pr-18    only what people say in this pull request and not in the city itself. serve.py does this when one is opened

Reads data/<city>/world.json, and those of the pull requests opened in it, and writes data/<city>/voices: one recording a
line, and index.json with the shape of the mouth for every fortieth of a second. said.json holds what was read out, for checking. Lines that are already recorded are
kept, and those nobody says any more are removed. One that was made an older way stays in use until its new recording is ready.
What you hear first is recorded first, and two of these can run at once.
"""
import contextlib
import json
import multiprocessing
import os
import re
import signal
import subprocess
import sys
import threading
import time
import warnings
from concurrent.futures import FIRST_COMPLETED, BrokenExecutor, ProcessPoolExecutor, wait
from pathlib import Path

HERE, RATE = Path(__file__).parent, 24000
FRAME, PAUSE = RATE // 40, 6  # samples in a fortieth of a second, and how many of those are between two parts of a long line
WAY = 3  # how recordings are made now. One made another way is made again. 1 and 2 were Kokoro

# ---- from written to spoken ----
CAPITALS = set("ai api apis aws cli cpu css csv db dfp dns doi dois ec2 fs gpu html http https id ids io ip issn jwks jwt kb llm ml orm os pdf pmc pmid qa sdk sql ssl tcp tls tsv ui uri uris url urls usd utc uuid xcc xdbc xml".split())
PLAIN = set("ALL AND ANY COPY DEPRECATED DESCOPED ENTIRE GET IS NOT NULL ONLY POST PUT REMOVE SELECT SET USAGE WARNING WITHOUT YEAR".split())
SOUNDS = {
    "args": "arguments", "arxiv": "archive", "async": "ay sink", "asyncio": "ay sink I O", "boto3": "boto three", "botocore": "boto core", "cfg": "config", "cmd": "command", "conn": "connection", "ctx": "context",
    "dict": "dictionary", "docx": "dock ex", "dotenv": "dot env", "enum": "ee num", "env": "environment", "fastapi": "fast API", "fn": "function", "httpx": "HTTP X", "impl": "implementation", "int": "integer", "json": "jason", "jsonl": "jason lines", "kwargs": "keyword arguments",
    "msg": "message", "neo4j": "neo four J", "nginx": "engine X", "num": "number", "oauth": "oh awth", "param": "parameter", "params": "parameters", "postgres": "post gress", "postgresql": "post gress", "redis": "reddis", "regex": "rej ex",
    "repo": "ree po", "s3": "S three", "serde": "sir dee", "stderr": "standard error", "stdin": "standard in", "stdlib": "standard library", "stdout": "standard out", "str": "string", "tmp": "temp", "tokio": "tokyo", "tuple": "tupple", "usize": "U size", "yaml": "yammel", "yml": "yammel",
}
FILES = {"py": "pie", "rs": "R S", "js": "J S", "ts": "T S", "md": "M D", "sh": "S H", "txt": "text", "conf": "conf", "toml": "tommel", "zip": "zip"}


def words(name):
    """An identifier as the words in it: _fetch_byDate is fetch by Date."""
    name = re.sub(r"(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z]{2})", " ", name)
    return " ".join(name.replace("_", " ").split())


def path(text):
    return " slash ".join(words(p.strip("{}").replace("-", " ").split(":")[0]) for p in text.split("/") if p)


def aloud(text, sounds=None):
    """What to read out for a line that was written to be seen."""
    sounds = {**SOUNDS, **{k.lower(): v for k, v in (sounds or {}).items()}}
    text = re.sub(r"`+(\w+(?=\s))?(?=\n)|`+", "", text)
    text = re.sub(r"@\w+\.(get|post|put|patch|delete)\(\s*['\"]([^'\")]*)['\"]?[^)]*\)?", lambda m: f"{m[1]} {path(m[2]) or 'at the root'}", text)
    text = re.sub(r"@\w+\.command\(\s*['\"]([^'\")]*)['\"]?[^)]*\)?", lambda m: f"the command {words(m[1].replace('-', ' '))}", text)
    text = re.sub(r"@(\w+)\.(?=\w)", r"\1 ", text)
    text = re.sub(r"https?://(?:www\.)?([\w.-]+)\S*?(?=[\s,;)'\"]|\.\s|\.?$)", lambda m: "a page on " + m[1].replace(".", " dot "), text)
    text = re.sub(r"(?<![\w-])--(?=\w)", "dash dash ", text)
    text = re.sub(r"\be\.g\.?", "for example", text)
    text = re.sub(r"\bi\.e\.?", "that is", text)
    text = re.sub(r"\bNone\b(?=[\]\s,.]|$)", "none", text)
    text = re.sub(r"\bOption(al)?[<\[]", "optional ", text)
    text = re.sub(r"\(\)", "", text)
    text = re.sub(r"(?<=\w)[<\[](?=[\w(])", " of ", text)
    for sign, word in ((r"->|→", " to "), (r"\s*\|\s*", " or "), (r"\s*[<>\[\]{}]+", " "), (r"\s*—\s*|\s+-\s+", ", "), (r"…", "."), (r"≤", " at most "), (r"\s=\s|(?<=\w)==?(?=\w)", " equals "), (r"\s\+\s", " plus "), (r"[@*#~^\\\"“”]|(?<!\w)-+(?=\w)", " ")):
        text = re.sub(sign, word, text)
    text = re.sub(r"(?<=\d)\s?[-–](?=\d)", " to ", text)
    text = re.sub(r"(?<=\w)\.([a-z]{2,4})\b(?!\.\w)", lambda m: f" dot {FILES[m[1]]}" if m[1] in FILES else m[0], text)
    text = re.sub(r"(?<![\w])\.([a-z]{2,4})\b", lambda m: f"dot {FILES.get(m[1], m[1])}", text)
    text = re.sub(r"::|(?<=[A-Za-z_])\.(?=[A-Za-z_])", " dot ", text)
    text = re.sub(r"(?<=\w)/(?=\w)", " slash ", text)
    text = text.replace("/", " ")

    def say(m):
        word = m[0]
        if word.lower() in sounds:
            return sounds[word.lower()]
        if word in PLAIN:
            return word.lower()
        parts = words(word).split()
        if len(parts) > 1:
            return " ".join(say(re.match(r".*", p)) for p in parts)
        word = parts[0] if parts else ""
        if word.lower() in CAPITALS:
            return word[:-1].upper() + "s" if word[-1] in "sS" and word[:-1].lower() in CAPITALS else word.upper()
        return word
    text = re.sub(r"\w+", say, text)
    text = re.sub(r"\s+([,.;:?!)])", r"\1", " ".join(text.split()))
    text = re.sub(r"([,;:])[,;:.\s]*(?=[,;:.])", "", text)
    return re.sub(r"\(\s*\)", "", text).strip()


# ---- from sound to mouth ----
SHAPES = {"m": "pbm", "f": "fv", "a": "ɑaʌɒæIAWɐ", "o": "ɔOQY", "u": "uʊwɹrʃʒʧʤ", "i": "iɪjeɛTsz", "e": "əɜᵊᵻɚtdnlkɡŋhθðɾʔ"}
MOUTH = {sound: shape for shape, sounds in SHAPES.items() for sound in sounds}
SILENT, HELD = ' .,!?;:—…"()“”', "ˈˌː"


def mouth(phonemes, frames):
    """One letter for each fortieth of a second. A length or stress mark keeps the shape beside it."""
    track, last = "-" * frames[0], "-"
    for i, (p, n) in enumerate(zip(phonemes, frames[1:])):
        if p in "ˈˌ":
            last = next((MOUTH[q] for q in phonemes[i + 1:i + 3] if q in MOUTH), last)
        elif p not in HELD:
            last = "-" if p in SILENT else MOUTH.get(p, "e")
        track += last * n
    return track + "-" * frames[len(phonemes) + 1]


def packed(track):
    return re.sub(r"(.)\1*", lambda m: m[1] + (str(len(m[0])) if len(m[0]) > 1 else ""), track)


# ---- the voices ----
# Kitten has four English voices, and the city has more people than that. So some speak with one of them made lower (under 1) or higher. That
# changes the pace as well, which PACE puts right. The names on the left are those of looks.js, and are part of the name of a recording.
VOICES = {
    "bf_emma": ("Eleanor", 1), "bf_isabella": ("Eleanor", 1.06), "af_heart": ("Edith", 1), "af_bella": ("Edith", 1.12), "bf_lily": ("Edith", 0.95),
    "bm_george": ("Otis", 1), "bm_fable": ("Otis", 1.06), "am_fenrir": ("Otis", 0.95),
    "am_michael": ("Frank", 1), "am_puck": ("Frank", 1.12), "bm_daniel": ("Frank", 1.06), "bm_lewis": ("Frank", 0.95),
}
PACE = {0.95: 1.1, 1: 1, 1.06: 0.89, 1.12: 0.84}


def cut(known, frames, first):
    """The mouth of one part of a line and the frame it starts at: up to just after its last sound, and without the pause before it unless it is the first."""
    start = 0 if first else frames[0]
    return mouth(known, [*frames[:len(known) + 1], 0])[start:].rstrip("-") + "-", start


def retimed(track, pitch):
    """A voice that is made higher is done sooner, and so is its mouth."""
    return "".join(track[min(len(track) - 1, int(i * pitch))] for i in range(round(len(track) / pitch)))


class Reader:
    """Kitten, asked in parts, because its own generate() doesn't tell how long each sound lasts."""

    def __init__(self):
        import torch
        from kittenml.kittentts2_tiny.model import KittenTTS2Tiny
        torch.set_num_threads(1)  # one reader for each core is much faster than one reader on all of them
        self.model = KittenTTS2Tiny("KittenML/kitten-tts-2-pico", threads=1)

    def read(self, text, voice):
        """The sound of a line at its own pitch, and its mouth."""
        import numpy as np
        name, pitch = VOICES[voice]
        language, key = self.model.resolve_voice(name, "en")
        chunks, styles = self.model.phonemize(text, language), self.model._pack(language, key)
        parts, track = [], ""
        for chunk in chunks:
            tokens, known = self.model._tokens(chunk), [p for p in chunk if p in self.model.vocab or p in "()"]
            sound, frames = self.model._run(language, tokens, styles[min(len(tokens) - 1, len(styles) - 1)][None], PACE[pitch])
            frames = [int(n) for n in frames]
            assert len(frames) == len(known) + 3 and abs(len(sound) - sum(frames) * FRAME) < 2 * FRAME, text
            shapes, start = cut(known, frames, not parts)
            sound = np.array(sound[start * FRAME:(start + len(shapes)) * FRAME], dtype="<f4")
            fade = min(RATE // 100, len(sound))
            sound[len(sound) - fade:] *= np.linspace(1, 0, fade)
            if parts:
                parts.append(np.zeros(PAUSE * FRAME, dtype="<f4"))
                track += "-" * PAUSE
            parts.append(sound)
            track += shapes
        return np.concatenate(parts) if track.strip("-") else None, track


def write(sound, pitch, file: Path) -> None:
    """One recording. It is written beside its place and then moved there, because somebody may be listening."""
    import numpy as np
    loud = sound[np.abs(sound) > 0.01]
    sound = sound * min(0.09 / (np.sqrt((loud ** 2).mean()) if len(loud) else 1), 0.95 / max(1e-6, np.abs(sound).max()))   # the same loudness for every voice
    making = file.with_name(f"{file.name}.{os.getpid()}")
    try:
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(round(RATE * pitch)), "-ac", "1", "-i", "-", "-ar", str(RATE), "-c:a", "aac", "-b:a", "36k", "-f", "ipod", making], input=sound.astype("<f4").tobytes(), check=True)
        making.replace(file)
    finally:
        making.unlink(missing_ok=True)


# ---- several lines at once ----
def at_once(lines: int) -> int:
    """How many readers to start: one for each core, if there are 2 GB for each and enough lines to be worth the seconds it takes to start one."""
    cores = len(os.sched_getaffinity(0)) if hasattr(os, "sched_getaffinity") else os.cpu_count() or 1
    if sys.platform == "darwin":  # somebody's own computer, which needs the other half
        cores //= 2
    room = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 2e9 if hasattr(os, "sysconf") else 4
    return max(1, min(cores, round(room), lines // 20))


def leave_too():
    """A reader ends when the run is gone, however that ended. It would keep its memory otherwise."""
    multiprocessing.parent_process().join()
    os._exit(1)


def start():
    """In each process of its own, once."""
    global reader
    threading.Thread(target=leave_too, daemon=True).start()
    if hasattr(os, "nice"):
        os.nice(10)  # somebody may be walking through the city meanwhile
    warnings.filterwarnings("ignore")
    reader = Reader()


def record(text: str, voice: str, file: Path) -> str:
    """Makes one recording and gives its mouth, or nothing if there is nothing to say."""
    sound, track = reader.read(text, voice)
    if sound is None:
        return ""
    pitch = VOICES[voice][1]
    write(sound, pitch, file)
    return retimed(track, pitch)


@contextlib.contextmanager
def alone(out: Path):
    """One at a time while the list of recordings is changed."""
    try:
        import fcntl
    except ImportError:  # Windows
        yield
        return
    with (out / "lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def kept(out: Path) -> tuple[dict, dict]:
    """The recordings there are: the shapes of the mouth, and what was read out with the way it was made."""
    return tuple(json.loads((out / name).read_text()) if (out / name).exists() else {} for name in ("index.json", "said.json"))


def keep(out: Path, index: dict, said: dict) -> None:
    for name, all_of in (("said.json", said), ("index.json", index)):  # the page reads the second, at any moment
        (out / f"{name}.new").write_text(json.dumps(all_of, ensure_ascii=False, separators=(",", ":")))
        (out / f"{name}.new").replace(out / name)


def add(out: Path, new: dict, said: dict) -> dict:
    """Put new recordings on the list, next to those that another run made in the meantime. Returns what was read out for all that are on it."""
    with alone(out):
        index, before = kept(out)
        index, before = {**index, **new}, {**before, **{k: said[k] for k in new}}
        if new:
            keep(out, index, before)
        return {k: before.get(k) for k in index}  # a run that was stopped may have left a line in only one of the two


def spoken_in(*worlds: Path) -> list[dict]:
    """Every line in these, what you hear first at the top."""
    return json.loads(subprocess.run(["node", HERE / "lines.mjs", *worlds], check=True, capture_output=True, text=True).stdout)


def only_there(lines: list[dict], city: list[dict]) -> list[dict]:
    """What people say in a pull request and not in the city itself. The city's own lines can be thousands, and wait for a run of their own."""
    known = {line["key"] for line in city}
    return [line for line in lines if line["key"] not in known]


def sift(index: dict, before: dict, said: dict, change: bool) -> tuple[dict, set]:
    """What stays on the list, and which of the lines on it need no new recording. A pull request's run leaves the rest of the city alone."""
    return {k: v for k, v in index.items() if change or k in said}, {k for k in index if k in said and before.get(k) == said[k]}


def main():
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    signal.signal(signal.SIGTERM, lambda *_: sys.exit("Stopped."))  # so that what is ready still gets listed
    home = HERE / "data" / sys.argv[1]
    world = home / "world.json"
    if not world.exists():
        sys.exit(f"{world} is missing. Run extract.py first.")
    change = home / "changes" / sys.argv[2] / "world.json" if len(sys.argv) == 3 else None
    if change and not change.exists():
        sys.exit(f"{change} is missing. Open the pull request in the city first, or run compare.py.")
    lines = spoken_in(change) if change else spoken_in(world, *sorted((p for p in home.glob("changes/[!.]*/world.json") if not p.parent.name.startswith("plan-")), key=lambda p: -p.stat().st_mtime))
    if change:
        lines = only_there(lines, spoken_in(world))
    sounds = json.loads(world.read_text()).get("sounds", {})
    said = {line["key"]: [aloud(line["text"], sounds), WAY] for line in lines}
    out = home / "voices"
    out.mkdir(exist_ok=True)
    with alone(out):
        index, before = kept(out)
        index, good = sift({k: v for k, v in index.items() if (out / f"{k}.m4a").exists()}, before, said, bool(change))
        if not change:
            keep(out, index, {k: before[k] for k in index if k in before})
            for old in [*out.glob("*.m4a"), *out.glob("*.m4a.*")]:  # the second are left when a reader is killed
                if (old.suffix != ".m4a" or old.stem not in index) and time.time() - old.stat().st_mtime > 60:  # a newer one may be about to be listed by another run
                    old.unlink()
    todo = [line for line in lines if line["key"] not in good]
    print(f"{len(lines)} lines, {len(todo)} to record", flush=True)

    failed, in_a_row = [], 0
    if todo:
        began, spoken, new, saved, done = time.time(), 0.0, {}, time.time(), {}
        readers, left, busy, n = at_once(len(todo)), iter(todo), {}, 0

        def finish(one):
            nonlocal spoken, in_a_row
            line = busy.pop(one)
            try:
                track = one.result()
            except (OSError, BrokenExecutor):  # no ffmpeg, no room or no reader, which goes for every line
                raise
            except Exception as error:  # noqa: BLE001 - one odd line mustn't cost the others their voices
                failed.append(line)
                in_a_row += 1
                print(f"could not record ({type(error).__name__}):", line["text"][:80], file=sys.stderr, flush=True)
                return
            in_a_row = 0
            if track:
                new[line["key"]] = packed(track)
                spoken += len(track) / 40
            else:
                print("nothing to say:", line["text"][:80], flush=True)

        with ProcessPoolExecutor(readers, mp_context=multiprocessing.get_context("spawn"), initializer=start) as pool:
            try:
                while True:
                    while len(busy) < 2 * readers and (line := next(left, None)):
                        if done.get(line["key"]) != said[line["key"]]:  # not by another run
                            busy[pool.submit(record, said[line["key"]][0], line["voice"], out / f"{line['key']}.m4a")] = line
                    if not busy:
                        break
                    for one in wait(busy, return_when=FIRST_COMPLETED).done:
                        finish(one)
                        n += 1
                        if n % 100 == 0:
                            print(f"{n} of {len(todo)}, {spoken / 60:.0f} minutes of speech in {(time.time() - began) / 60:.1f}", flush=True)
                    if in_a_row >= 20:
                        sys.exit("Stopped: 20 lines in a row could not be recorded.")
                    if time.time() - saved > 5:  # somebody may be waiting to hear it
                        done = add(out, new, said)
                        new, saved = {}, time.time()
            finally:  # what is ready is listed, whatever stopped the run
                pool.shutdown(cancel_futures=True)
                for one in [one for one in busy if one.done() and not one.cancelled() and not one.exception()]:
                    finish(one)
                add(out, new, said)
    index, _ = kept(out)
    size = sum(f.stat().st_size for f in out.glob("*.m4a"))
    print(f"{len(index)} recordings, {size / 1e6:.0f} MB in {out}")
    if failed:
        sys.exit(f"{len(failed)} of {len(todo)} lines could not be recorded. The next run tries them again.")


if __name__ == "__main__":
    main()
