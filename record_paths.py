"""Run a Python program once for every combination of a few inputs, and note which way each decision went.

    python3 record_paths.py projects/code_worlds

The project's paths.json says what to run and which inputs can change. README.md describes it. Every run is a real one, in
a temporary copy of the code with made-up files, so nothing here is guessed: a way that no input took is only "not seen".
What is kept is the way each decision went and how often, the functions that were entered, the first lines it printed and how the run ended.
The values the program worked with are not kept. The result goes to data/<project>/paths.json, for paths.js to show.

A decision is an if, a while, a one-line "a if b else c", a case of a match, or an except. Not noted: how often a for loop went round,
which half of an "and" or "or" settled it, filters inside comprehensions, and choices made by looking something up in a table. A table that
leads to another file does show, because the run then goes to another building. Other processes the program starts are not followed.
"""
import argparse
import ast
import atexit
import builtins
import importlib.util
import json
import os
import runpy
import shutil
import subprocess
import sys
import tempfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from importlib.machinery import PathFinder, SourceFileLoader
from itertools import product
from pathlib import Path

HERE = Path(__file__).parent
MOST_RUNS = 64
LONGEST = 60  # seconds for one run


# ---- finding the decisions ----
class Mark(ast.NodeTransformer):
    """Makes every decision and every function say that it was reached. Line numbers stay as they are."""

    def __init__(self, module: str, source: str):
        self.module, self.source, self.path = module, source, []
        self.gates, self.functions = [], []

    def gate(self, node, text: str, kind: str) -> str:
        """Note a decision, and give it a name that stays the same from run to run."""
        self.gates.append({"module": self.module, "fn": ".".join(self.path), "line": node.lineno, "kind": kind, "text": " ".join(text.split())})
        return f"{self.module}|{len(self.gates) - 1}"

    def written(self, node) -> str:
        return ast.get_source_segment(self.source, node) or ast.unparse(node)

    @staticmethod
    def call(name: str, at, *args) -> ast.Call:
        made = ast.Call(ast.Name(name, ast.Load()), [a if isinstance(a, ast.AST) else ast.Constant(a) for a in args], [])
        for part in ast.walk(made):
            if not hasattr(part, "lineno"):
                ast.copy_location(part, at)
        return made

    def said(self, name: str, at, *args) -> ast.Expr:
        return ast.copy_location(ast.Expr(self.call(name, at, *args)), at)

    def decision(self, node):
        kind = {ast.If: "if", ast.While: "while", ast.IfExp: "either"}[type(node)]
        key = self.gate(node.test, self.written(node.test), kind)
        self.generic_visit(node)
        node.test = self.call("_gate_", node.test, key, node.test)
        return node

    visit_If = visit_While = visit_IfExp = decision

    def visit_ExceptHandler(self, node):
        key = self.gate(node, f"except {self.written(node.type)}" if node.type else "except", "except")
        self.generic_visit(node)
        node.body.insert(0, self.said("_gate_", node.body[0], key, True))
        return node

    def visit_Match(self, node):
        key = self.gate(node, f"match {self.written(node.subject)}", "match")
        for case in node.cases:
            way = " ".join(self.written(case.pattern).split())
            case.body.insert(0, self.said("_case_", case.body[0], key, way))
        self.generic_visit(node)
        return node

    def visit_ClassDef(self, node):
        self.path.append(node.name)
        self.generic_visit(node)
        self.path.pop()
        return node

    def visit_FunctionDef(self, node):
        self.path.append(node.name)
        name = ".".join(self.path)
        self.functions.append(name)
        self.generic_visit(node)
        self.path.pop()
        after = int(ast.get_docstring(node, clean=False) is not None)
        node.body.insert(after, self.said("_enter_", node, self.module, name))
        return node

    visit_AsyncFunctionDef = visit_FunctionDef


# ---- inside the program that is being watched ----
class Marked(SourceFileLoader):
    def get_code(self, fullname):  # straight from the source: never read or leave a .pyc
        module = Path(self.path).resolve().relative_to(self.root).as_posix()
        source = self.get_data(self.path).decode("utf-8")
        return compile(Mark(module, source).visit(ast.parse(source)), self.path, "exec", dont_inherit=True)


class Watch:
    def __init__(self, root: Path, out: Path):
        self.root, self.out, self.seen, self.end = root, out, Counter(), None

    def find_spec(self, name, path=None, target=None):
        spec = PathFinder.find_spec(name, path, target)
        if spec and isinstance(spec.loader, SourceFileLoader) and Path(spec.origin or "/").resolve().is_relative_to(self.root):
            spec.loader = Marked(spec.loader.name, spec.loader.path)
            spec.loader.root = self.root
        return spec

    def gate(self, key, value):
        """Every note is counted in one place, which also keeps the order in which things first happened."""
        went = bool(value)
        self.seen["gate", key, "yes" if went else "no"] += 1
        return went

    def case(self, key, way):
        self.seen["gate", key, way] += 1

    def enter(self, module, name):
        frame = sys._getframe(2)
        while frame and not (inside := self.within(frame.f_code.co_filename)):
            frame = frame.f_back
        if frame and inside != module:
            self.seen["hop", inside, f"{module}::{name}"] += 1
        self.seen["enter", module, name] += 1

    def within(self, filename: str) -> str | None:
        prefix = str(self.root) + os.sep
        return filename[len(prefix):].replace(os.sep, "/") if filename.startswith(prefix) else None

    def last_line(self, error) -> dict | None:
        """Where in the program it ended: the innermost line of its own code."""
        at, trace = None, error.__traceback__
        while trace:
            if module := self.within(trace.tb_frame.f_code.co_filename):
                at = {"module": module, "line": trace.tb_lineno}
            trace = trace.tb_next
        return at

    def save(self):
        self.out.write_text(json.dumps({"seen": [[*what, n] for what, n in self.seen.items()], "end": self.end}))

    def run(self, module: str, args: list) -> None:
        builtins._gate_, builtins._case_, builtins._enter_ = self.gate, self.case, self.enter
        atexit.register(self.save)
        sys.meta_path.insert(0, self)
        sys.argv = [module, *args]
        sys.path[0] = str(self.root)  # what "python -m" would put there, in place of this file's own folder
        self.end = {"how": "finished", "text": ""}
        try:
            runpy.run_module(module, run_name="__main__", alter_sys=True)
        except SystemExit as error:
            if error.code not in (None, 0):
                self.end = {"how": "stopped", "text": str(error.code), "at": self.last_line(error)}
            raise
        except BaseException as error:
            self.end = {"how": "failed", "text": f"{type(error).__name__}: {error}", "at": self.last_line(error)}
            raise


# ---- setting up the runs ----
def lay(folder: Path, files: dict) -> None:
    for name, text in files.items():
        path = (folder / name).resolve()
        if not path.is_relative_to(folder.resolve()):
            sys.exit(f"paths.json: {name} is outside the made-up files")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(text) if isinstance(text, dict) else "\n".join(text) + "\n" if isinstance(text, list) else text, encoding="utf-8")


def files_for(conf: dict, choices: tuple, earlier: bool = False) -> dict:
    """The made-up files, with each choice's changes on top. ``earlier`` leaves out what changed since the earlier run."""
    files = dict(conf.get("files", {}))
    for change in [*choices, *([] if earlier else [c["since"] for c in choices if "since" in c])]:
        files.update(change.get("files", {}))
        for name in change.get("without", []):
            files.pop(name, None)
    return files


def run_once(conf: dict, root: Path, choices: tuple) -> dict:
    with tempfile.TemporaryDirectory() as d:
        top = Path(d).resolve()
        code, work, out = top / "code", top / "work", top / "seen.json"
        for pattern in conf.get("copy", ["**/*.py"]):
            for path in root.glob(pattern):
                to = code / path.relative_to(root)
                to.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(path, to)
        args = [a.replace("{files}", str(work)) for a in [*conf.get("args", []), *(a for c in choices for a in c.get("args", []))]]
        # Only what Python needs to start: a program being shown has no use for this terminal's keys
        env = {k: v for k, v in os.environ.items() if k in ("PATH", "HOME", "LANG", "SYSTEMROOT", "PYTHONPATH", "VIRTUAL_ENV")} | {"PYTHONHASHSEED": "0", "PYTHONDONTWRITEBYTECODE": "1"}

        def go(command):
            return subprocess.run([sys.executable, *command, *args], cwd=code, env=env, capture_output=True, text=True, timeout=LONGEST, stdin=subprocess.DEVNULL)

        work.mkdir()
        if any(c.get("earlier") for c in choices):
            files = files_for(conf, choices, earlier=True)
            lay(work, files)
            done = go(["-m", conf["run"]])
            if done.returncode:
                sys.exit(f"The earlier run that {' + '.join(c['label'] for c in choices)} needs did not finish:\n{done.stderr[-1500:]}")
            for name in files:
                (work / name).unlink()
        lay(work, files_for(conf, choices))
        done = go([str(Path(__file__).resolve()), "--watch", str(code), str(out), conf["run"]])
        if not out.exists():
            sys.exit(f"Nothing was recorded for {' + '.join(c['label'] for c in choices)}:\n{done.stderr[-1500:]}")
        found = json.loads(out.read_text())

        def clean(text):
            return text.replace(str(work), "").replace(str(code) + os.sep, "")
        found["end"]["text"] = clean(found["end"]["text"])[:600]
        found["printed"] = clean(done.stdout).strip().splitlines()[:3]
        return found


def record(conf: dict, root: Path) -> dict:
    """Every combination of the inputs, and the decisions any of them reached."""
    inputs = conf["inputs"]
    combinations = list(product(*(i["choices"] for i in inputs)))
    if len(combinations) > MOST_RUNS:
        sys.exit(f"{len(combinations)} combinations of inputs are too many to run. Keep it to {MOST_RUNS}.")
    for needed in conf.get("needs", []):  # without it, a run would record the missing library and not the program
        if importlib.util.find_spec(needed) is None:
            sys.exit(f"These runs need the Python library {needed}. README.md has the command that brings it.")
    with ThreadPoolExecutor(os.cpu_count()) as pool:
        found = list(pool.map(lambda choices: run_once(conf, root, choices), combinations))

    used = {what[1] for run in found for what in run["seen"] if what[0] == "enter"}
    marks = {}
    for name in sorted(used):
        source = (root / name).read_text(encoding="utf-8")
        marks[name] = Mark(name, source)
        marks[name].visit(ast.parse(source))
    gates, unused = {}, dict(conf.get("words", {}))
    reached = {what[1] for run in found for what in run["seen"] if what[0] == "gate" and what[1].rpartition("|")[0] in marks}
    for name, mark in marks.items():
        for number, gate in enumerate(mark.gates):
            words = unused.pop(f"{name}::{gate['fn']}#{gate['text']}", None)
            if f"{name}|{number}" in reached:
                gates[f"{name}|{number}"] = {**gate, **(words or {})}
            elif words:
                sys.exit(f"paths.json describes a decision that no run reached: {gate['text']} in {name}::{gate['fn']}")
    calls = {(what[1], what[2].partition("::")[0]) for run in found for what in run["seen"] if what[0] == "hop"}
    for name in conf.get("calls", {}):
        if tuple(name.split(" > ")) not in calls:
            sys.exit(f"paths.json describes a call that no run made: {name}")
    if unused:
        sys.exit("paths.json describes decisions that are not in the code:\n  " + "\n  ".join(unused))
    entered = {(what[1], what[2]) for run in found for what in run["seen"] if what[0] == "enter"}
    never = sum(1 for name, mark in marks.items() for n, g in enumerate(mark.gates) if f"{name}|{n}" not in reached and (name, g["fn"]) in entered)
    runs = {}
    for choices, run in zip(combinations, found):
        steps, at = [], {}
        for kind, a, b, n in run["seen"]:
            if kind == "gate" and a in gates:
                if a not in at:
                    at[a] = {"gate": a, "went": {}}
                    steps.append(at[a])
                at[a]["went"][b] = n
            elif kind == "hop":
                to, _, fn = b.partition("::")
                if (a, to) not in at:  # the first call from one file to another stands for the rest
                    at[a, to] = {"from": a, "to": to, "fn": fn}
                    steps.append(at[a, to])
        runs["|".join(c["id"] for c in choices)] = {"steps": steps, "end": run["end"], "printed": run["printed"]}
    return {"inputs": [{**{k: i[k] for k in ("id", "ask")}, "choices": [{k: c[k] for k in ("id", "label", "about") if k in c} for c in i["choices"]]} for i in inputs],
            "gates": gates, "calls": conf.get("calls", {}), "never": never, "runs": runs}


def git(root: Path, *args) -> str:
    done = subprocess.run(["git", *args], capture_output=True, text=True, cwd=root)
    return done.stdout.strip() if done.returncode == 0 else ""


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("project", type=Path, help="the project folder, with its city.json and paths.json")
    folder = parser.parse_args().project.resolve()
    city, conf = (json.loads((folder / name).read_text()) for name in ("city.json", "paths.json"))
    if city.get("language", "python") != "python":
        sys.exit("Only Python programs can be recorded so far.")
    root = ((folder / Path(city["repo"]).expanduser()).resolve() / city["root"]).resolve()
    found = record(conf, root)
    out = HERE / "data" / folder.name
    out.mkdir(parents=True, exist_ok=True)
    about = {"title": conf["title"], "about": conf.get("about", ""), "start": conf["run"].replace(".", "/") + ".py",
             "commit": git(root, "rev-parse", "--short", "HEAD"), "on": date.today().isoformat()}
    (out / "paths.json").write_text(json.dumps({**about, **found}, ensure_ascii=False, separators=(",", ":")))
    ends = Counter(run["end"]["how"] for run in found["runs"].values())
    print(f"{len(found['runs'])} runs: {', '.join(f'{n} {how}' for how, n in ends.items())}. {len(found['gates'])} decisions reached, {found['never']} beside them never were.")


if __name__ == "__main__":
    if sys.argv[1:2] == ["--watch"]:  # the program being watched, started by run_once
        Watch(Path(sys.argv[2]), Path(sys.argv[3])).run(sys.argv[4], sys.argv[5:])
    else:
        main()
