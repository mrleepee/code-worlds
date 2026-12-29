"""Draw a change that nobody has made yet: Claude's plan for it, laid over the city as it is today.

    python3 plan.py projects/code_worlds plan-20260102-150405

serve.py runs this when Claude has made a plan, and again each time the plan is opened, because the code may have moved on.
The plan is in data/<project>/plans/<id>.json, as Claude gave it (SCHEMA says how) with what was asked for.

What Claude proposes is one thing and what the code says is another, and the page keeps them apart. The plan says which files
and functions to touch and why. Everything else is worked out here from the code: whether those files and functions are there, which routes
lead to something that is to change, and who relies on it. Where the plan and the code disagree, the code wins and the plan's
reader is told. Nothing in the repository is written to.

Output goes to data/<project>/changes/<id>/ (not committed), laid out like the city of a pull request, with the plan under "plan" in "change".
"""

import importlib
import json
import re
import shutil
import sys
import tempfile
from collections import Counter
from pathlib import Path, PurePosixPath

from compare import Difference, left_out, name_of, safe, values
from extract import HERE, READERS, SUFFIXES, City, fetch_parsers, language_of

LONGEST = 5000  # lines a new building can be guessed to have
GUESS = 120  # lines, if the plan doesn't say


def listed(what: dict, needed: list) -> dict:
    return {"type": "array", "items": {"type": "object", "properties": what, "required": needed, "additionalProperties": False}}


TEXT, KIND = {"type": "string"}, {"type": "string", "enum": ["new", "changed", "removed"]}
SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["title", "summary", "files", "routes", "questions"],
    "properties": {
        "title": {**TEXT, "description": "What the change does, in at most eight words"},
        "summary": {**TEXT, "description": "What will be different and how, in two to five plain sentences"},
        "files": {
            **listed({
                "path": {**TEXT, "description": "From the working directory, such as shop/pay.py"},
                "change": KIND,
                "why": {**TEXT, "description": "What this file will do, or do differently, in one or two sentences"},
                "lines": {"type": "integer", "description": "For a new file, about how many lines it will have"},
                "functions": listed({"name": {**TEXT, "description": "As in the code, with its class in front for a method: Order.total. Functions and classes only, or a constant that is there today and would change. Say what a new constant is in the file's why"}, "change": KIND, "why": TEXT}, ["name", "change", "why"]),
            }, ["path", "change", "why", "functions"]),
            "description": "Every file that has to be written, altered or deleted, tests and documents too",
        },
        "routes": {**listed({"from": {**TEXT, "description": "The file that uses the other"}, "to": {**TEXT, "description": "The file that is used"}, "change": KIND, "why": TEXT}, ["from", "to", "change", "why"]),
                   "description": "Files that start (new) or stop (removed) importing or calling another, or go on but ask in a different way (changed)"},
        "questions": {**listed({"question": TEXT, "assumed": {**TEXT, "description": "What this plan takes for granted until it is answered"}, "options": {"type": "array", "items": TEXT, "description": "Two to four short answers"}}, ["question", "assumed", "options"]),
                      "description": "Only what is for the person to decide, and would alter the plan"},
    },
}


class Plan(Difference):
    """What a plan makes of every building, function and route in a city. The modules of the city stay as they are in the code; new ones are added to them.

    `mended` says where the plan and the code disagreed. Routes and people with "found" come from the code, not from the plan."""

    def __init__(self, city: City, plan: dict):
        self.city, self.plan, self.mended = city, plan, []
        self.before = self.after = city.modules
        self.root = city.conf["root"].strip("/").removeprefix("./")
        self.modules, self.elsewhere, self.reset, self.unread, self.unsure = {}, [], {}, frozenset(), {}
        self.read_files()
        self.fns = {(key, i): "same" for key, m in city.modules.items() for i in range(len(m["fns"]))}
        self.top = dict.fromkeys(city.modules, "same")
        for key, module in self.modules.items():
            if module["status"] != "changed":
                self.top[key] = module["status"]
                self.fns.update({(key, i): module["status"] for i in range(len(city.modules[key]["fns"]))})
            elif not module["fns"]:
                self.top[key] = "changed"
            for fn in module["fns"]:
                if "i" in fn:
                    self.fns[key, fn["i"]] = fn["status"]
        self.routes = self.find_routes()
        self.touched = self.find_touched()

    # ---- the names in the plan, looked up in the code ----
    def path(self, given: str) -> str | None:
        """A path from the repository, or None if it leads out of it."""
        given = given.strip().removeprefix(self.city.repo.as_posix() + "/")
        path = PurePosixPath(given).as_posix()
        return path if given and safe(path) else None

    def key(self, path: str) -> str | None:
        """What the city calls a file, or None if it is outside the part it is drawn from."""
        if self.root in ("", "."):
            return path
        return path.removeprefix(f"{self.root}/") if path.startswith(f"{self.root}/") else None

    def drawable(self, key: str) -> bool:
        """Whether a file that isn't there yet would get a building."""
        parts, language = PurePosixPath(key).parts, SUFFIXES.get(PurePosixPath(key).suffix)
        if language not in self.city.languages or parts[-1] == "__init__.py" or parts[-1].endswith(".min.js"):
            return False
        return not set(parts[:-1]) & importlib.import_module(READERS[language]).SKIP and not any(part.startswith(".") for part in parts)

    def read_files(self) -> None:
        for file in self.plan["files"]:
            path = self.path(file["path"])
            if not path:
                self.mended.append(f"{file['path']} is not a path in the repository, so it is left out.")
                continue
            key, status = self.key(path), {"removed": "gone"}.get(file["change"], file["change"])
            there = (self.city.repo / path).is_file()
            if status == "new" and there:
                status = "changed"
                self.mended.append(f"The plan calls {path} new, but it is there already, so it is shown as changed.")
            if status != "new" and not there:
                self.mended.append(f"The plan {'changes' if status == 'changed' else 'removes'} {path}, but there is no such file, so it is left out.")
                continue
            if key in self.modules or path in [f["path"] for f in self.elsewhere]:
                self.mended.append(f"The plan has {path} twice. Only the first is shown.")
            elif key in self.city.modules:
                self.modules[key] = {"status": status, "why": file["why"], "fns": self.functions(key, file, path) if status == "changed" else []}
            elif status == "new" and key and self.drawable(key):
                self.build_new(key, path, file)
            else:
                about = left_out(path, key, self.city)
                if about["why"] == "large" and status == "new":  # left_out says that of whatever isn't there
                    about["why"] = "passes" if path.endswith("__init__.py") else "skipped"
                self.elsewhere.append({"path": path, "status": status, "said": file["why"], **about})

    def functions(self, key: str, file: dict, path: str) -> list[dict]:
        """What the plan does to the functions of a building that is there. New ones are added at the end, so the others keep their places."""
        out, fns, seen = [], self.city.modules[key]["fns"], set()
        for given in file["functions"]:
            name, status = re.sub(r"\(.*", "", given["name"]).strip().replace("::", ".").replace("#", "."), {"removed": "gone"}.get(given["change"], given["change"])
            same = [i for i, f in enumerate(fns) if name_of(f) == name] or [i for i, f in enumerate(fns) if f["n"] == name]
            if name in seen or not name:
                continue
            seen.add(name)
            if same:
                if status == "new":
                    status = "changed"
                    self.mended.append(f"The plan calls {name} in {path} new, but it is there already, so it is shown as changed.")
                if len(same) > 1 and name_of(fns[same[0]]) != name:
                    self.mended.append(f"There is more than one {name} in {path}. The first is shown.")
                out.append({"i": same[0], "status": status, "why": given["why"]})
            elif status == "new":
                fns.append(planned_function(name, given["why"]))
                out.append({"i": len(fns) - 1, "status": "new", "why": given["why"]})
            elif name in values(self.city.modules[key], language_of(key)):  # a constant. Those who use it can be found too
                self.reset.setdefault(key, set()).add(name)
                out.append({"name": name, "status": status, "why": given["why"]})
            else:  # it may be part of a function, so what the plan says about it is kept
                self.mended.append(f"There is no function or class called {name} in {path}. What the plan says about it is kept.")
                out.append({"name": name, "status": status, "why": given["why"]})
        return out

    def build_new(self, key: str, path: str, file: dict) -> None:
        """A building for a file that nobody has written. Its size is Claude's guess, and what can be read in it is the plan."""
        lines = min(LONGEST, max(10, file.get("lines") or GUESS))
        text, fns = [f"{path} is not there yet. This is what the plan says about it.", "", file["why"], ""], []
        for given in file["functions"]:
            name = re.sub(r"\(.*", "", given["name"]).strip().replace("::", ".")
            if name and given["change"] != "removed" and name not in [name_of(f) for f in fns]:
                fns.append({**planned_function(name, given["why"]), "a": len(text) + 1, "b": len(text) + 2})
                text += [name, f"    {given['why']}", ""]
        self.city.modules[key] = {"source": "\n".join(text), "lines": lines, "doc": file["why"], "fns": fns, "in": [], "out": [], "uses": [], "took": {}, "libs": [],
                                  "exported": True, "tests": 0, "churn": 0, "district": self.city.district_of(key)}
        stem = key.rpartition(".")[0]
        if any(other.rpartition(".")[0] == stem for other in self.city.modules if other != key):  # as City does for replay.py and replay.js
            self.city.modules[key]["name"] = key.split("/")[-1]
        self.modules[key] = {"status": "new", "why": file["why"], "fns": []}

    # ---- routes ----
    def find_routes(self) -> list[dict]:
        out, modules = {}, self.city.modules
        for given in self.plan["routes"]:
            ends, status = [self.path(given[side]) for side in ("from", "to")], {"removed": "gone"}.get(given["change"], given["change"])
            a, b = (path and self.key(path) for path in ends)
            if a not in modules or b not in modules:
                names = [path for path, key in zip((given["from"], given["to"]), (a, b)) if key not in modules]
                self.mended.append(f"The route from {given['from']} to {given['to']} can't be drawn, because the city has no building for {' or '.join(names)}.")
                continue
            if a == b or (a, b) in out:
                continue
            there = b in modules[a]["out"]
            if status == "gone" and not there:
                self.mended.append(f"The plan stops {given['from']} using {given['to']}, but the code doesn't show that it does.")
                continue
            if status != "gone" and (status == "changed") != there:
                status = "changed" if there else "new"
                self.mended.append(f"The plan calls the route from {given['from']} to {given['to']} {given['change']}, but {'it is there already' if there else 'there is none today'}, so it is shown as {status}.")
            out[a, b] = {"from": a, "to": b, "status": status, "why": given["why"], "answers": []}
            if status != "changed" and a not in self.modules:  # it can't start or stop using something with the same code
                self.modules[a] = {"status": "changed", "why": given["why"], "fns": [], "found": True}
                self.top[a] = "changed"
                self.mended.append(f"{given['from']} {'starts' if status == 'new' else 'stops'} using {given['to']}, so it has to change, though the plan doesn't list it.")
        altered = self.acts_differently() | {who for who, status in self.fns.items() if status == "gone"}
        for a, module in modules.items():
            for b in module["out"]:
                gone = [key for key in (a, b) if self.modules.get(key, {}).get("status") == "gone"]
                if gone:
                    out.setdefault((a, b), {"from": a, "to": b, "status": "gone", "why": "", "answers": [], "found": True})["status"] = "gone"
                    continue
                uses = [*module.get("uses", []), *(use for i, f in enumerate(module["fns"]) if self.fns[a, i] != "gone" for use in f.get("uses", []))]
                names = sorted({name_of(modules[b]["fns"][at]) for to, at in uses if to == b and (b, at) in altered})
                if names:
                    out.setdefault((a, b), {"from": a, "to": b, "status": "changed", "why": "", "answers": [], "found": True})["answers"] = names
        return [out[key] for key in sorted(out)]

    # ---- those the plan says nothing about ----
    def stranded(self) -> list:
        """Code that the plan leaves as it is, although it uses something that the plan takes away."""
        out, modules = [], self.city.modules
        cut = {(r["from"], r["to"]) for r in self.routes if "found" not in r}  # the plan has thought of those
        for key, module in modules.items():
            if self.modules.get(key, {}).get("status") == "gone":
                continue
            before = len(out)
            for i, uses in [(-1, module.get("uses", [])), *((i, f.get("uses", [])) for i, f in enumerate(module["fns"]) if f["k"] != "class")]:
                if (self.top[key] if i < 0 else self.fns[key, i]) != "same":
                    continue
                lost = next((name_of(modules[to]["fns"][at]) for to, at in uses if self.fns[to, at] == "gone" and (key, to) not in cut), None)
                if lost:
                    out.append((key, i, lost))
            if len(out) == before and key not in self.modules:  # it imports the file, but no call can be seen
                gone = [to for to in module["out"] if self.modules.get(to, {}).get("status") == "gone" and (key, to) not in cut]
                out += [(key, -1, gone[0])] if gone else []
        return out


def planned_function(name: str, why: str) -> dict:
    """The entry of a function that isn't there yet, as a reader would make it. It has no lines."""
    owner, _, last = name.rpartition(".")
    return {"n": last, "k": "method" if owner else "function", **({"o": owner} if owner else {}), "a": 0, "b": 0, "d": why, "planned": True}


def draw(folder: Path, kept: dict, data: Path | None = None) -> dict:
    """Write the city with the plan in it, and return what the page is told about the plan."""
    city = City(folder)
    city.stories = []
    found = Plan(city, kept["plan"])
    city.levers = []
    city.conf = {**city.conf, "traffic": None}
    world = city.build()
    change = {"id": kept["id"], "title": kept["plan"]["title"], "state": "planned", "body": "", "base": world["commit"], "head": str(kept["version"]),
              "modules": found.modules, "routes": found.routes, "touched": found.touched, "unsure": {}, "elsewhere": found.elsewhere, "stale": [],
              "plan": {"version": kept["version"], "asks": [a["ask"] for a in kept["asks"]], "summary": kept["plan"]["summary"], "questions": kept["plan"]["questions"], "mended": found.mended}}
    world.update(stories=[], levers=[], traffic=None, change=change)
    out = (data or HERE / "data") / folder.name / "changes" / kept["id"]
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent, prefix=".making-") as room:
        made = Path(room)
        (made / "src").mkdir()
        for key, module in city.modules.items():
            (made / "src" / (key.replace("/", "__") + ".txt")).write_text(module["source"], encoding="utf-8")
        for name, path in city.extra.items():
            (made / "src" / name).write_text(path.read_text(), encoding="utf-8")
        (made / "world.json").write_text(json.dumps(world, separators=(",", ":")))
        (made / "repo.json").write_text(json.dumps({"path": str(city.repo), "project": str(folder)}))
        shutil.rmtree(out, ignore_errors=True)
        out.mkdir()
        for part in made.iterdir():
            part.replace(out / part.name)
    return change


def forgotten(change: dict) -> list[str]:
    """Who uses something that the plan takes away, and isn't in the plan."""
    return [f"{key} uses {next(t['lost'] for t in all_of if 'lost' in t)}, which the plan takes away, but the plan doesn't say what happens to it." for key, all_of in change["touched"].items() if any("lost" in t for t in all_of)]


def measured(change: dict) -> str:
    """What was worked out from the code about a plan, in words for Claude."""
    lines = [*change["plan"]["mended"], *forgotten(change)]
    near = [key for key in change["touched"] if key not in change["modules"]]
    ways = [f"{r['from']} to {r['to']} ({', '.join(r['answers']) or 'taken away'})" for r in change["routes"] if r.get("found")]
    if near:
        lines.append(f"Files that stay the same but call something that changes, directly or through others: {', '.join(near[:60])}.")
    if ways:
        lines.append(f"Uses of what changes that the plan doesn't mention: {'; '.join(ways[:40])}.")
    return "\n".join(f"- {line}" for line in lines) or "- Nothing to report."


def strangers(text: str, repo: Path, plan: dict) -> list[str]:
    """The files that a specification names between backticks which are neither in the repository nor new in the plan."""
    known = [file["path"].removeprefix("./") for file in plan["files"]]
    out = []
    for name in dict.fromkeys(re.findall(r"`([\w@./-]+\.\w+)(?::\d+(?:-\d+)?)?`", text)):
        name = name.removeprefix("./")
        if PurePosixPath(name).suffix not in SUFFIXES or not safe(name):
            continue
        if not (repo / name).is_file() and not any(path == name or path.endswith(f"/{name}") for path in known) and ("/" in name or not next(repo.rglob(name), None)):
            out.append(name)
    return out


def main() -> None:
    if len(sys.argv) != 3 or not re.fullmatch(r"plan-[\w-]+", sys.argv[2]):
        sys.exit(__doc__)
    folder = Path(sys.argv[1]).resolve()
    fetch_parsers(folder)
    where = HERE / "data" / folder.name / "plans" / f"{sys.argv[2]}.json"
    if not where.exists():
        sys.exit(f"There is no plan at {where}.")
    change = draw(folder, json.loads(where.read_text(encoding="utf-8")))
    print(f"{change['title']}, version {change['plan']['version']}")
    for name, found in (("buildings", change["modules"].values()), ("routes", change["routes"])):
        print(f"  {name}: {', '.join(f'{n} {status}' for status, n in Counter(f['status'] for f in found).items()) or 'none'}")
    for line in [*change["plan"]["mended"], *forgotten(change)]:
        print(f"  {line}")
    print(f"Open http://localhost:8767/?city={folder.name}&change={change['id']} (with the port you gave serve.py, if you chose one)")


if __name__ == "__main__":
    main()
