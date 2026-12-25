"""Read a codebase and write the world its city is built from.

    python3 extract.py projects/code_worlds

Everything measurable comes from the code: which buildings exist, their size, their
workbenches (functions), who imports whom, recent changes and tests. The project folder
holds what a person wrote. README.md describes its files. Lines in them can point at code,
and this script stops if that code is gone.

Output goes to data/<project>/ (not committed): world.json, and src/ with a copy of each
module so the page can show it. data/cities.json lists the cities built so far.
"""

import importlib
import json
import math
import shutil
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).parent
KINDS = json.loads((HERE / "kinds.json").read_text())
READERS = {"python": "read_python", "rust": "read_rust"}  # loaded when a city needs one: some want a parser installed

AVENUE = 14  # width of the central street, metres
BLOCK = 104  # how far a district reaches from the avenue
STREET = 6.5  # between rows of buildings
GAP = 1.6  # between neighbours
BERTHS = [-31.5, -16.5, 16.5, 31.5]  # where ships can lie
PLAZAS = {"arrivals": {"depth": 46, "name": "Arrivals square"}, "square": {"depth": 66, "name": "Archive square"}}
ROOFS = ["#0a377d", "#1b7f93", "#3f5f92", "#5b769f"]


def git(repo: Path, *args) -> str:
    done = subprocess.run(["git", *args], capture_output=True, text=True, cwd=repo)
    return done.stdout.strip() if done.returncode == 0 else ""


def changes_in_90_days(repo: Path, root: Path) -> Counter:
    log = git(repo, "log", "--since=90.days", "--name-only", "--relative", "--pretty=format:", "--", str(root.relative_to(repo)))
    prefix = "" if root == repo else root.relative_to(repo).as_posix() + "/"
    top = git(repo, "rev-parse", "--show-prefix")  # the repo folder may sit inside a larger repository
    return Counter(line.removeprefix(top).removeprefix(prefix) for line in log.splitlines())


def footprint(lines: int) -> tuple[float, float]:
    side = min(15.0, 4.6 + 0.155 * math.sqrt(lines))
    return round(side, 2), round(side * 0.86, 2)


class City:
    def __init__(self, folder: Path):
        def part(name, empty):
            path = folder / name
            return json.loads(path.read_text()) if path.exists() else empty

        self.id = folder.name
        self.conf = part("city.json", None)
        if self.conf is None:
            sys.exit(f"{folder} has no city.json")
        self.levers, self.stories = part("levers.json", []), part("stories.json", [])
        self.repo = (folder / Path(self.conf["repo"]).expanduser()).resolve()
        self.root = self.repo / self.conf["root"]
        if not self.root.is_dir():
            sys.exit(f"{self.root} is not a folder")
        self.split = self.conf.get("split", {})
        self.landmarks = [dict(m) for m in self.conf.get("landmarks", [])]
        if not any(m["kind"] == "entrance" for m in self.landmarks):
            self.landmarks.insert(0, {"id": "entrance", "kind": "entrance", "of": "where requests arrive"})
        self.problems = []
        tests = self.repo / self.conf["tests"] if "tests" in self.conf else None
        reader = importlib.import_module(READERS[self.conf.get("language", "python")])
        self.modules = reader.read(self.root, tests, self.conf.get("package", self.root.name))
        churn = changes_in_90_days(self.repo, self.root)
        for key, module in self.modules.items():
            module["churn"], module["district"] = churn[key], self.district_of(key)

    def check(self, fine, text):
        if not fine:
            self.problems.append(text)

    def district_of(self, module_id: str) -> str:
        package = module_id.split("/")[0] if "/" in module_id else "(root)"
        for part in self.split.get(package, []):
            names, folders = set(part.get("words", [])), set(part.get("folders", []))
            path = Path(module_id)
            if not names | folders or names & set(path.stem.split("_")) or folders & set(path.parts[1:-1]):
                return f"{package}/{part['id']}"
        return package

    # ---- where things stand ----
    def bands(self, sizes: dict) -> list:
        """Squares and districts from south to north, as written down or worked out here."""
        bands = [dict(b) for b in self.conf.get("bands", [])]
        placed = {d for b in bands for side in ("west", "east") for d in b.get(side, [])}
        new = sorted(set(sizes) - placed, key=lambda d: -sizes[d])
        if bands:
            if new:  # a package nobody has given a place yet still gets ground
                bands.append({"west": new[::2], "east": new[1::2]})
            return bands
        rows = [{"west": new[i : i + 1], "east": new[i + 1 : i + 2]} for i in range(0, len(new), 2)]
        used = {m.get("in") or KINDS[m["kind"]].get("plaza") for m in self.landmarks}
        first = [{"plaza": "arrivals"}] if "arrivals" in used or self.conf.get("traffic") else []
        middle = [{"plaza": "square"}] if "square" in used else []
        half = (len(rows) + 1) // 2
        return [*first, *rows[:half], *middle, *rows[half:]]

    def lay_out(self) -> None:
        """Place districts along the avenue, south to north, and buildings in rows inside them."""
        modules, members = self.modules, defaultdict(list)
        for key, module in modules.items():
            members[module["district"]].append(key)
        named = {**self.conf.get("labels", {}), **{f"{pkg}/{p['id']}": p["label"] for pkg, parts in self.split.items() for p in parts}}
        weight = Counter()
        for name, keys in members.items():
            weight[name.split("/")[0]] += sum(modules[k]["lines"] for k in keys)
        roofs = self.conf.get("roofs") or {name: ROOFS[min(i, 3)] for i, (name, _) in enumerate(weight.most_common(7))}
        self.districts, self.plazas, z = [], [], -30.0  # z falls to the north; the shore is at 0
        for band in self.bands({name: sum(modules[k]["lines"] for k in keys) for name, keys in members.items()}):
            if "plaza" in band:
                plaza = {**PLAZAS.get(band["plaza"], {"depth": 46, "name": band["plaza"]}), **band}
                self.plazas.append({"id": band["plaza"], "name": plaza["name"], "about": plaza.get("about", ""), "z0": z, "z1": z - plaza["depth"]})
                z -= plaza["depth"]
                continue
            ends = []
            for side, sign in (("west", -1), ("east", 1)):
                at = z
                for name in band.get(side, []):
                    keys = sorted(members.get(name, []), key=lambda k: -modules[k]["lines"])
                    if not keys:
                        continue
                    top, row, x = at, [], 0.0
                    rows = []
                    for key in keys:
                        w, _ = footprint(modules[key]["lines"])
                        if row and x + w > BLOCK - 4:
                            rows.append(row)
                            row, x = [], 0.0
                        row.append((key, x))
                        x += w + GAP
                    rows.append(row)
                    cursor = at - 2
                    for row in rows:
                        depth = max(footprint(modules[k]["lines"])[1] for k, _ in row)
                        front = cursor - STREET  # doors line up on the street
                        for key, offset in row:
                            w, d = footprint(modules[key]["lines"])
                            modules[key].update(
                                x=round(sign * (AVENUE / 2 + 3 + offset + w / 2), 2), z=round(front - d / 2, 2), w=w, d=d,
                                h=round(min(17.0, 3.9 + modules[key]["lines"] / 290), 2),
                            )
                        cursor = front - depth
                    at = cursor - 3
                    x0, x1 = sorted((sign * AVENUE / 2, sign * (AVENUE / 2 + BLOCK)))
                    label = named.get(name) or ("Entry points" if name == "(root)" else name.replace("_", " ").capitalize())
                    self.districts.append({"id": name, "label": label, "roof": roofs.get(name.split("/")[0], "#48617f"), "side": side,
                                           "x0": x0, "x1": x1, "z0": round(top, 2), "z1": round(at, 2), "modules": keys})
                    at -= 2
                ends.append(at)
            z = min(ends) - 2
        self.north = z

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

    def build(self) -> dict:
        self.extra = {}
        self.lay_out()
        landmarks = self.place_landmarks()
        by_id = {m["id"]: m for m in landmarks}
        berths = self.conf.get("ships", [])
        self.check(len(berths) <= len(BERTHS), f"there are berths for {len(BERTHS)} ships, not {len(berths)}")
        ships = [{"name": name, "x": x} for name, x in zip(berths, BERTHS if len(berths) != 2 else BERTHS[1:3])]
        ship_at = {s["name"]: s["x"] for s in ships}

        cast = []
        for mark in self.landmarks:
            if "keeper" in mark and mark["id"] in by_id:
                at = by_id[mark["id"]]
                cast.append({"id": mark["id"], "name": mark["keeper"], "of": mark["of"], "role": at["model"], "at": at["post"], "talk": self.answers(mark.get("talk", []))})
        for person in self.conf.get("people", []):
            module = self.modules.get(person["at"])
            if not module:
                self.problems.append(f"{person['id']}: no module {person['at']}")
                continue
            spot = [round(module["x"] - 3, 2), round(module["z"] + module["d"] / 2 + 1.1, 2)]
            cast.append({"id": person["id"], "name": person["name"], "of": person["of"], "role": person.get("role", "foreman"), "at": spot, "talk": self.answers(person.get("talk", []))})

        def known_place(at):
            return at in self.modules or (at[0] == "@" and at[1:] in by_id)

        stories = []
        for story in self.stories:
            who, stops = f"story {story['id']}", []
            source = "".join(self.modules[name]["source"] for name in story.get("stages_in", []) if name in self.modules)
            for stop in story["stops"]:
                self.check(known_place(stop["at"]), f"{who}: no place {stop['at']}")
                self.check("out" not in stop or stop["out"] in ship_at, f"{who}: no ship {stop.get('out')}")
                if source and stop["stage"] not in story.get("stages_ours", []):
                    self.check(f'"{stop["stage"]}"' in source, f"{who}: the code no longer reports stage {stop['stage']}")
                stops.append({**stop, "code": self.resolve(stop.get("code"))})
            stories.append({**{k: story[k] for k in ("id", "button", "guide")}, "stops": stops})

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
        for guard in self.conf.get("guards", []):  # a claim that holds only while this text is absent
            found = [key for key, m in self.modules.items() if key == guard.get("in", key) and guard["absent"] in m["source"]]
            self.check(not found, f"{', '.join(found)} now has \"{guard['absent']}\": {guard['because']}")

        if self.problems:
            sys.exit(f"{self.id} no longer matches its code:\n  " + "\n  ".join(self.problems))
        keep = ("name", "district", "lines", "doc", "fns", "out", "in", "exported", "churn", "tests", "x", "z", "w", "d", "h")
        return {
            "id": self.id, "title": self.conf["title"], "invite": self.conf.get("invite", ""),
            "commit": git(self.repo, "rev-parse", "--short", "HEAD"), "edited": bool(git(self.repo, "status", "--porcelain", "--", self.conf["root"])), "root": self.conf["root"], "north": round(self.north, 1), "avenue": AVENUE,
            "districts": self.districts, "plazas": self.plazas, "landmarks": landmarks, "ships": ships, "cast": cast,
            "levers": levers, "stories": stories, "traffic": traffic,
            "modules": {k: {f: m[f] for f in keep if f in m} for k, m in self.modules.items()},
        }


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    city = City(Path(sys.argv[1]).resolve())
    world = city.build()
    out = HERE / "data" / city.id
    shutil.rmtree(out / "src", ignore_errors=True)  # only ever written below
    (out / "src").mkdir(parents=True)
    for key, module in city.modules.items():
        (out / "src" / (key.replace("/", "__") + ".txt")).write_text(module["source"], encoding="utf-8")
    for name, path in city.extra.items():
        (out / "src" / name).write_text(path.read_text(), encoding="utf-8")
    (out / "world.json").write_text(json.dumps(world, separators=(",", ":")))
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
    for d in city.districts:
        print(f"  {d['id']:24}{len(d['modules']):4}  {d['side']}  z {d['z0']:.0f} to {d['z1']:.0f}")


if __name__ == "__main__":
    main()
