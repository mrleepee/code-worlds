"""Read a codebase and write the world its city is built from.

    python3 extract.py projects/code_worlds
    python3 extract.py projects/code_worlds --no-lines --no-voices    without the two last steps

Then it has your own Claude Code write what people say, and records it: only the lines that are missing, or whose code has changed.
Neither can fail a build. Whoever has no line yet says what the code shows by itself, and the next build goes on from there.

Everything measurable comes from the code: which buildings exist, their size, their
workbenches (functions), who imports and calls whom, recent changes and tests. The project folder
holds what a person wrote. README.md describes its files. Lines in them can point at code,
and this script stops if that code is gone.

Output goes to data/<project>/ (not committed): world.json, src/ with a copy of each module so
the page can show it, and a replay file for each story that was recorded. data/cities.json lists the cities built so far.
places.json in the project folder is written too: it keeps buildings where they are in the next build (see places.py).
"""

import fnmatch
import importlib
import importlib.util
import json
import math
import os
import shutil
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

import introduce
import replay
from places import AVENUE, BLOCK, Places

HERE = Path(__file__).parent
KINDS = json.loads((HERE / "kinds.json").read_text())
READERS = {"python": "read_python", "rust": "read_rust", "javascript": "read_javascript"}  # loaded when a city needs one: some want a parser installed
PARSERS = {"rust": ["tree-sitter", "tree-sitter-rust"], "javascript": ["tree-sitter", "tree-sitter-javascript"]}
SUFFIXES = {".py": "python", ".rs": "rust", ".js": "javascript", ".mjs": "javascript", ".cjs": "javascript", ".jsx": "javascript"}

BERTHS = [-31.5, -16.5, 16.5, 31.5]  # where ships can lie
PLAZAS = {"arrivals": {"depth": 46, "name": "Arrivals square"}, "square": {"depth": 66, "name": "Archive square"}}
COLOURS = ["#0a377d", "#b03a2e", "#0b7a66", "#6b4fa0", "#8c4a1f", "#1f6fb2", "#a3386c", "#4f6b3a", "#8a5a00", "#4a5670", "#146f82", "#7a6a55"]
WALLS = ["#fbfcff", "#f3e3c8", "#e2ece0", "#e9e4f3", "#efd9c9", "#dfe9f5", "#f5e4e8", "#ebe6da"]
SHAPES = ["hip", "gable", "flat", "saw"]  # of the roofs
SHORE, GATE = -22.0, -30.0  # the quay ends at the first, the ground for the city's gate at the second


def git(repo: Path, *args) -> str:
    done = subprocess.run(["git", "-c", "log.showSignature=false", *args], capture_output=True, text=True, cwd=repo)
    return done.stdout.strip() if done.returncode == 0 else ""


def changes_in_90_days(repo: Path, root: Path, commit: str = "HEAD") -> Counter:
    log = git(repo, "log", commit, "--since=90.days", "--name-only", "--relative", "--pretty=format:", "--", str(root.relative_to(repo)))
    prefix = "" if root == repo else root.relative_to(repo).as_posix() + "/"
    top = git(repo, "rev-parse", "--show-prefix")  # the repo folder may sit inside a larger repository
    return Counter(line.removeprefix(top).removeprefix(prefix) for line in log.splitlines())


def languages(conf: dict) -> list[str]:
    """The languages a city is read from. city.json gives one, or a list."""
    given = conf.get("language", "python")
    names = [given] if isinstance(given, str) else given
    if not names or set(names) - set(READERS):
        sys.exit(f"\"language\" in city.json can be {', '.join(READERS)} or a list of them, not {json.dumps(given)}")
    return names


def language_of(module_id: str) -> str:
    return SUFFIXES.get(Path(module_id).suffix, "python")


def fetch_parsers(folder: Path) -> None:
    """Start this program again through uv if the city needs a parser that isn't installed. uv keeps it apart from everything else, and downloads it only once."""
    conf = folder / "city.json"
    needed = dict.fromkeys(p for name in languages(json.loads(conf.read_text())) for p in PARSERS.get(name, [])) if conf.exists() else {}
    missing = [p for p in needed if not importlib.util.find_spec(p.replace("-", "_"))]
    if not missing:
        return
    uv = shutil.which("uv")
    if not uv or os.environ.get("CODE_WORLDS_FETCHED"):
        sys.exit(f"Reading this city needs {' and '.join(missing)}. Install uv from https://docs.astral.sh/uv and it is fetched for you, or install {'it' if len(missing) == 1 else 'them'} with pip.")
    sys.stdout.flush()
    fine = subprocess.run([uv, "python", "find", "--no-project", sys.executable], capture_output=True).returncode == 0
    python = ["--python", sys.executable] if fine else ["--managed-python", "--python", "3.13"]  # uv can't work with this one, so it brings its own
    command = [uv, "run", "--quiet", "--no-project", *python, *(part for p in needed for part in ("--with", p)), "python", *sys.argv]
    sys.exit(subprocess.run(command, env={**os.environ, "CODE_WORLDS_FETCHED": "1"}).returncode)


class City:
    def __init__(self, folder: Path, version: tuple[Path, str] | None = None):
        """version is a copy of the repository as it was at a commit, and that commit. compare.py reads two of them. Without it, the files as they are now."""

        def part(name, empty):
            path = folder / name
            return json.loads(path.read_text()) if path.exists() else empty

        self.id = folder.name
        self.conf = part("city.json", None)
        if self.conf is None:
            sys.exit(f"{folder} has no city.json")
        self.levers, self.stories, self.jobs = part("levers.json", []), part("stories.json", []), part("jobs.json", {})
        self.recording = part("recording.json", None)
        self.places = Places(part("places.json", {}))
        self.repo = (folder / Path(self.conf["repo"]).expanduser()).resolve()
        self.home, self.commit, self.version = self.repo, "HEAD", version  # home is the real repository, whose history is read
        if version:
            self.repo, self.commit = version
        self.root = self.repo / self.conf["root"]
        if not self.root.is_dir():
            sys.exit(f"{self.root} is not a folder")
        self.split = self.conf.get("split", {})
        self.landmarks = [dict(m) for m in self.conf.get("landmarks", [])]
        if not any(m["kind"] == "entrance" for m in self.landmarks):
            self.landmarks.insert(0, {"id": "entrance", "kind": "entrance", "of": "where requests arrive"})
        self.problems, self.gathered = [], self.conf.get("districts", [])
        tests = self.repo / self.conf["tests"] if "tests" in self.conf else None
        self.languages, self.modules = languages(self.conf), {}
        for language in self.languages:
            try:
                self.modules.update(importlib.import_module(READERS[language]).read(self.root, tests, self.conf.get("package", (self.home / self.conf["root"]).name)))
            except SystemExit:  # there is nothing to read. An older version may be from before there was any code.
                if not version:
                    raise
        stems = Counter(key.rpartition(".")[0] for key in self.modules)
        for key, module in self.modules.items():  # replay.py and replay.js can't both be called replay
            if stems[key.rpartition(".")[0]] > 1:
                module.setdefault("name", key.split("/")[-1])
        churn = changes_in_90_days(self.home, self.home / self.conf["root"], self.commit)
        for key, module in self.modules.items():
            module["churn"], module["district"] = churn[key], self.district_of(key)
        for place in self.gathered:
            for name in place["files"]:
                self.check(any(self.covers(name, key) for key in self.modules), f"district {place['id']}: there is no {name}")

    def check(self, fine, text):
        if not fine:
            self.problems.append(text)

    @staticmethod
    def covers(name: str, module_id: str) -> bool:
        """A file, a folder if it ends in a slash, or a pattern such as *.js, which stays within one folder."""
        if "*" in name:
            return name.count("/") == module_id.count("/") and fnmatch.fnmatchcase(module_id, name)
        return module_id == name or name.endswith("/") and module_id.startswith(name)

    def district_of(self, module_id: str) -> str:
        for place in self.gathered:
            if any(self.covers(name, module_id) for name in place["files"]):
                return place["id"]
        package = module_id.split("/")[0] if "/" in module_id else "(root)"
        for part in self.split.get(package, []):
            names, folders = set(part.get("words", [])), set(part.get("folders", []))
            path = Path(module_id)
            if not names | folders or names & set(path.stem.split("_")) or folders & set(path.parts[1:-1]):
                return f"{package}/{part['id']}"
        return package

    # ---- where things stand ----
    def bands(self, sizes: dict) -> list:
        """Squares and districts from south to north: as written down, then as they were in the last build, then as worked out here."""
        given, known = [dict(b) for b in self.conf.get("bands", [])], self.places.bands
        used = {m.get("in") or KINDS[m["kind"]].get("plaza") for m in self.landmarks}
        wanted = [name for name in PLAZAS if name in used or name == "arrivals" and self.conf.get("traffic")]
        placed = {d for b in given for side in ("west", "east") for d in b.get(side, [])}
        if known:
            rest = [b if "plaza" in b else {side: [d for d in b.get(side, []) if d not in placed] for side in ("west", "east")} for b in known]
            bands = given + [b for b in rest if ("plaza" not in b if given else b.get("plaza") in (None, *wanted)) and any(b.values())]
        else:
            new = sorted(set(sizes) - placed, key=lambda d: (-sizes[d], d))
            if given:  # a package nobody has given a place yet still gets ground
                return given + ([{"west": new[::2], "east": new[1::2]}] if new else [])
            bands = [{"west": new[i : i + 1], "east": new[i + 1 : i + 2]} for i in range(0, len(new), 2)]
        if not given:
            there = {b.get("plaza") for b in bands}
            if "square" in wanted and "square" not in there:
                bands.insert((len(bands) + 1) // 2, {"plaza": "square"})
            if "arrivals" in wanted and "arrivals" not in there:
                bands.insert(0, {"plaza": "arrivals"})
        self.add_districts(bands, sizes)
        return bands

    def add_districts(self, bands: list, sizes: dict) -> None:
        """Put districts that are new since the last build next to the rest of their borough, or at the north end."""
        ward = {d: b["id"] for b in self.conf.get("boroughs", []) for d in b.get("districts", [])}
        borough = (lambda d: ward.get(d)) if "boroughs" in self.conf else (lambda d: d.split("/")[0])
        placed = {d for b in bands for side in ("west", "east") for d in b.get(side, [])}
        for name in sorted(set(sizes) - placed, key=lambda d: (-sizes[d], d)):
            family = [(b[side], i) for b in bands for side in ("west", "east") for i, d in enumerate(b.get(side, [])) if borough(d) and borough(d) == borough(name)]
            if family:
                row, i = family[-1]
                row.insert(i + 1, name)
            elif bands and "plaza" not in bands[-1] and not bands[-1].get("east"):
                bands[-1]["east"] = [name]
            else:
                bands.append({"west": [name], "east": []})

    def label_of(self, name: str) -> str:
        named = {**self.conf.get("labels", {}), **{f"{pkg}/{p['id']}": p["label"] for pkg, parts in self.split.items() for p in parts}, **{p["id"]: p["label"] for p in self.gathered}}
        return named.get(name) or ("Entry points" if name == "(root)" else name.replace("_", " ").capitalize())

    def lay_out(self) -> None:
        """Place districts along the avenue, south to north, and buildings on their plots inside them."""
        modules, members, places = self.modules, defaultdict(list), self.places
        for key, module in modules.items():
            members[module["district"]].append(key)
        bands = self.bands({name: sum(modules[k]["lines"] for k in keys) for name, keys in members.items()})
        places.settle(bands)
        self.districts, self.plazas, z = [], [], -30.0  # z falls to the north; the shore is at 0
        for band in bands:
            if "plaza" in band:
                plaza = {**PLAZAS.get(band["plaza"], {"depth": 46, "name": band["plaza"]}), **band}
                z = places.start(f"plaza {band['plaza']}", z)
                self.plazas.append({"id": band["plaza"], "name": plaza["name"], "about": plaza.get("about", ""), "z0": z, "z1": round(z - plaza["depth"], 2)})
                z = self.plazas[-1]["z1"]
                continue
            if not any(members.get(name) for side in ("west", "east") for name in band.get(side, [])):
                continue  # its code is gone for now; its place is kept
            ends = []
            for side, sign in (("west", -1), ("east", 1)):
                at = z
                for name in band.get(side, []):
                    keys = sorted(members.get(name, []), key=lambda k: -modules[k]["lines"])
                    if not keys:
                        continue
                    lines = {k: modules[k]["lines"] for k in keys}
                    top = places.start(name, at)
                    places.assign(name, lines)
                    stands, at = places.build(name, lines, sign, top)
                    for key, spot in stands.items():
                        modules[key].update(spot)
                    x0, x1 = sorted((sign * AVENUE / 2, sign * (AVENUE / 2 + BLOCK)))
                    self.districts.append({"id": name, "label": self.label_of(name), "side": side,
                                           "x0": x0, "x1": x1, "z0": top, "z1": at, "modules": keys})
                    at -= 2
                ends.append(at)
            z = min(ends) - 2
        self.north = z

    def place_boroughs(self, landmarks: list) -> list:
        """Group districts and landmarks under the main components, and work out what ground each one covers."""
        ground, marks = {d["id"]: d for d in self.districts}, {m["id"]: m for m in landmarks}
        named = {d["id"]: d["label"] for d in self.districts}
        given = self.conf.get("boroughs")
        if given is None:  # a borough for each package
            packages = defaultdict(list)
            for name in ground:
                packages[name.split("/")[0]].append(name)
            given = [{"id": p, "name": named.get(p) or p.replace("_", " ").capitalize(), "districts": names} for p, names in packages.items()]
        else:  # code in a new place can come before anyone has said which borough it is in, as in a pull request
            for name in sorted(set(ground) - {d for b in given for d in b.get("districts", [])}):
                self.problems.append(f"district {name} is in no borough")
                given = [*given, {"id": f"district {name}", "name": named[name], "districts": [name]}]
        out, owner = [], {}
        for i, borough in enumerate(given):
            who = f"borough {borough['id']}"
            for kind, known in (("districts", ground), ("landmarks", marks)):
                for name in borough.get(kind, []):
                    self.check(name in known, f"{who}: there is no {kind[:-1]} called {name}")
                    self.check(name not in owner, f"{who}: {name} is already in {owner.get(name)}")
                    owner[name] = borough["id"]
            mine = [d for d in borough.get("districts", []) if d in ground]
            held = [m for d in mine for m in ground[d]["modules"]]
            uses = Counter(lib for m in held for lib in self.modules[m]["libs"])
            for lib in borough.get("uses", []):
                self.check(uses[lib], f"{who}: nothing in it imports {lib}")
            style = {"color": COLOURS[i % len(COLOURS)], "wall": WALLS[i % len(WALLS)], "roof": SHAPES[i % len(SHAPES)], **{k: borough[k] for k in ("color", "wall", "roof") if k in borough}}
            self.check(style["roof"] in SHAPES, f"{who}: a roof can be {', '.join(SHAPES)}, not {style['roof']}")
            for name in mine:
                ground[name].update(borough=borough["id"], color=style["color"], wall=style["wall"], shape=style["roof"])
            main = ", ".join(lib for lib, n in uses.most_common(2) if n * 3 >= len(held))
            out.append({"id": borough["id"], "name": borough["name"], "of": borough.get("of", f"mostly {main}" if main else ""), "about": borough.get("about", ""), **style,
                        "districts": mine, "landmarks": [m for m in borough.get("landmarks", []) if m in marks], "uses": uses.most_common(6), "areas": [], "signs": []})
        for borough in out:
            for side in ("west", "east"):
                row = [d for d in self.districts if d["side"] == side]
                spans = [d for d in row if d["id"] in borough["districts"]]
                if not spans:
                    continue
                between = [d["id"] for d in row if spans[0]["z0"] >= d["z0"] and d["z1"] >= spans[-1]["z1"] and d not in spans]
                self.check(not between, f"borough {borough['id']} is cut in two by {', '.join(between)}: put its districts next to each other in \"bands\"")
                borough["areas"].append([spans[0]["x0"], spans[-1]["z1"], spans[0]["x1"], spans[0]["z0"]])
        self.share_squares(out, marks, owner)
        for borough in out:
            for side in (-1, 1):
                starts = [z1 for x0, _, x1, z1 in borough["areas"] if z1 <= GATE and (x0 + x1) * side > 0]
                if starts:
                    borough["signs"].append([side, max(starts)])
        return out

    def share_squares(self, boroughs: list, marks: dict, owner: dict) -> None:
        """A square is shared by the boroughs whose landmarks stand on it, from west to east."""
        areas, reach = {b["id"]: b["areas"] for b in boroughs}, AVENUE / 2 + BLOCK
        gate = any(m["kind"] == "login" and m["id"] in owner for m in marks.values())
        for mark in marks.values():
            if mark["id"] in owner and mark["kind"] in ("entrance", "login"):
                areas[owner[mark["id"]]].append([-reach, SHORE if gate else GATE, reach, 0.0] if mark["kind"] == "entrance" else [-reach, GATE, reach, SHORE])
        for plaza in self.plazas:
            here = sorted((m["x"], owner[m["id"]]) for m in marks.values() if m["id"] in owner and plaza["z1"] < m["z"] < plaza["z0"])
            west = -reach
            for (x, name), after in zip(here, [*here[1:], None]):
                if after and after[1] == name:
                    continue
                east = reach if not after else 0.0 if x < 0 < after[0] else round((x + after[0]) / 2, 2)
                areas[name].append([west, plaza["z1"], east, plaza["z0"]])
                west = east

    def place_landmarks(self) -> list:
        plazas, out, taken = {p["id"]: p for p in self.plazas}, [], {}
        for mark in self.landmarks:
            kind = KINDS[mark["kind"]]
            if "fixed" in kind:
                (x, z), where = kind["fixed"], mark.get("title", kind["title"])
            else:
                plaza = plazas.get(mark.get("in", kind["plaza"]))
                if not plaza:
                    self.problems.append(f"landmark {mark['id']}: there is no square called {mark.get('in', kind['plaza'])}")
                    continue
                dx, dz = mark.get("at", kind["at"])
                x, z = dx, round((plaza["z0"] + plaza["z1"]) / 2 + dz, 2)
                where = plaza["name"] + (", west" if x < -20 else ", east" if x > 20 else "")
            self.check((x, z) not in taken, f"landmark {mark['id']} stands on {taken.get((x, z))}: give one of them another \"at\"")
            taken[x, z] = mark["id"]
            self.check_service(f"landmark {mark['id']}", mark)
            flip = -1 if x * kind.get("at", [0])[0] < 0 else 1  # levers stand on the avenue side
            near = {name: [round(x + kind[name][0] * (flip if name == "lever" else 1), 2), round(z + kind[name][1], 2)] for name in ("post", "stop", "counter", "lever") if name in kind}
            on_map = kind["map"] and {**kind["map"], **({"text": mark["map"]} if "map" in mark else {})}
            out.append({"id": mark["id"], "kind": mark["kind"], "model": kind["model"], "height": kind["height"], "x": x, "z": z, **near,
                        "title": mark.get("title", kind.get("title", "")), "of": mark["of"], "where": where, "map": on_map, "records": self.records(mark)})
        return out

    def records(self, mark):
        records = mark.get("records")
        if records:
            code = "".join(m["source"] for m in self.modules.values())
            for wanted in sorted({w for link in records["links"] for w in link}):
                text = records.get("written", "{}").replace("{}", wanted)
                self.check(text in code, f"records of {mark['id']}: {text} is not used in the code")
        return records and {"centre": records["centre"], "main": records.get("main", []), "links": records["links"]}

    def replay(self, story, ships):
        """The recorded run behind a story, if there is one. It is kept in a file of its own."""
        if not story.get("recording"):
            return None
        folder = HERE / "data" / self.id / "recording"
        if not (folder / "about.json").exists():
            print(f"story {story['id']} has not been recorded on this machine, so its replay is left out and its claims are not checked")
            return None
        found, problems = replay.build(folder, self.recording, story, ships, self.repo, self.conf["root"])
        self.problems += problems
        self.replays[story["id"]] = found
        return {"button": story.get("replay", "Replay a real run"), "file": f"replay-{story['id']}.json"}

    # ---- what people wrote, checked against the code ----
    def check_service(self, who: str, item: dict) -> None:
        if "service" in item:
            path = self.repo / item["file"]
            self.check(path.exists() and f"  {item['service']}:" in path.read_text().splitlines(), f"{who}: no service {item['service']} in {item['file']}")

    def resolve(self, ref):
        """Turn 'file::symbol', 'file::Type::method' or 'file#text' into a place in the code."""
        if not ref:
            return None
        joiner = "::" if "::" in ref.split("#")[0] else "#"
        name, found, what = ref.partition(joiner)
        if not found:
            return self.problems.append(f"{ref}: say where in the file, with ::name or #text")
        path = self.root / name if (self.root / name).exists() else self.repo / name
        if not path.is_file():
            return self.problems.append(f"{ref}: no such file")
        shown = path.relative_to(self.repo).as_posix()
        if joiner == "::":
            for fn in self.modules.get(name, {"fns": []})["fns"]:
                if what in (fn["n"], f"{fn.get('o')}::{fn['n']}"):
                    return {"module": name, "path": shown, "name": what, "a": fn["a"], "b": fn["b"]}
            return self.problems.append(f"{ref}: no such function or class")
        for number, line in enumerate(path.read_text().splitlines(), 1):
            if what in line:
                at = {"module": name if name in self.modules else None, "path": shown, "name": what, "a": max(1, number - 3), "b": number + 8}
                if not at["module"]:
                    at["file"] = shown.replace("/", "__") + ".txt"
                    self.extra[at["file"]] = path
                return at
        return self.problems.append(f"{ref}: text not found")

    def answers(self, lines) -> list:
        return [{"q": q, "a": a, "code": self.resolve(ref)} for q, a, ref in lines]

    def person(self, who: str, about: dict) -> dict:
        """What somebody says about their job, and whom they work with directly. Those named must exist."""
        links = []
        for name, why, ref in about.get("with", []):
            kind = next((k for k, known in (("module", self.modules), ("cast", self.people), ("borough", self.wards)) if name in known), None)
            self.check(kind, f"{who} works with {name}, but there is nobody called that")
            self.check(kind != "borough" or name in self.led, f"{who} works with borough {name}, but nobody leads it: name the keeper of one of its landmarks in \"heart\"")
            if kind and (kind != "borough" or name in self.led):
                links.append({"kind": kind, "id": name, "why": why, "code": self.resolve(ref)})
        return {"talk": self.answers(about.get("talk", [])), "with": links}

    def build(self) -> dict:
        self.extra, self.replays = {}, {}
        self.lay_out()
        landmarks = self.place_landmarks()
        by_id = {m["id"]: m for m in landmarks}
        berths = self.conf.get("ships", [])
        self.check(len(berths) <= len(BERTHS), f"there are berths for {len(BERTHS)} ships, not {len(berths)}")
        ships = [{"name": name, "x": x} for name, x in zip(berths, BERTHS if len(berths) != 2 else BERTHS[1:3])]
        ship_at = {s["name"]: s["x"] for s in ships}

        boroughs, given = self.place_boroughs(landmarks), {b["id"]: b for b in self.conf.get("boroughs", [])}
        self.wards = {b["id"] for b in boroughs}
        keepers = {m["id"] for m in self.landmarks if "keeper" in m}
        self.led = {b["id"] for b in boroughs if b["signs"] or given.get(b["id"], {}).get("heart") in keepers & set(b["landmarks"])}
        # Only those who are here: in another version of the code, somebody's module can be missing, and nobody can work with them then.
        self.people = {m["id"] for m in self.landmarks if "keeper" in m and m["id"] in by_id} | {p["id"] for p in self.conf.get("people", []) if p["at"] in self.modules}
        libraries = Counter(lib for m in self.modules.values() for lib in m["libs"])
        for name, (_, ref) in self.jobs.items():
            self.check(name in self.modules, f"jobs.json: no module {name}")
        jobs = {name: {"a": a, "code": self.resolve(ref)} for name, (a, ref) in self.jobs.items()}

        cast, ward_of = [], {name: b for b in boroughs for name in b["landmarks"]}
        for mark in self.landmarks:
            if "keeper" in mark and mark["id"] in by_id:
                at, ward, who = by_id[mark["id"]], ward_of.get(mark["id"]), f"landmark {mark['id']}"
                for lib in mark.get("uses", []):
                    self.check(libraries[lib], f"{who}: nothing imports {lib}")
                self.check(mark.get("with") or mark.get("uses"), f"{who}: say who {mark['keeper']} works with, in \"with\" or \"uses\"")
                leads = given.get(ward and ward["id"], {}).get("heart") == mark["id"]
                cast.append({"id": mark["id"], "name": mark["keeper"], "of": mark["of"], "role": at["model"], "at": at["post"], "borough": ward and ward["id"], "leads": leads,
                             "serves": mark.get("uses", []), **self.person(who, mark)})
        for borough in boroughs:
            about = given.get(borough["id"], {})
            if any(c["borough"] == borough["id"] and c["leads"] for c in cast) or not borough["signs"]:
                self.check(not about.get("heart") or about["heart"] in self.people, f"borough {borough['id']}: nobody keeps {about.get('heart')}")
                continue
            lead, (side, z) = about.get("lead", {}), borough["signs"][0]
            cast.append({"id": f"lead {borough['id']}", "name": lead.get("name", "Borough lead"), "of": borough["of"] or borough["name"], "role": "lead", "at": [side * (AVENUE / 2 - 1.6), round(z - 2.4, 2)],
                         "borough": borough["id"], "leads": True, "serves": [], **self.person(f"the lead of {borough['id']}", lead)})
        for person in self.conf.get("people", []):
            module = self.modules.get(person["at"])
            if not module:
                self.problems.append(f"{person['id']}: no module {person['at']}")
                continue
            spot = [round(module["x"] - 3, 2), round(module["z"] + module["d"] / 2 + 1.1, 2)]
            cast.append({"id": person["id"], "name": person["name"], "of": person["of"], "role": person.get("role", "foreman"), "at": spot, "module": person["at"],
                         "borough": next(d.get("borough") for d in self.districts if d["id"] == module["district"]), "leads": False, "serves": [], **self.person(person["id"], person)})

        def known_place(at):
            return at in self.modules or (at[0] == "@" and at[1:] in by_id)

        stories = []
        for story in self.stories:
            who, stops = f"story {story['id']}", []
            source = "".join(self.modules[name]["source"] for name in story.get("stages_in", []) if name in self.modules)
            for stop in story["stops"]:
                if isinstance(stop.get("out"), str):
                    stop["out"] = [stop["out"]]
                self.check(known_place(stop["at"]), f"{who}: no place {stop['at']}")
                for name in stop.get("out", []):
                    self.check(name in ship_at, f"{who}: no ship {name}")
                if source and stop["stage"] not in story.get("stages_ours", []):
                    self.check(f'"{stop["stage"]}"' in source, f"{who}: the code no longer reports stage {stop['stage']}")
                stops.append({**{k: v for k, v in stop.items() if k not in ("seen", "tour", "asked")}, "code": self.resolve(stop.get("code"))})
            stories.append({**{k: story[k] for k in ("id", "button")}, "guide": {**story["guide"], **self.person(who, story["guide"])}, "stops": stops, "replay": self.replay(story, set(ship_at))})

        levers = []
        for lever in self.levers:
            who, place = f"lever {lever['id']}", lever["place"]
            self.check_service(who, lever)
            for at in lever.get("blocks", []):
                self.check(known_place(at), f"{who}: no place {at}")
            if place in by_id:
                spot, where = by_id[place]["lever"], by_id[place]["where"]
            elif place in self.modules:
                module, side = self.modules[place], 1 if self.modules[place]["x"] > 0 else -1
                spot = [round(module["x"] - side * (module["w"] / 2 + 0.5), 2), round(module["z"] + module["d"] / 2 + 2.6, 2)]
                where = next(d["label"] for d in self.districts if d["id"] == module["district"])
            elif place.removeprefix("ship:") in ship_at:
                x = ship_at[place.removeprefix("ship:")]
                spot, where = [round(x - math.copysign(3.9, x), 2), -4.2], "The quay"
            else:
                self.problems.append(f"{who}: no place {place}")
                continue
            levers.append({"plural": False, "blocks": [], **{k: v for k, v in lever.items() if k not in ("service", "file")},
                           "at": lever.get("at", spot), "where": where, "facts": self.answers(lever.get("facts", []))})

        traffic = self.conf.get("traffic")
        if traffic:
            ids = {lever["id"] for lever in levers}
            for wanted in [*traffic["roles"].values(), *(step["needs"] for step in traffic.get("steps", []))]:
                self.check(wanted in ids, f"traffic: no lever {wanted}")
            self.check(traffic.get("workshop") is None or traffic["workshop"] in self.modules, f"traffic: no module {traffic.get('workshop')}")
            crew = {role: {**about, **self.person(f"traffic: {role}", about)} for role, about in traffic.get("crew", {}).items()}
            traffic = {**traffic, "crew": crew}
        for guard in self.conf.get("guards", []):  # a claim that holds only while this text is absent
            found = [key for key, m in self.modules.items() if key == guard.get("in", key) and guard["absent"] in m["source"]]
            self.check(not found, f"{', '.join(found)} now has \"{guard['absent']}\": {guard['because']}")

        for name, job in jobs.items():
            if name in self.modules:
                self.modules[name]["job"] = job
        introduce.apply(self.modules, introduce.kept(HERE / "data" / self.id))
        keep = ("name", "district", "lines", "doc", "job", "says", "fns", "out", "in", "uses", "took", "libs", "exported", "churn", "tests", "x", "z", "w", "d", "h")
        return {
            "id": self.id, "title": self.conf["title"], "invite": self.conf.get("invite", ""), "sounds": self.conf.get("sounds", {}),
            "commit": git(self.home, "rev-parse", "--short", self.commit), "edited": not self.version and bool(git(self.repo, "status", "--porcelain", "--", self.conf["root"])), "root": self.conf["root"], "north": round(self.north, 1), "avenue": AVENUE,
            "boroughs": boroughs, "districts": self.districts, "plazas": self.plazas, "landmarks": landmarks, "ships": ships, "cast": cast,
            "levers": levers, "stories": stories, "traffic": traffic,
            "modules": {k: {f: m[f] for f in keep if f in m} for k, m in self.modules.items()},
        }


def give_words(city: str, lines: bool, voices: bool) -> None:
    """Have the lines written that are missing, and record what has no recording. Each is a program of its own that keeps what it has done when it is stopped."""
    if lines:
        print("\nWhat people say:", flush=True)
        if subprocess.run([sys.executable, str(HERE / "introduce.py"), city]).returncode:
            print("The city is ready. Those without a line say what the code shows, and the next build tries again.", flush=True)
    if voices:
        print("\nTheir voices:", flush=True)
        if lacking := [name for name in ("uv", "node", "ffmpeg") if not shutil.which(name)]:
            print(f"Not recorded, because {' and '.join(lacking)} can't be found.", flush=True)
        elif subprocess.run(["uv", "run", str(HERE / "speak.py"), city]).returncode:
            print("The city is ready. Those without a recording are silent, and the next build tries again.", flush=True)
    if lines:
        print("\nWhat the elders remember:", flush=True)
        if subprocess.run([sys.executable, str(HERE / "elder.py"), city, "--weekly", *([] if voices else ["--silent"])]).returncode:
            print("The city is ready. The elders tell what they told before, if anything, and the next build tries again.", flush=True)


def main() -> None:
    args, without = [a for a in sys.argv[1:] if not a.startswith("--")], {a for a in sys.argv[1:] if a.startswith("--")}
    if len(args) != 1 or without - {"--no-lines", "--no-voices"}:
        sys.exit(__doc__)
    folder = Path(args[0]).resolve()
    fetch_parsers(folder)
    city = City(folder)
    world = city.build()
    if city.problems:
        sys.exit(f"{city.id} no longer matches its code:\n  " + "\n  ".join(city.problems))
    out = HERE / "data" / city.id
    shutil.rmtree(out / "src", ignore_errors=True)  # only ever written below
    (out / "src").mkdir(parents=True)
    for key, module in city.modules.items():
        (out / "src" / (key.replace("/", "__") + ".txt")).write_text(module["source"], encoding="utf-8")
    for name, path in city.extra.items():
        (out / "src" / name).write_text(path.read_text(), encoding="utf-8")
    for name, found in city.replays.items():
        (out / f"replay-{name}.json").write_text(json.dumps(found, separators=(",", ":")))
    (out / "world.json").write_text(json.dumps(world, separators=(",", ":")))
    (out / "repo.json").write_text(json.dumps({"path": str(city.repo), "project": str(folder)}))  # where serve.py sends Claude to look, and what it gives compare.py
    kept = json.dumps(city.places.saved(), indent=1) + "\n"
    where = folder / "places.json"
    if not where.exists() or where.read_text() != kept:
        where.write_text(kept)
    index = HERE / "data" / "cities.json"
    cities = json.loads(index.read_text()) if index.exists() else []
    entry = {"id": city.id, "title": world["title"]}
    if city.id in [c["id"] for c in cities]:
        cities = [entry if c["id"] == city.id else c for c in cities]
    else:
        cities.append(entry)
    index.write_text(json.dumps(cities, indent=1))

    modules = city.modules
    unused = [k for k, m in modules.items() if not m["in"] and not m.get("exported")]
    print(f"{len(modules)} modules, {sum(len(m['fns']) for m in modules.values())} functions and classes, "
          f"{sum(len(m['out']) for m in modules.values())} imports, {len(city.districts)} districts, avenue {-city.north:.0f} m, commit {world['commit'] or 'none'}")
    print(f"{sum(not m['tests'] for m in modules.values())} with no test importing them, {len(unused)} imported by nothing in the package")
    if city.places.resized:
        print("units are sized in a new way, so all were placed again in the same districts")
    if city.places.reordered:
        print("the order of the districts has changed, so they were placed again")
    if city.places.pushed:
        print(f"moved north to make room, each in one piece: {', '.join(city.places.pushed)}")
    for b in world["boroughs"]:
        print(f"  {b['name']} ({b['of'] or 'no main library'}): {', '.join(b['districts'] + b['landmarks'])}")
    for d in city.districts:
        print(f"  {d['id']:24}{len(d['modules']):4}  {d['side']}  z {d['z0']:.0f} to {d['z1']:.0f}", flush=True)
    try:
        give_words(city.id, "--no-lines" not in without, "--no-voices" not in without)
    except KeyboardInterrupt:
        sys.exit("Stopped. The city is ready, and the next build goes on from here.")


if __name__ == "__main__":
    main()
