"""Run a Python program once for every combination of a few inputs, and note the way each call took through the code.

    python3 record_paths.py projects/code_worlds

The project's paths.json says what to run and which inputs can change. README.md describes it. Two things are put together:

- From the source: the logic of every function the runs went into. Its if, elif and else, its loops, try and match, what each branch does and where it ends.
- From real runs, in a temporary copy of the code with made-up files: which way each call went, step by step.

So the branches are all there, and nothing about the way is guessed. A branch that no input took is only "not seen".
Which call was made from where is kept too, so a visitor can follow an input from one function into the next.
The values the program worked with are not kept, only the way taken, the first lines it printed and how the run ended.
The result goes to data/<project>/paths.json, for paths.js to show. A project can have more than one: paths-<name>.json is another set of runs.

Not noted: which half of an "and" or "or" settled it, filters inside comprehensions, a "a if b else c" in the middle of a longer line,
and choices made by looking something up in a table. Generators and other processes the program starts are not followed.
A return, break or continue inside a try skips past its finally on the map, and so does an error on its way out.
"""
import argparse
import ast
import atexit
import builtins
import importlib.util
import json
import os
import re
import runpy
import shutil
import subprocess
import sys
import tempfile
import threading
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from importlib.machinery import PathFinder, SourceFileLoader
from itertools import product
from pathlib import Path

HERE = Path(__file__).parent
MOST_RUNS = 64
LONGEST = 60  # seconds for one run
MOST_CALLS, LONGEST_WAY = 40, 400  # kept of one function in one run, and of one call
MOST_STEPS = 2000  # calls kept of one run, for following it from function to function


# ---- reading the logic ----
FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)
SCOPES = (*FUNCTIONS, ast.ClassDef, ast.Lambda)
LOOPS = (ast.For, ast.AsyncFor, ast.While)
DECISIONS = (ast.If, ast.IfExp, *LOOPS, ast.ExceptHandler, ast.Match)


def inside(node):
    """Everything in a function that runs as part of it."""
    todo = list(ast.iter_child_nodes(node))
    while todo:
        part = todo.pop()
        yield part
        if not isinstance(part, SCOPES):
            todo.extend(ast.iter_child_nodes(part))


class Module:
    """One source file: its functions, and a number for each decision that is the same in every run."""

    def __init__(self, name: str, source: str):
        self.name, self.source, self.tree, self.functions = name, source, ast.parse(source), {}
        for number, node in enumerate(n for n in ast.walk(self.tree) if isinstance(n, DECISIONS)):
            node.key = f"{name}|{number}"
        self.find(self.tree, [])

    def find(self, node, path):
        for part in ast.iter_child_nodes(node):
            named = isinstance(part, (*FUNCTIONS, ast.ClassDef))
            if isinstance(part, FUNCTIONS):
                part.path = ".".join([*path, part.name])
                part.pauses = any(isinstance(n, (ast.Yield, ast.YieldFrom)) for n in inside(part))
                self.functions[part.path] = part
            self.find(part, [*path, part.name] if named else path)

    def text(self, node, most: int = 220) -> str:
        found = " ".join((ast.get_source_segment(self.source, node) or ast.unparse(node)).split())
        return found if len(found) <= most else found[: most - 1] + "…"

    # A function as a list of steps: {"t": "do" | "end" | "if" | "loop" | "try" | "match"}. Everything a step leads to is inside it.
    def logic(self, name: str) -> list:
        node = self.functions[name]
        return self.steps(node.body[int(ast.get_docstring(node, clean=False) is not None):])

    def steps(self, body: list) -> list:
        out = []
        for node in body:
            for step in self.step(node):
                if step["t"] == "do" and out and out[-1]["t"] == "do":
                    out[-1]["lines"] += step["lines"]
                else:
                    out.append(step)
        return out

    def do(self, node, text: str | None = None) -> dict:
        return {"t": "do", "lines": [{"a": node.lineno, "b": node.end_lineno, "text": text or self.text(node)}]}

    def fork(self, node, then: list, other: list, kind: str) -> dict:
        ways = [{"key": node.key, "a": node.test.lineno, "text": self.text(node.test), "body": then}]
        if len(other) == 1 and other[0]["t"] == "if" and other[0]["elif"]:  # elif is one more road from the same place
            ways += other[0]["ways"]
        else:
            ways.append({"body": other})
        return {"t": "if", "elif": kind == "elif", "ways": ways}

    def either(self, node, value, write) -> list:
        """A line that is nothing but "a if b else c": a fork with one line on each side."""
        if not isinstance(value, ast.IfExp):
            return write(value)
        return [self.fork(value, write(value.body), self.either(node, value.orelse, write), "if")]

    def step(self, node) -> list:
        if isinstance(node, ast.If):
            other = node.orelse
            is_elif = len(other) == 1 and isinstance(other[0], ast.If) and other[0].col_offset == node.col_offset
            below = self.steps(other)
            if is_elif:
                below[0]["elif"] = True
            return [self.fork(node, self.steps(node.body), below, "if")]
        if isinstance(node, LOOPS):
            head = self.text(node.test) if isinstance(node, ast.While) else f"{self.text(node.target)} in {self.text(node.iter)}"
            return [{"t": "loop", "kind": "while" if isinstance(node, ast.While) else "for", "key": node.key, "a": node.lineno, "text": head, "body": self.steps(node.body), "other": self.steps(node.orelse)}]
        if isinstance(node, (ast.Try, ast.TryStar)):
            caught = [{"key": h.key, "a": h.lineno, "text": self.text(h.type) if h.type else "any error", "body": self.steps(h.body)} for h in node.handlers]
            return [{"t": "try", "a": node.lineno, "body": self.steps([*node.body, *node.orelse]), "caught": caught}, *self.steps(node.finalbody)]
        if isinstance(node, ast.Match):
            return [{"t": "match", "key": node.key, "a": node.lineno, "b": node.end_lineno, "text": self.text(node.subject),
                     "ways": [{"way": (way := self.text(c.pattern) + (f" if {self.text(c.guard)}" if c.guard else "")), "text": way, "body": self.steps(c.body)} for c in node.cases]}]
        if isinstance(node, (ast.With, ast.AsyncWith)):
            opens = self.do(node, "with " + ", ".join(self.text(i) for i in node.items))
            opens["lines"][0]["b"] = node.items[-1].context_expr.end_lineno
            return [opens, *self.steps(node.body)]
        if isinstance(node, ast.Return):
            def leaves(value):
                return [{"t": "end", "how": "return", "a": node.lineno, "b": node.end_lineno, "text": self.text(value) if value else ""}]
            return self.either(node, node.value, leaves) if node.value else leaves(None)
        if isinstance(node, (ast.Raise, ast.Continue, ast.Break)):
            return [{"t": "end", "how": type(node).__name__.lower(), "a": node.lineno, "b": node.end_lineno, "text": self.text(node)}]
        if isinstance(node, ast.Assign) and isinstance(node.value, ast.IfExp):
            names = " = ".join(self.text(t) for t in node.targets)
            return self.either(node, node.value, lambda value: [self.do(node, f"{names} = {self.text(value)}")])
        if isinstance(node, (*FUNCTIONS, ast.ClassDef)):
            return [self.do(node, f"{'class' if isinstance(node, ast.ClassDef) else 'def'} {node.name}")]
        return [] if isinstance(node, ast.Pass) else [self.do(node)]


# ---- marking it ----
def call(name: str, at, *args) -> ast.Call:
    made = ast.Call(ast.Name(name, ast.Load()), [a if isinstance(a, ast.AST) else ast.Constant(a) for a in args], [])
    for part in ast.walk(made):
        if not hasattr(part, "lineno"):
            ast.copy_location(part, at)
    return made


def said(name: str, at, *args) -> ast.Expr:
    return ast.copy_location(ast.Expr(call(name, at, *args)), at)


class Mark(ast.NodeTransformer):
    """Makes every decision and every function of a Module say that it was reached. Line numbers stay as they are."""

    def __init__(self, module: Module):
        self.module = module

    def test(self, node):
        self.generic_visit(node)
        node.test = call("_gate_", node.test, node.key, node.test)
        return node

    visit_If = visit_While = visit_IfExp = test

    def visit_For(self, node):
        self.generic_visit(node)
        node.body.insert(0, said("_gate_", node.body[0], node.key, True))
        node.orelse.insert(0, said("_gate_", node, node.key, False))  # reached when nothing is left, but not after a break
        return node

    visit_AsyncFor = visit_For

    def visit_ExceptHandler(self, node):
        self.generic_visit(node)
        node.body.insert(0, said("_caught_", node.body[0], node.key))
        return node

    def fall(self, body):
        """Say so when an error leaves these lines for a finally or the end of a with. It goes on as it would have."""
        at = body[0]
        return ast.copy_location(ast.Try(body, [ast.copy_location(ast.ExceptHandler(None, None, [said("_fell_", at), ast.copy_location(ast.Raise(), at)]), at)], [], []), at)

    def visit_Try(self, node):
        self.generic_visit(node)
        if not node.finalbody:
            return node
        after, node.finalbody = node.finalbody, []
        whole = self.fall([node] if node.handlers else node.body)
        whole.finalbody = after
        return ast.copy_location(whole, node)

    visit_TryStar = visit_Try

    def visit_With(self, node):
        self.generic_visit(node)
        node.body = [self.fall(node.body)]
        return node

    visit_AsyncWith = visit_With

    def visit_Match(self, node):
        ways = [self.module.text(c.pattern) + (f" if {self.module.text(c.guard)}" if c.guard else "") for c in node.cases]
        self.generic_visit(node)
        for case, way in zip(node.cases, ways):
            case.body.insert(0, said("_case_", case.body[0], node.key, way))
        return node

    def visit_FunctionDef(self, node):
        self.generic_visit(node)
        after = int(ast.get_docstring(node, clean=False) is not None)
        doc, body = node.body[:after], node.body[after:]
        if body:
            enter = said("_enter_", body[0], self.module.name, node.path, node.pauses)
            guard = body if node.pauses else [ast.copy_location(ast.Try(body, [], [], [said("_leave_", body[0])]), body[0])]
            node.body = [*doc, enter, *guard]
        return node

    visit_AsyncFunctionDef = visit_FunctionDef


# ---- inside the program that is being watched ----
class Marked(SourceFileLoader):
    def get_code(self, fullname):  # straight from the source: never read or leave a .pyc
        module = Module(Path(self.path).resolve().relative_to(self.root).as_posix(), self.get_data(self.path).decode("utf-8"))
        return compile(Mark(module).visit(module.tree), self.path, "exec", dont_inherit=True)


class Watch:
    def __init__(self, root: Path, out: Path):
        self.root, self.out, self.end, self.calls, self.links, self.trail, self.over = root, out, None, {}, Counter(), [], Counter()
        self.here, self.lock = threading.local(), threading.Lock()

    def find_spec(self, name, path=None, target=None):
        spec = PathFinder.find_spec(name, path, target)
        if spec and isinstance(spec.loader, SourceFileLoader) and Path(spec.origin or "/").resolve().is_relative_to(self.root):
            spec.loader = Marked(spec.loader.name, spec.loader.path)
            spec.loader.root = self.root
        return spec

    @property
    def stack(self) -> list:
        if not hasattr(self.here, "stack"):
            self.here.stack = []
        return self.here.stack

    def note(self, key, way, *line):
        if self.stack:
            went = self.stack[-1]["went"]
            if len(went) < LONGEST_WAY:
                went.append([int(key.rpartition("|")[2]), way, *line])
            else:
                self.stack[-1]["cut"] = True

    def gate(self, key, value):
        went = bool(value)
        self.note(key, int(went))
        return went

    def caught(self, key):
        self.note(key, 1, self.raised())

    def fell(self):
        self.note("-1", 1, self.raised())

    @staticmethod
    def raised() -> int:
        """The line of the running function that the error came through."""
        trace = sys.exc_info()[1].__traceback__
        return trace.tb_lineno if trace else 0

    def enter(self, module, name, pauses):
        frame = sys._getframe(2)
        while frame and not (where := self.within(frame.f_code.co_filename)):
            frame = frame.f_back
        fn, above = f"{module}::{name}", self.stack[-1] if self.stack else None
        with self.lock:
            if frame:
                self.links[where, frame.f_lineno, fn] += 1
            step = None
            if not pauses and len(self.trail) >= MOST_STEPS:
                self.over[fn] += 1
            elif not pauses:  # whom it was called by, after how many decisions there, on which line, and which of its calls it is
                step = [fn, above["step"], len(above["went"]), above["frame"].f_lineno, None] if above else [fn, None, 0, 0, None]
                self.trail.append(step)
                step = len(self.trail) - 1
        if not pauses:
            self.stack.append({"fn": fn, "went": [], "before": sys.exc_info()[1], "step": step, "frame": sys._getframe(1)})

    def leave(self):
        done, error = self.stack.pop(), sys.exc_info()[1]
        note = {"went": done["went"], **({"cut": True} if "cut" in done else {})}
        if error is not None and error is not done["before"]:
            note["error"] = error.__traceback__.tb_lineno  # the line of this function that it came through
        with self.lock:
            calls = self.calls.setdefault(done["fn"], [])
            if len(calls) < MOST_CALLS:
                if done["step"] is not None:
                    self.trail[done["step"]][4] = len(calls)
                calls.append(note)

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
        self.out.write_text(json.dumps({"calls": self.calls, "links": [[*what, n] for what, n in self.links.items()], "trail": self.trail, "over": self.over, "end": self.end}))

    def run(self, module: str, args: list, package: bool) -> None:
        builtins._gate_, builtins._case_, builtins._enter_, builtins._leave_ = self.gate, self.note, self.enter, self.leave
        builtins._caught_, builtins._fell_ = self.caught, self.fell
        atexit.register(self.save)
        sys.meta_path.insert(0, self)
        sys.argv = [module, *args]
        sys.path[0] = str(self.root)  # what "python -m" would put there, in place of this file's own folder
        if package:  # code that imports itself by the name of its package, or from ".."
            sys.path.insert(1, str(self.root.parent))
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
    files, put = dict(conf.get("files", {})), dict(conf.get("put", {}))
    for change in [*choices, *([] if earlier else [c["since"] for c in choices if "since" in c])]:
        files.update(change.get("files", {}))
        put.update(change.get("put", {}))
        for name in change.get("without", []):
            files.pop(name, None)
    for name, text in files.items():
        if isinstance(text, str):
            for what, value in put.items():
                text = text.replace("{{" + what + "}}", value)
            files[name] = text
    return files


def run_once(conf: dict, root: Path, choices: tuple) -> dict:
    with tempfile.TemporaryDirectory() as d:
        top = Path(d).resolve()
        code, work, out = top / "code" / (root.resolve().name or "root"), top / "work", top / "seen.json"
        package = (root / "__init__.py").exists()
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
        done = go([str(Path(__file__).resolve()), "--watch", str(code), str(out), "package" if package else "folder", conf["run"]])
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

    names = sorted({name for run in found for name in run["calls"]})
    modules = {file: Module(file, (root / file).read_text(encoding="utf-8")) for file in sorted({n.partition("::")[0] for n in names})}
    maps = {}
    for name in names:
        file, _, path = name.partition("::")
        node, module = modules[file].functions[path], modules[file]
        steps = module.logic(path)
        keys = {int(k.rpartition("|")[2]) for k in every(steps, "key")}
        maps[name] = {"module": file, "fn": path, "a": node.lineno, "b": node.end_lineno, "about": " ".join((ast.get_docstring(node) or "").split("\n\n")[0].split()),
                      "steps": steps, "keys": keys, "calls": [], "all": sum(isinstance(n, DECISIONS) for n in inside(node))}
    describe(maps, conf.get("words", {}))
    for run in found:
        for file, line, to, _ in run["links"]:  # what each line called on
            for name, about in maps.items():
                if about["module"] == file and about["a"] <= line <= about["b"] and to in maps:
                    for step in lines_of(about["steps"]):
                        if step["a"] <= line <= step.get("b", step["a"]) and to not in step.setdefault("calls", []):
                            step["calls"].append(to)
    runs = {}
    for choices, run in zip(combinations, found):
        went, kept = {}, {}
        for name, calls in run["calls"].items():
            about = maps[name]
            for one in calls:
                one["kept"] = [w[0] in about["keys"] or w[0] == -1 for w in one["went"]]
            kept[name] = [one.pop("kept") for one in calls]
            for one, keep in zip(calls, kept[name]):
                one["went"] = [w for w, stays in zip(one["went"], keep) if stays]
                if one not in about["calls"]:
                    about["calls"].append(one)
                went.setdefault(name, []).append(about["calls"].index(one))
        trail, missed = trail_of(run["trail"], went, kept, maps)
        missed += Counter({name: n for name, n in run["over"].items() if name in maps and maps[name]["keys"]})
        runs["|".join(c["id"] for c in choices)] = {"calls": went, "trail": trail, **({"missed": missed} if missed else {}), "end": run["end"], "printed": run["printed"]}
    for name in [n for n, about in maps.items() if not about["keys"]]:
        del maps[name]
        for run in runs.values():
            run["calls"].pop(name, None)
    first = conf.get("open")
    for name in [*([first] if first else []), *conf.get("aside", [])]:
        if name not in maps:
            sys.exit(f"paths.json names {name}, which no run went into or which has no decision in it.")
    for about in maps.values():
        del about["keys"]
    return {"open": first or next(iter(maps)), "aside": conf.get("aside", []), "inputs": [{**{k: i[k] for k in ("id", "ask")}, "choices": [{k: c[k] for k in ("id", "label") if k in c} for c in i["choices"]]} for i in inputs],
            "maps": maps, "runs": runs}


def trail_of(trail: list, went: dict, kept: dict, maps: dict) -> tuple[list, Counter]:
    """One run's calls in the order they were made: [function, which of its calls, the step that made it, after how many decisions there, on which line].

    A function without a decision has no map, so whatever it called counts as called from where it was called itself.
    A call past the most that are kept is left out with everything it called, and counted.
    """
    out, missed, place = [], Counter(), {}  # place: where each step went, or for one that is left out, where it was called from
    for n, (name, above, after, line, which) in enumerate(trail):
        decides = name in maps and maps[name]["keys"]
        if above in place and place[above] is None or decides and which is None:
            place[n] = None
            if decides:
                missed[name] += 1
            continue
        if above is None:
            at = [None, 0, 0]
        else:
            there, parent = place[above]
            if there is None:  # the caller is left out
                at = parent
            else:
                calls = kept[trail[above][0]]
                at = [there, sum(calls[trail[above][4]][:after]), line]
        if not decides:
            place[n] = (None, at)
        else:
            place[n] = (len(out), at)
            out.append([name, went[name][which], *at])
    return out, missed


def every(steps, what: str):
    """Every value called this, anywhere in these steps."""
    for part in steps if isinstance(steps, list) else steps.values() if isinstance(steps, dict) else []:
        yield from every(part, what)
    if isinstance(steps, dict) and what in steps:
        yield steps[what]


def lines_of(steps):
    """Everything in these steps that stands for a line of code."""
    if isinstance(steps, dict) and "text" in steps and "a" in steps:
        yield steps
    for part in steps if isinstance(steps, list) else steps.values() if isinstance(steps, dict) else []:
        yield from lines_of(part)


def describe(maps: dict, words: dict) -> None:
    """Put what a person wrote beside the code it is about. It has to be there, and only once, or with "@2" at the end for the second one."""
    for where, say in words.items():
        name, _, text = where.partition("#")
        text, _, nth = text.rpartition("@") if re.search(r"@\d+$", text) else (text, "", "")
        if name not in maps:
            sys.exit(f"paths.json describes {name}, which no run went into.")
        found = [step for step in lines_of(maps[name]["steps"]) if text == step["text"]] or [step for step in lines_of(maps[name]["steps"]) if text in step["text"]]
        if nth:
            if not 0 < int(nth) <= len(found):
                sys.exit(f"paths.json describes number {nth} of \"{text}\" in {name}, which is there {len(found)} times.")
            found = [found[int(nth) - 1]]
        if len(found) != 1:
            sys.exit(f"paths.json describes \"{text}\" in {name}, which is there {len(found)} times.")
        found[0]["say"] = say


def git(root: Path, *args) -> str:
    done = subprocess.run(["git", *args], capture_output=True, text=True, cwd=root)
    return done.stdout.strip() if done.returncode == 0 else ""


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("project", type=Path, help="the project folder, with its city.json and paths.json")
    folder = parser.parse_args().project.resolve()
    city = json.loads((folder / "city.json").read_text())
    from extract import languages  # here, not above: the program being watched may have an extract of its own
    if "python" not in languages(city):
        sys.exit("Only Python programs can be recorded so far, and \"language\" in city.json doesn't list Python.")
    root = ((folder / Path(city["repo"]).expanduser()).resolve() / city["root"]).resolve()
    sets = []
    for path in [folder / "paths.json", *sorted(folder.glob("paths-*.json"))]:
        conf = json.loads(path.read_text())
        found = record(conf, root)
        about = {"title": conf["title"], "about": conf.get("about", ""),
                 "commit": git(root, "rev-parse", "--short", "HEAD"), "on": date.today().isoformat()}
        sets.append({**about, **found})
        ends = Counter(run["end"]["how"] for run in found["runs"].values())
        print(f"{conf['title']} {len(found['runs'])} runs: {', '.join(f'{n} {how}' for how, n in ends.items())}. The logic of {len(found['maps'])} functions.")
    out = HERE / "data" / folder.name
    out.mkdir(parents=True, exist_ok=True)
    (out / "paths.json").write_text(json.dumps({"sets": sets}, ensure_ascii=False, separators=(",", ":")))


if __name__ == "__main__":
    if sys.argv[1:2] == ["--watch"]:  # the program being watched, started by run_once
        Watch(Path(sys.argv[2]), Path(sys.argv[3])).run(sys.argv[5], sys.argv[6:], sys.argv[4] == "package")
    else:
        main()
