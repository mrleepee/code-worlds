# /// script
# requires-python = "==3.12.*"
# dependencies = ["kokoro==0.9.4", "torch==2.12.0", "en-core-web-sm @ https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl"]
# ///
"""Record a city's voices with Kokoro, on this machine.

    uv run speak.py <city>          needs ffmpeg and node

Reads data/<city>/world.json, and those of the pull requests opened in it, and writes data/<city>/voices: one recording a
line, and index.json with the shape of the mouth for every fortieth of a second. said.json holds what was read out, for checking. Lines that are already recorded are
kept, and those nobody says any more are removed.
"""
import json
import os
import re
import subprocess
import sys
import time
import warnings
from pathlib import Path

HERE, RATE = Path(__file__).parent, 24000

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


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    home = HERE / "data" / sys.argv[1]
    world = home / "world.json"
    if not world.exists():
        sys.exit(f"{world} is missing. Run extract.py first.")
    lines = json.loads(subprocess.run(["node", HERE / "lines.mjs", world, *sorted(home.glob("changes/[!.]*/world.json"))], check=True, capture_output=True, text=True).stdout)
    sounds = json.loads(world.read_text()).get("sounds", {})
    said = {line["key"]: aloud(line["text"], sounds) for line in lines}
    out, index = home / "voices", {}
    out.mkdir(exist_ok=True)
    if (out / "index.json").exists():
        index = json.loads((out / "index.json").read_text())
    before = json.loads((out / "said.json").read_text()) if (out / "said.json").exists() else {}
    index = {k: v for k, v in index.items() if k in said and said[k] == before.get(k) and (out / f"{k}.m4a").exists()}
    for old in out.glob("*.m4a"):
        if old.stem not in index:
            old.unlink()
    todo = [line for line in lines if line["key"] not in index]
    print(f"{len(lines)} lines, {len(todo)} to record", flush=True)

    def save():
        (out / "said.json").write_text(json.dumps({k: said[k] for k in index}, ensure_ascii=False, indent=0))
        (out / "index.new").write_text(json.dumps(index, separators=(",", ":")))
        (out / "index.new").replace(out / "index.json")

    if todo:
        os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
        import numpy as np
        import torch
        from kokoro import KPipeline
        warnings.filterwarnings("ignore")
        device = "mps" if torch.backends.mps.is_available() else "cuda" if torch.cuda.is_available() else "cpu"
        model = reader(device)
        readers = {accent: KPipeline(lang_code=accent, repo_id="hexgrad/Kokoro-82M", model=model) for accent in {line["voice"][0] for line in todo}}
        began, spoken = time.time(), 0.0
        for n, line in enumerate(todo, 1):
            parts, track = [], ""
            for r in readers[line["voice"][0]](said[line["key"]], voice=line["voice"]):
                known = [p for p in r.phonemes if p in model.vocab]
                parts.append(r.audio.cpu().numpy())
                track += mouth(known, r.pred_dur.tolist())
            if not parts:
                print("nothing to say:", line["text"][:80], flush=True)
                continue
            sound = np.concatenate(parts)
            loud = sound[np.abs(sound) > 0.01]
            sound = sound * min(0.09 / (np.sqrt((loud ** 2).mean()) if len(loud) else 1), 0.95 / max(1e-6, np.abs(sound).max()))   # the same loudness for every voice
            assert abs(len(sound) / 600 - len(track)) < 2, line["key"]
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-c:a", "aac", "-b:a", "36k", out / f"{line['key']}.m4a"], input=sound.astype("<f4").tobytes(), check=True)
            index[line["key"]] = packed(track)
            spoken += len(sound) / RATE
            if n % 100 == 0:
                save()
                print(f"{n} of {len(todo)}, {spoken / 60:.0f} minutes of speech in {(time.time() - began) / 60:.1f}", flush=True)
    save()
    size = sum(f.stat().st_size for f in out.iterdir())
    print(f"{len(index)} recordings, {size / 1e6:.0f} MB in {out}")


if __name__ == "__main__":
    main()
