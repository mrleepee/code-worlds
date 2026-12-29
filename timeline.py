"""Read the history of a codebase merge by merge, so its city can be seen growing.

    python3 timeline.py projects/code_worlds              the latest 100 merges
    python3 timeline.py projects/code_worlds --most 20    fewer, which is quicker the first time

A step is one merge, or one commit made on the branch itself. The page runs this by itself when somebody opens the timeline.
Every version is only read, never run, and GitHub isn't asked. Nothing in the repository's own files or branches is touched.

Output goes to data/<project>/timeline/ (not committed): world.json with every building that ever stood in these steps, steps/ with what each
step changed, as compare.py finds it, and diff/ with the lines. Steps that were read before are not read again.
What stands where comes from places.json, which is left as it is.
"""

import argparse
import hashlib
import json
import os
import shutil
import sys
import tempfile
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

import compare
from compare import HIDDEN, Trouble
from extract import HERE, READERS, City, fetch_parsers
from places import footprint, height

MOST = 100
NORTH = "taken down"  # the borough for what no longer has room among today's buildings
TOGETHER = 4  # merges that one process reads in a row
DOC = 600  # letters of a description that are kept


def known_by(folder: Path) -> str:
    """Changes when the code that reads the steps does, or how the city is set up. Steps read before that are read again."""
    parts = [HERE / name for name in ("timeline.py", "compare.py", "extract.py", *(f"{reader}.py" for reader in READERS.values()))]
    return hashlib.sha256(b"\0".join(path.read_bytes() for path in [*parts, folder / "city.json"])).hexdigest()[:16]


def read(path: Path) -> dict:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save(path: Path, what) -> None:
    """Written beside it first, so the page never sees half a file."""
    part = path.with_name(f"{path.name}.part")
    part.write_text(json.dumps(what, separators=(",", ":")), encoding="utf-8")
    part.replace(path)


class Versions:
    """Copies of the code as it was at a commit, each read once. Only the latest two are kept."""

    def __init__(self, folder: Path, top: Path, within: Path, root: str, room: Path):
        self.folder, self.top, self.within, self.root, self.room, self.kept = folder, top, within, root, room, {}

    def __getitem__(self, commit: str) -> City:
        if commit not in self.kept:
            for old in list(self.kept)[:-1]:
                del self.kept[old]
                shutil.rmtree(self.room / old)
            (self.room / commit).mkdir()
            compare.copy_out(self.top, commit, self.room / commit)
            compare.have_root(self.room / commit, self.within / self.root)
            self.kept[commit] = City(self.folder, (self.room / commit / self.within, commit))
        return self.kept[commit]


def standing(city: City) -> dict:
    """What the timeline needs to know of the buildings in one version."""
    return {key: {"lines": m["lines"], "doc": (m.get("doc") or "")[:DOC], "fns": len(m["fns"]), "out": m["out"], **({"name": m["name"]} if "name" in m else {})} for key, m in city.modules.items()}


def step(merge: dict, versions: Versions, out: Path) -> dict:
    """What one merge did, and what stood before and after it."""
    base, head = merge["base"] or compare.nothing(versions.top), merge["commit"]
    old = versions[base]
    new = versions[head]
    files = compare.files_changed(versions.top, base, head)
    found, prefix = compare.tell_apart(old, new, files, versions.within)
    compare.keep_lines(files, found, {*old.modules, *new.modules}, prefix, old, new, out / "diff", f"{head[:12]}-")
    # A building whose code couldn't be read any more is in neither version, but its file can still go.
    left = {path.removeprefix(prefix): {k: f[k] for k in ("plus", "minus", "diff")} for f in files if (path := f["path"] if f["status"] == "gone" else f.get("was")) and path.startswith(prefix)}
    return {"left": left, "change": {**merge, "base": base[:7], "head": head[:7], **compare.measured(found, files), "stale": []}, "was": standing(old), "now": standing(new)}


def read_steps(merges: list[dict], folder: Path, top: Path, within: Path, root: str, room: str, out: Path, key: str) -> int:
    """Read some merges that follow on each other, and keep what was found. Returns how many."""
    with tempfile.TemporaryDirectory(dir=room) as own:
        versions = Versions(folder, top, within, root, Path(own))
        for merge in merges:
            save(out / "steps" / f"{merge['commit']}.json", {"key": key, **step(merge, versions, out)})
    return len(merges)


def lives(steps: list[dict]) -> dict[str, list]:
    """For every building, what happened to it: the step, its status, its lines then, and how many went in and out. Step -1 is before the first."""
    out = {key: [{"at": -1, "status": "stood", "lines": m["lines"]}] for key, m in steps[0]["was"].items()}
    for at, one in enumerate(steps):
        for key, m in one["change"]["modules"].items():
            before = out.setdefault(key, [])
            lines = (one["now"].get(key) or one["was"].get(key) or {"lines": 0})["lines"]
            out[key] = [*before, {"at": at, "status": m["status"], "lines": lines, **{k: m[k] for k in ("plus", "minus", "diff", "was", "now") if k in m}}]
        for key, how in one["left"].items():
            if out.get(key) and out[key][-1]["status"] != "gone" and key not in one["change"]["modules"]:
                out[key].append({"at": at, "status": "gone", "lines": out[key][-1]["lines"], **how})
    return {key: life for key, life in out.items() if life}


def make_room(city: City, today: set) -> None:
    """Find ground for the buildings that are gone, without moving any of today's: a free plot in their district, or else a borough at the north end."""
    standing_now, members = {city.modules[key]["district"] for key in today}, {}
    for key, m in city.modules.items():
        members.setdefault(m["district"], {})[key] = m["lines"]
    moved = {}
    for name, lines in members.items():
        without = city.places.assign(name, lines, grow=False) if name in standing_now else list(lines)
        if without:
            moved[f"{NORTH}/{name}"] = sum(lines[key] for key in without)
            for key in without:
                city.modules[key]["district"] = f"{NORTH}/{name}"
    if not moved:
        return
    sides = {"west": [], "east": []}
    for name in sorted(moved, key=lambda n: (-moved[n], n)):
        min(sides.values(), key=lambda side: sum(moved[n] for n in side)).append(name)
    city.places.bands = [*city.places.bands, sides]
    labels = {name: f"{city.label_of(name.removeprefix(NORTH + '/'))}, taken down" for name in moved}
    city.conf = {**city.conf, "labels": {**city.conf.get("labels", {}), **labels}}
    if "boroughs" in city.conf:
        city.conf["boroughs"] = [*city.conf["boroughs"], {"id": NORTH, "name": NORTH.capitalize(), "districts": list(moved)}]


def world_of(folder: Path, steps: list[dict], versions: Versions) -> dict:
    """The city with every building that ever stood in these steps, and today's where they stand today. The page shows those of one step at a time."""
    city = versions[steps[-1]["change"]["commit"]]
    city.stories, city.levers = [], []
    city.build()  # settles where today's buildings stand, before the others come
    today = set(city.modules)
    found, latest, used, using = lives(steps), {}, {}, {}
    for one in steps:
        for side in ("was", "now"):
            for key, m in one[side].items():
                latest[key] = m
                using.setdefault(key, set()).update(m["out"])
                for to in m["out"]:
                    used.setdefault(to, set()).add(key)
    for key, m in latest.items():
        own = city.modules.get(key, {"district": city.district_of(key), "libs": [], "exported": False})
        # Drawn at its largest. The page makes it smaller for the steps in which it was.
        city.modules[key] = {**own, **m, "lines": max(life["lines"] for life in found[key]), "source": own.get("source", ""), "fns": [], "uses": [], "took": {}, "churn": 0, "tests": 0,
                             "out": sorted(using[key] & latest.keys()), "in": sorted(used.get(key, set()) & latest.keys())}
    make_room(city, today)
    world = city.build()
    for key, life in found.items():
        spot = world["modules"][key]
        for then in life:
            wide, deep = footprint(then["lines"])
            then.update(w=min(wide, spot["w"]), d=min(deep, spot["d"]), h=height(then["lines"]))
    marks = []
    for at, one in enumerate(steps):
        change = one["change"]
        kinds = [then["status"] for life in found.values() for then in life if then["at"] == at]
        there = [then for life in found.values() if (then := next((t for t in reversed(life) if t["at"] <= at), None)) and then["status"] != "gone"]
        marks.append({**{k: change[k] for k in ("commit", "number", "title", "author", "on", "state")}, "buildings": len(there), "lines": sum(then["lines"] for then in there),
                      **{kind: kinds.count(kind) for kind in ("new", "changed", "gone")}})
    return {**world, "stories": [], "levers": [], "traffic": None, "timeline": {"steps": marks, "lives": found}}


def make(folder: Path, most: int = MOST, data: Path | None = None, say=lambda done, of: None) -> tuple[Path, dict]:
    conf = json.loads((folder / "city.json").read_text())
    repo = (folder / Path(conf["repo"]).expanduser()).resolve()
    top = Path(compare.run(repo, "rev-parse", "--show-toplevel").decode().strip())
    head = compare.commit_of(repo, "HEAD")
    out, key = (data or HERE / "data") / folder.name / "timeline", known_by(folder)
    drawn_by = [HERE / "places.py", HERE / "kinds.json", *sorted(folder.glob("*.json"))]
    made = f"{key} {head} {most} {hashlib.sha256(b''.join(path.name.encode() + path.read_bytes() for path in drawn_by)).hexdigest()[:16]}"
    if read(out / "made.json").get("made") == made and (world := read(out / "world.json")):
        return out, world
    for name in ("steps", "diff", HIDDEN):
        (out / name).mkdir(parents=True, exist_ok=True)
    # git is asked for one more, to know whether there is anything older.
    found = compare.merges(top, head, most + 1)
    merges, older = found[:most][::-1], len(found) > most
    shallow = not older and compare.run(top, "rev-parse", "--is-shallow-repository").decode().strip() == "true"
    if shallow:  # the first commit here is not the first there was, and what it did can't be told
        merges = [m for m in merges if m["base"]]
        if not merges:
            raise Trouble("This copy of the repository has only its latest commit, so there is no history to show. `git fetch --unshallow` brings the rest.")
    missing = [m for m in merges if read(out / "steps" / f"{m['commit']}.json").get("key") != key]
    done = len(merges) - len(missing)
    say(done, len(merges))
    # Neighbours go together, because one ends with the version that the next begins with.
    parts = [missing[i : i + TOGETHER] for i in range(0, len(missing), TOGETHER)]
    within = repo.relative_to(top.resolve())
    with tempfile.TemporaryDirectory(dir=out / HIDDEN) as room:
        at_once = min(len(parts), 4, max(1, (os.cpu_count() or 2) // 2))
        if at_once > 1:
            with ProcessPoolExecutor(at_once) as others:
                for part in as_completed([others.submit(read_steps, part, folder, top, within, conf["root"], room, out, key) for part in parts]):
                    done += part.result()
                    say(done, len(merges))
        else:
            for part in parts:
                done += read_steps(part, folder, top, within, conf["root"], room, out, key)
                say(done, len(merges))
        steps = [read(out / "steps" / f"{m['commit']}.json") for m in merges]
        world = world_of(folder, steps, Versions(folder, top, within, conf["root"], Path(room)))
    world["timeline"].update(older=older or shallow)
    kept = {m["commit"] for m in merges}
    for file in (out / "steps").iterdir():
        if file.name.split(".")[0] not in kept:
            file.unlink()
    short = {commit[:12] for commit in kept}
    for file in (out / "diff").iterdir():
        if file.name.split("-")[0] not in short:
            file.unlink()
    save(out / "world.json", world)
    save(out / "made.json", {"made": made})
    return out, world


def main() -> None:
    options = argparse.ArgumentParser(description="Read the history of a codebase merge by merge, so its city can be seen growing.")
    options.add_argument("project", help="the project folder, with city.json in it")
    options.add_argument("--most", type=int, default=MOST, help=f"how many merges to go back. {MOST} if left out")
    asked = options.parse_args()
    folder = Path(asked.project).resolve()
    if asked.most < 1:
        options.error("--most has to be at least 1")
    fetch_parsers(folder)
    try:
        # serve.py reads these lines to say how far it is
        _, world = make(folder, asked.most, say=lambda done, of: print(f"step {done} of {of}", flush=True))
    except Trouble as problem:
        sys.exit(str(problem))
    except ModuleNotFoundError as missing:
        sys.exit(f"Reading this language needs {missing.name}, which isn't here. README.md says how to get it, under Rust and JavaScript.")
    for one in world["timeline"]["steps"]:
        print(f"{one['on'][:10]}  {'#' + str(one['number']) if one['number'] else one['commit'][:7]:8} {one['buildings']:4} buildings  +{one['new']} ~{one['changed']} -{one['gone']}  {one['title']}")
    print(f"Open http://localhost:8767/?city={folder.name}&time (with the port you gave serve.py, if you chose one)")


if __name__ == "__main__":
    main()
