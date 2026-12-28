# /// script
# requires-python = "==3.12.*"
# dependencies = ["kokoro==0.9.4", "torch==2.12.0", "en-core-web-sm @ https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl"]
# ///
"""Record a city's voices with Kokoro, on this machine.

    uv run speak.py <city>          needs ffmpeg and node
    uv run speak.py <city> pr-18    only what people say in this pull request and not in the city itself. serve.py does this when one is opened

Reads data/<city>/world.json, and those of the pull requests opened in it, and writes data/<city>/voices: one recording a
line, and index.json with the shape of the mouth for every fortieth of a second. said.json holds what was read out, for checking. Lines that are already recorded are
kept, and those nobody says any more are removed.
What you hear first is recorded first, and two of these can run at once.
"""
import contextlib
import json
import os
import re
import subprocess
import sys
import time
import warnings
from pathlib import Path

HERE, RATE, PAUSE = Path(__file__).parent, 24000, 12  # samples a second, and fortieths of a second between the parts of a long line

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


def ending(sound, track: str):
    """One part of a line without what comes after its last sound, faded out over a hundredth of a second. Kokoro starts to murmur in the
    long silence that reader() gives it, and the first of that would be heard as a small extra word."""
    track = track.rstrip("-")
    sound = sound[:len(track) * RATE // 40].copy()
    fade = min(RATE // 100, len(sound))
    for i in range(fade):
        sound[-1 - i] *= i / fade
    return sound, track


def reader(device):
    """Kokoro, a little changed. A Mac's graphics chip is slow with every new length of sound, so each line is made
    up to a round number of moments with silence, which is cut off again. That is about three times faster."""
    import torch
    from kokoro import KModel

    class Even(KModel):
        @torch.no_grad()
        def forward_with_tokens(self, input_ids, ref_s, speed=1):
            length = torch.full((1,), input_ids.shape[-1], device=self.device, dtype=torch.long)
            mask = torch.zeros((1, input_ids.shape[-1]), dtype=torch.bool, device=self.device)
            style = ref_s[:, 128:]
            read = self.predictor.text_encoder(self.bert_encoder(self.bert(input_ids, attention_mask=(~mask).int())).transpose(-1, -2), style, length, mask)
            frames = torch.round(torch.sigmoid(self.predictor.duration_proj(self.predictor.lstm(read)[0])).sum(axis=-1) / speed).clamp(min=1).long().squeeze(0).cpu()
            total, even = int(frames.sum()), frames.clone()
            even[-1] += -total % 80
            at = torch.repeat_interleave(torch.arange(len(even)), even).to(self.device)
            pitch, noise = self.predictor.F0Ntrain(read.transpose(-1, -2)[:, :, at], style)
            sound = self.decoder(self.text_encoder(input_ids, length, mask)[:, :, at], pitch, noise, ref_s[:, :128]).squeeze()
            return sound[:total * RATE // 40], frames

    return Even(repo_id="hexgrad/Kokoro-82M").to(device).eval()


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
    """The recordings there are: the shapes of the mouth, and what was read out."""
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


def main():
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    home = HERE / "data" / sys.argv[1]
    world = home / "world.json"
    if not world.exists():
        sys.exit(f"{world} is missing. Run extract.py first.")
    change = home / "changes" / sys.argv[2] / "world.json" if len(sys.argv) == 3 else None
    if change and not change.exists():
        sys.exit(f"{change} is missing. Open the pull request in the city first, or run compare.py.")
    lines = spoken_in(change) if change else spoken_in(world, *sorted(home.glob("changes/[!.]*/world.json"), key=lambda p: -p.stat().st_mtime))
    if change:
        lines = only_there(lines, spoken_in(world))
    sounds = json.loads(world.read_text()).get("sounds", {})
    said = {line["key"]: aloud(line["text"], sounds) for line in lines}
    out = home / "voices"
    out.mkdir(exist_ok=True)
    with alone(out):
        index, before = kept(out)
        index = {k: v for k, v in index.items() if (out / f"{k}.m4a").exists() and (said[k] == before.get(k) if k in said else change)}
        if not change:
            keep(out, index, {k: before[k] for k in index})
            for old in out.glob("*.m4a"):
                if old.stem not in index and time.time() - old.stat().st_mtime > 60:  # a newer one may be about to be listed by another run
                    old.unlink()
    todo = [line for line in lines if line["key"] not in index]
    print(f"{len(lines)} lines, {len(todo)} to record", flush=True)

    if todo:
        os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
        import numpy as np
        import torch
        from kokoro import KPipeline
        warnings.filterwarnings("ignore")
        device = "mps" if torch.backends.mps.is_available() else "cuda" if torch.cuda.is_available() else "cpu"
        model = reader(device)
        readers = {accent: KPipeline(lang_code=accent, repo_id="hexgrad/Kokoro-82M", model=model) for accent in {line["voice"][0] for line in todo}}
        began, spoken, new, saved, done = time.time(), 0.0, {}, time.time(), {}
        for n, line in enumerate(todo, 1):
            if done.get(line["key"]) == said[line["key"]]:
                continue  # by another run
            parts, track = [], ""
            for r in readers[line["voice"][0]](said[line["key"]], voice=line["voice"]):
                known = [p for p in r.phonemes if p in model.vocab]
                sound, shapes = ending(r.audio.cpu().numpy(), mouth(known, r.pred_dur.tolist()))
                if parts:  # the pause between two parts
                    parts.append(np.zeros(PAUSE * RATE // 40, dtype=sound.dtype))
                    track += "-" * PAUSE
                parts.append(sound)
                track += shapes
            if not track:
                print("nothing to say:", line["text"][:80], flush=True)
                continue
            sound = np.concatenate(parts)
            loud = sound[np.abs(sound) > 0.01]
            sound = sound * min(0.09 / (np.sqrt((loud ** 2).mean()) if len(loud) else 1), 0.95 / max(1e-6, np.abs(sound).max()))   # the same loudness for every voice
            assert abs(len(sound) / 600 - len(track)) < 2, line["key"]
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-c:a", "aac", "-b:a", "36k", "-f", "ipod", out / f"{line['key']}.m4a.{os.getpid()}"], input=sound.astype("<f4").tobytes(), check=True)
            (out / f"{line['key']}.m4a.{os.getpid()}").replace(out / f"{line['key']}.m4a")
            new[line["key"]] = packed(track)
            if time.time() - saved > 5:  # somebody may be waiting to hear it
                done = add(out, new, said)
                new, saved = {}, time.time()
            spoken += len(sound) / RATE
            if n % 100 == 0:
                print(f"{n} of {len(todo)}, {spoken / 60:.0f} minutes of speech in {(time.time() - began) / 60:.1f}", flush=True)
        add(out, new, said)
    index, _ = kept(out)
    size = sum(f.stat().st_size for f in out.glob("*.m4a"))
    print(f"{len(index)} recordings, {size / 1e6:.0f} MB in {out}")


if __name__ == "__main__":
    main()
