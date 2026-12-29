"""Read two versions of a codebase and write the city that shows what is different between them.

    python3 compare.py projects/code_worlds 18            pull request 18 on GitHub
    python3 compare.py projects/code_worlds main my-idea  two commits or branches you have
    python3 compare.py projects/code_worlds 603a7b0       what one merge or commit did, compared with what was there before it

The page runs the first by itself when somebody picks a pull request, and the last when somebody walks through a merge of the timeline.
Only the first asks GitHub, through the gh command and with its sign-in.
Both versions are only read, never run, and nothing in the repository's own files or branches is touched.

Output goes to data/<project>/changes/<id>/ (not committed), laid out like a city of its own: world.json with what
changed under "change", src/ and diff/ for the page to show, and .code-worlds/after/, a copy of the newer version for Claude to look in.
What stands where comes from places.json, which is left as it is: a proposal does not move the city.
"""

import ast
import importlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import textwrap
from collections import Counter, deque
from pathlib import Path, PurePosixPath

from extract import HERE, READERS, SUFFIXES, City, fetch_parsers, language_of
from places import Places

LARGEST = 1_000_000  # bytes of one file; anything longer is not code to read
CHANGED, GONE = "changes", "removed"  # in the copy, under HIDDEN: what changes in the files there are, and in those that are taken away
MAKERS = ("__init__", "__new__", "__post_init__", "constructor")
LONGEST = 4000  # lines of one file's changes that are kept for the page
HIDDEN = ".code-worlds"  # holds the copies, by a name the readers skip: this repository has a city too, and data/ is inside it


class Trouble(Exception):
    """Something the person can be told in one sentence."""


# ---- getting hold of two versions ----
def run(repo: Path, *args, given: bytes | None = None) -> bytes:
    done = subprocess.run(["git", "-c", "log.showSignature=false", *args], capture_output=True, cwd=repo, input=given, env={**os.environ, "GIT_TERMINAL_PROMPT": "0"})
    if done.returncode:
        raise Trouble(f"git could not do that: {done.stderr.decode(errors='replace').strip()[-300:]}")
    return done.stdout


def has(repo: Path, commit: str) -> bool:
    return subprocess.run(["git", "cat-file", "-e", f"{commit}^{{commit}}"], capture_output=True, cwd=repo).returncode == 0


def commit_of(repo: Path, name: str) -> str:
    try:
        return run(repo, "rev-parse", "--verify", "--quiet", "--end-of-options", f"{name}^{{commit}}").decode().strip()
    except Trouble:
        raise Trouble(f"There is no commit or branch called {name} here.") from None


def github(repo: Path) -> str:
    """The owner and name of the repository on GitHub, from where its origin is."""
    try:
        address = run(repo, "remote", "get-url", "origin").decode().strip()
    except Trouble:
        address = ""
    found = re.search(r"[:/]([\w.-]+/[\w.-]+?)(?:\.git)?/?$", address) if "github" in address else None
    if not found:
        raise Trouble("This city's repository doesn't come from GitHub, so it has no pull requests to show.")
    return found[1]


def ask_github(repo: Path, path: str):
    try:
        done = subprocess.run(["gh", "api", path], capture_output=True, text=True, encoding="utf-8", cwd=repo, stdin=subprocess.DEVNULL, timeout=60)
    except FileNotFoundError:
        raise Trouble("Pull requests are read with GitHub's gh command, which isn't installed on this computer. Get it from https://cli.github.com and run `gh auth login`.") from None
    except subprocess.TimeoutExpired:
        raise Trouble("GitHub didn't answer in time. Try again.") from None
    if done.returncode:
        raise Trouble(f"GitHub didn't let me read that. It said: {(done.stderr.strip() or 'nothing')[-300:]}")
    return json.loads(done.stdout)


def about(pull: dict) -> dict:
    """What the page says about a pull request."""
    state = "merged" if pull["merged_at"] else pull["state"]
    return {"number": pull["number"], "title": pull["title"], "author": (pull["user"] or {}).get("login", "someone"), "state": state, "draft": bool(pull.get("draft")),
            "on": pull["merged_at"] or pull["updated_at"], "url": pull["html_url"]}


def pulls(repo: Path) -> list[dict]:
    """The open pull requests, then the latest that were merged."""
    where = f"repos/{github(repo)}/pulls"
    waiting = ask_github(repo, f"{where}?state=open&sort=updated&direction=desc&per_page=50")
    past = ask_github(repo, f"{where}?state=closed&sort=updated&direction=desc&per_page=50")
    merged = sorted((p for p in past if p["merged_at"]), key=lambda p: p["merged_at"], reverse=True)
    return [about(p) for p in [*waiting, *merged[:20]]]


def pull_request(repo: Path, number: int) -> tuple[dict, str, str]:
    """A pull request, the commit it starts from and the commit it ends at."""
    name = github(repo)
    pull = ask_github(repo, f"repos/{name}/pulls/{number}")
    base, head = pull["base"]["sha"], pull["head"]["sha"]
    missing = [ref for sha, ref in ((base, base), (head, f"refs/pull/{number}/head")) if not has(repo, sha)]
    if missing:  # brings the commits in, but moves no branch and leaves no mark
        run(repo, "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--refmap=", "origin", *missing)
    if not has(repo, head):
        raise Trouble(f"Pull request {number} changed while I was reading it. Try again.")
    start = run(repo, "merge-base", base, head).decode().strip()
    return {"id": f"pr-{number}", **about(pull), "body": (pull["body"] or "").strip()}, start, head


def web(repo: Path) -> str:
    """The address of the repository on github.com, or nothing if it isn't there."""
    try:
        name, address = github(repo), run(repo, "remote", "get-url", "origin").decode()
    except Trouble:
        return ""
    return f"https://github.com/{name}" if re.search(r"(^|[/@.])github\.com[:/]", address) else ""


TRAILER = re.compile(r"^([A-Z][\w-]*-[\w-]+: .*|-{3,})$")  # Co-authored-by: and the like, which say nothing about the change


def merges(repo: Path, commit: str, most: int | None = None) -> list[dict]:
    """What came to the branch that ends at a commit, newest first: one for each merge, and for each commit made on the branch itself.

    Git knows this without asking GitHub. `base` is the commit before it, or None for the first one there is."""
    out, address = [], web(repo)
    text = run(repo, "log", "--first-parent", "-z", "--format=%H%x1f%P%x1f%an%x1f%cI%x1f%B", *([f"-{most}"] if most else []), "--end-of-options", commit).decode("utf-8", "replace")
    for entry in filter(None, text.split("\0")):
        sha, parents, author, on, message = entry.split("\x1f", 4)
        parents, (title, *rest) = parents.split(), message.strip().split("\n") if message.strip() else [f"Commit {sha[:7]}"]
        rest = [line for line in rest if not TRAILER.match(line)]
        number = None
        if len(parents) > 1:
            author = run(repo, "log", "-1", "--format=%an", parents[1]).decode("utf-8", "replace").strip() or author  # whose work it is, not who merged it
            done = run(repo, "log", "--no-merges", "--reverse", "--format=%s", f"{parents[0]}..{sha}").decode("utf-8", "replace").splitlines()
            if found := re.match(r"Merge pull request #(\d+) from \S+$", title):
                number, said = int(found[1]), [line for line in rest if line.strip()]
                title, rest = (said[0], said[1:]) if said else (title, [])
        else:
            if found := re.search(r"^(.+) \(#(\d+)\)$", title):
                title, number = found[1], int(found[2])
            done = [line[2:].strip() for line in rest if line.startswith("* ")]
        link = f"{address}/pull/{number}" if number else f"{address}/commit/{sha}"
        out.append({"id": f"merge-{sha[:12]}", "commit": sha, "base": parents[0] if parents else None, "number": number, "title": title.strip(), "author": author, "on": on,
                    "state": "merged" if number or len(parents) > 1 else "committed", "draft": False, "url": link if address else "", "body": "\n".join(rest).strip(), "done": done[:50]})
    return out


def nothing(repo: Path) -> str:
    """The version before the first commit: a folder with no files in it."""
    return run(repo, "hash-object", "-t", "tree", "--stdin", given=b"").decode().strip()


def safe(path: str) -> bool:
    """Whether a path from the repository stays inside the folder it is written to, and out of the way of what is kept there."""
    parts = [part.casefold() for part in PurePosixPath(path).parts]
    return bool(parts) and not path.startswith("/") and not {"..", ".git", HIDDEN} & set(parts)


def copy_out(repo: Path, commit: str, to: Path) -> None:
    """Write a version's files to a folder. Links are left out, because they could point anywhere on this computer."""
    listed = []
    for line in run(repo, "ls-tree", "-r", "-l", "-z", "--full-tree", commit).decode("utf-8", "surrogateescape").split("\0"):
        if not line:
            continue
        (mode, kind, sha, size), path = line.split("\t", 1)[0].split(), line.split("\t", 1)[1]
        if kind == "blob" and mode in ("100644", "100755") and int(size) <= LARGEST and safe(path):
            listed.append((sha, path))
    out, at = run(repo, "cat-file", "--batch", given="".join(f"{sha}\n" for sha, _ in listed).encode()), 0
    for _, path in listed:
        end = out.index(b"\n", at)
        size = int(out[at:end].split()[2])
        target = to / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(out[end + 1 : end + 1 + size])
        at = end + 2 + size


def have_root(copy: Path, root: Path) -> None:
    """Make sure the city's root is a folder in a copy. A version from before there was any code has none, or a file of that name."""
    at = copy
    for part in root.parts:
        at /= part
        if at.is_file():
            at.unlink()
        at.mkdir(exist_ok=True)


# ---- what is different ----
def files_changed(repo: Path, base: str, head: str) -> list[dict]:
    """Every file that is different, with how many lines were put in and taken out. `was` is the old name of one that moved."""
    out, parts = [], run(repo, "diff", "--no-ext-diff", "--no-textconv", "-M", "--name-status", "-z", base, head).decode("utf-8", "replace").split("\0")
    while len(parts) > 1:
        kind = parts.pop(0)[0]
        was = parts.pop(0) if kind in "RC" else None
        path = parts.pop(0)
        out.append({"path": path, "status": {"A": "new", "D": "gone", "R": "moved", "C": "new"}.get(kind, "changed"), **({"was": was} if kind == "R" else {})})
    for file in out:
        rows = file["rows"] = difference(repo, base, head, file.get("was"), file["path"])
        file["plus"], file["minus"] = (sum(r[0] == sign for r in rows) for sign in "+-")
    return out


def difference(repo: Path, base: str, head: str, was: str | None, path: str) -> list[list]:
    """The changes to one file as rows of [sign, old line, new line, text]. A row with the sign @ stands for lines left out."""
    text = run(repo, "diff", "--no-ext-diff", "--no-textconv", "--no-color", "-M", "-U3", base, head, "--", *(f":(literal,top){p}" for p in (was, path) if p)).decode("utf-8", "replace")
    rows, old, new, inside = [], 0, 0, False
    for line in text.split("\n"):
        if found := re.match(r"@@ -(\d+)(?:,\d+)? \+(\d+)", line):
            old, new, inside = int(found[1]), int(found[2]), True
            rows.append(["@", old, new, ""])
        elif inside and line[:1] in ("+", "-", " "):
            sign = line[0]
            rows.append([sign, old if sign != "+" else None, new if sign != "-" else None, line[1:].rstrip("\r")])
            old, new = old + (sign != "+"), new + (sign != "-")
    return rows


def name_of(fn: dict) -> str:
    return f"{fn['o']}.{fn['n']}" if fn.get("o") else fn["n"]


def keyed(module: dict) -> dict:
    """The functions of a module by name, and by which one it is when a name is used twice."""
    seen, out = Counter(), {}
    for i, fn in enumerate(module["fns"]):
        out[name_of(fn), seen[name_of(fn)]] = i
        seen[name_of(fn)] += 1
    return out


def own_text(module: dict, index: int | None = None) -> str:
    """The code of a function. For a class, or for the module itself (None), what is left without the functions in it."""
    lines, fns = module["source"].splitlines(), module["fns"]
    if any("at" in f for f in fns):  # the reader says exactly where each one is, because several can share a line
        begin, end = (0, len(module["source"])) if index is None else fns[index]["at"]
        left, at = "" if index is None else fns[index].get("pre", ""), begin  # const or export const, which it may share
        if index is not None and fns[index]["k"] != "class":
            return left + module["source"][begin:end]
        for a, b in sorted(f["at"] for i, f in enumerate(fns) if i != index and begin <= f["at"][0] and f["at"][1] <= end):
            if a >= at:
                left, at = left + module["source"][at:a], b
                if comma := re.match(r"\s*,", module["source"][at:end]):  # one of several in a const, as in const a = () => 1, b = 2
                    at += comma.end()
                elif left.rstrip().endswith(","):
                    left = left.rstrip()[:-1]
        left = re.sub(r"^\s*(export\s+)?(const|let|var)\s*;?\s*$", "", left + module["source"][at:end], flags=re.M)
        return "\n".join(line for line in left.splitlines() if line.strip(" \t;"))
    a, b = (1, len(lines)) if index is None else (fns[index]["a"], fns[index]["b"])
    if index is None or fns[index]["k"] == "class":
        inner = {n for i, f in enumerate(fns) if i != index and a <= f["a"] and f["b"] <= b for n in range(f["a"], f["b"] + 1)}
        return "\n".join(line for n, line in enumerate(lines[a - 1 : b], a) if n not in inner and line.strip())
    return "\n".join(lines[a - 1 : b])


def part_of(language: str, name: str):
    """A function that a language's reader offers for comparing: meaning, values or unreadable. None if it has none of its own."""
    return getattr(importlib.import_module(READERS[language]), name, None)


def meaning(text: str, language: str) -> str:
    """The code without its layout, and for Python and JavaScript without its comments and descriptions, so that a change of words is not taken for a change of behaviour."""
    if own := part_of(language, "meaning"):
        return own(text)
    if language == "python":
        try:
            tree = ast.parse(textwrap.dedent(text))
        except SyntaxError:  # a class whose methods were taken out may have nothing left in it
            try:
                tree = ast.parse(textwrap.dedent(text) + "\n    pass")
            except SyntaxError:
                return " ".join(text.split())
        for node in ast.walk(tree):
            body = getattr(node, "body", None)
            if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) and body and isinstance(body[0], ast.Expr) and isinstance(getattr(body[0], "value", None), ast.Constant) and isinstance(body[0].value.value, str):
                node.body = body[1:]
            if isinstance(node, ast.ClassDef):
                node.body = [n for n in node.body if not isinstance(n, ast.Pass)]
        return ast.dump(tree)
    return " ".join(text.split())


def compared(before: str, after: str, language: str) -> str:
    """'same', 'words' if only comments, descriptions or layout are different, or 'changed'."""
    if before == after:
        return "same"
    return "words" if meaning(before, language) == meaning(after, language) else "changed"


def values(module: dict, language: str) -> dict[str, str]:
    """The names a module sets outside its functions, and what to."""
    if own := part_of(language, "values"):
        return own(module["source"])
    if language == "python":
        out = {}
        for node in ast.parse(module["source"]).body:
            targets = node.targets if isinstance(node, ast.Assign) else [node.target] if isinstance(node, (ast.AnnAssign, ast.AugAssign)) else []
            for name in (part.id for target in targets for part in ast.walk(target) if isinstance(part, ast.Name)):
                out[name] = out.get(name, "") + ast.dump(node)
        return out
    return {name: " ".join(value.split()) for name, value in re.findall(r"^(?:pub(?:\([^)]*\))? )?(?:const|static) (?:mut )?(\w+)([^;]*);", own_text(module), re.M)}


class Difference:
    """What became of every module, function and route. before and after are what a reader returns; moved gives the old name of a module by its new one.
    unread are the modules of which only one version could be read. Nothing is claimed about what they do or who uses them."""

    def __init__(self, before: dict, after: dict, moved: dict[str, str], unread: frozenset | set = frozenset()):
        self.unread = unread
        self.before, self.after, self.moved = before, after, moved
        self.now = {was: now for now, was in moved.items()}
        self.fns, self.top = {}, {}  # (module, index) -> its status, for each function of the new version, and module -> the same for its own lines
        self.modules = {key: found for key in after if (found := self.module(key))}
        for key in set(before) - set(after):
            self.modules[key] = {"status": "unread" if key in unread else "gone", "fns": [], **({"now": self.now[key]} if key in self.now else {})}
        self.reset = {}  # module -> the names it sets to something else now
        for key, module in after.items():
            if self.top[key] == "changed" and key not in unread:
                then, now = values(before[moved.get(key, key)], language_of(moved.get(key, key))), values(module, language_of(key))
                self.reset[key] = {name for name in then if name in now and then[name] != now[name]}
                if self.reset[key]:
                    self.modules[key]["sets"] = sorted(self.reset[key])
        self.routes = self.find_routes()
        self.touched = self.find_touched()
        self.unsure = {key: there for key in after if (there := sorted({*after[key]["out"], *before.get(moved.get(key, key), {"out": []})["out"]} & set(unread)))}

    def module(self, key: str) -> dict | None:
        new, was = self.after[key], self.moved.get(key, key)
        old = self.before.get(was)
        if not old:
            for i in range(len(new["fns"])):
                self.fns[key, i] = "new"
            self.top[key] = "new"
            return {"status": "changed", "unread": True, "fns": []} if key in self.unread else {"status": "new", "fns": []}
        then, fns = keyed(old), []
        for name, i in keyed(new).items():
            j = then.pop(name, None)
            status = self.fns[key, i] = "new" if j is None else compared(own_text(old, j), own_text(new, i), language_of(key))
            if status != "same":
                fns.append({"i": i, "status": status, **({} if j is None else {"was": [old["fns"][j]["a"], old["fns"][j]["b"]], **self.told(old["fns"][j], new["fns"][i])})})
        fns += [{"name": name_of(old["fns"][j]), "status": "gone", "was": [old["fns"][j]["a"], old["fns"][j]["b"]]} for j in then.values()]
        top = self.top[key] = compared(own_text(old), own_text(new), language_of(key))
        if was != key:
            return {"status": "new", "was": was, "fns": fns, "top": top}
        if not fns and top == "same" and old["source"] == new["source"]:
            return None
        quiet = all(f["status"] == "words" for f in fns) and top in ("same", "words")
        return {"status": "words" if quiet else "changed", "fns": fns, "top": top}

    def acts_differently(self) -> set:
        """The functions that changed in more than words. Making a new one of a class is running its __init__, so the class counts when that changes."""
        changed = {who for who, status in self.fns.items() if status == "changed"}
        made = {(key, self.after[key]["fns"][i].get("o")) for key, i in changed if self.after[key]["fns"][i]["n"] in MAKERS}
        return changed | {(key, i) for key, module in self.after.items() for i, f in enumerate(module["fns"]) if f["k"] == "class" and (key, f["n"]) in made}

    def told(self, old: dict, new: dict) -> dict:
        """What a changed function can say about it: what it was given and gave back before, and which calls it starts and stops making."""
        calls = [{name_of(modules[to]["fns"][at]) for to, at in fn.get("uses", []) if to not in self.unread} for modules, fn in ((self.before, old), (self.after, new))]
        out = {"starts": sorted(calls[1] - calls[0]), "stops": sorted(calls[0] - calls[1])} if new["k"] != "class" else {}
        if old.get("p", []) != new.get("p", []):
            out["took"] = old.get("p", [])
        if old.get("r") != new.get("r"):
            out["gave"] = old.get("r", "")
        return {k: v for k, v in out.items() if v or k in ("took", "gave")}

    # ---- routes: one module using another ----
    def calls(self, modules: dict, a: str, b: str) -> dict:
        """The calls from one module to another, as (caller, callee) by name, each with the lines of the caller that name the callee."""
        out, module = {}, modules[a]
        for i, uses in [(None, module.get("uses", [])), *((i, f.get("uses", [])) for i, f in enumerate(module["fns"]))]:
            if i is not None and module["fns"][i]["k"] == "class":
                continue  # its methods speak for themselves
            for to, at in uses:
                if to == b:
                    fn = modules[b]["fns"][at]
                    found = [" ".join(line.split()) for line in own_text(module, i).splitlines() if re.search(rf"(?<![\w$]){re.escape(fn['n'])}(?![\w$])", line)]
                    out["its first lines" if i is None else name_of(module["fns"][i]), name_of(fn)] = Counter(found)
        return out

    def find_routes(self) -> list[dict]:
        old = {(a, b) for a, m in self.before.items() for b in m["out"]}
        new = {(a, b) for a, m in self.after.items() for b in m["out"]}
        out, changed = [], self.acts_differently()
        for a, b in sorted((a, b) for a, b in old | new if not {a, b} & self.unread):
            then, now = self.calls(self.before, a, b) if (a, b) in old else {}, self.calls(self.after, a, b) if (a, b) in new else {}
            took = [set(m[a].get("took", {}).get(b, [])) if (a, b) in there else set() for m, there in ((self.before, old), (self.after, new))]
            route = {"from": a, "to": b, "new": [list(c) for c in now if c not in then], "gone": [list(c) for c in then if c not in now],
                     "asked": [list(c) for c in now if c in then and now[c] != then[c]], "answers": [], "takes": sorted(took[1] - took[0]), "drops": sorted(took[0] - took[1])}
            if (a, b) in old and (a, b) in new:
                there = {name_of(self.after[b]["fns"][i]) for m, i in changed if m == b}
                route["answers"] = sorted({callee for _, callee in now if callee in there} | took[1] & self.reset.get(b, set()))
                if not any(route[k] for k in ("new", "gone", "asked", "answers", "takes", "drops")):
                    continue
                route["status"] = "changed"
            else:
                route["status"] = "new" if (a, b) in new else "gone"
            out.append(route)
        return out

    # ---- people whose own code stays the same, but who rely on something that doesn't ----
    def find_touched(self) -> dict[str, list]:
        """For each module, its unchanged functions that reach a change, with how many calls away it is, whom they call to get there, and what changes at the end."""
        callers = {}
        for key, module in self.after.items():
            for i, uses in [(-1, module.get("uses", [])), *((i, f.get("uses", [])) for i, f in enumerate(module["fns"]))]:
                for to, at in uses:
                    callers.setdefault((to, at), []).append((key, i))
            for i, fn in enumerate(module["fns"]):  # making a new one of a class runs its __init__
                if fn["n"] in MAKERS and (made := keyed(module).get((fn.get("o"), 0))) is not None:
                    callers.setdefault((key, i), []).append((key, made))
        still = lambda who: (self.top[who[0]] if who[1] < 0 else self.fns[who]) in ("same", "words")  # noqa: E731
        ends = sorted(self.acts_differently())
        found, todo = {}, deque((end, 0, None, end) for end in ends)
        for key, i, lost in self.stranded():
            found[key, i] = {"fn": i, "steps": 1, "lost": lost}
            todo.append(((key, i), 1, None, None))
        for key, i, there, name in self.using_reset():
            if (key, i) not in found:
                found[key, i] = {"fn": i, "steps": 1, "on": name, "end": [there, -1]}
                todo.append(((key, i), 1, None, (there, -1)))
        while todo:
            at, steps, _, end = todo.popleft()
            for who in callers.get(at, []):
                if still(who) and who not in found and who != at:
                    root = end or at
                    found[who] = {"fn": who[1], "steps": steps + 1, "by": list(at), "end": list(root)}
                    todo.append((who, steps + 1, at, root))
        out = {}
        for (key, _), about_it in found.items():
            out.setdefault(key, []).append(about_it)
        return out

    def using_reset(self) -> list:
        """Functions that stay the same but use a name that is set to something else now, in their own module or taken from another."""
        out = []
        for key, module in self.after.items():
            names = [(key, name) for name in sorted(self.reset.get(key, ()))] + [(to, name) for to, took in module.get("took", {}).items() for name in sorted(self.reset.get(to, set()) & set(took))]
            for i, fn in enumerate(module["fns"]):
                if self.fns[key, i] in ("same", "words") and fn["k"] != "class":
                    text = own_text(module, i)
                    out += [(key, i, there, name) for there, name in names if re.search(rf"(?:(?<![\w.$])|(?<=\.\.\.)){re.escape(name)}(?![\w$])", text)][:1]
        return out

    def stranded(self) -> list:
        """Functions that stay the same but called something that is taken away, with nothing of that name left for them to reach."""
        out = []
        for key, module in self.after.items():
            old = self.before.get(self.moved.get(key, key))
            if not old:
                continue
            then = keyed(old)
            for name, i in keyed(module).items():
                if self.fns[key, i] not in ("same", "words") or name not in then or module["fns"][i]["k"] == "class":
                    continue
                had = {(to, name_of(self.before[to]["fns"][at])) for to, at in old["fns"][then[name]].get("uses", [])}
                has_now = {name_of(self.after[to]["fns"][at]).split(".")[-1] for to, at in module["fns"][i].get("uses", [])}
                for to, called in sorted(h for h in had if h[0] not in self.unread):
                    there = self.after.get(self.now.get(to, to))
                    if called.split(".")[-1] not in has_now and (not there or called not in {name_of(f) for f in there["fns"]}):
                        out.append((key, i, called))
                        break
        return out


# ---- the city of a change ----
def build(folder: Path, change: dict, base: str, head: str, data: Path | None = None) -> Path:
    """Write the city that shows what is different between two commits, and return where it is."""
    out = (data or HERE / "data") / folder.name / "changes" / change["id"]
    conf = json.loads((folder / "city.json").read_text())
    repo = (folder / Path(conf["repo"]).expanduser()).resolve()
    top = Path(run(repo, "rev-parse", "--show-toplevel").decode().strip())
    within = repo.relative_to(top.resolve())  # the city's repo folder may sit inside a larger repository
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent, prefix=".making-") as room:
        made = Path(room)
        for commit, name in ((base, "before"), (head, "after")):
            (made / HIDDEN / name).mkdir(parents=True)
            copy_out(top, commit, made / HIDDEN / name)
            have_root(made / HIDDEN / name, within / conf["root"])
        old = City(folder, (made / HIDDEN / "before" / within, base))
        new = City(folder, (made / HIDDEN / "after" / within, head))
        write(new, old, change, files_changed(top, base, head), within, base, head, made)
        shutil.rmtree(made / HIDDEN / "before")
        shutil.rmtree(out, ignore_errors=True)
        out.mkdir()
        for part in made.iterdir():
            part.replace(out / part.name)
    (out / "repo.json").write_text(json.dumps({"path": str(out / HIDDEN / "after" / within), "of": str(repo)}))  # where serve.py sends Claude to look, and whose rules it keeps
    return out


# Files that have no functions to show, and what to call them.
PLAIN = {"document": "md rst txt adoc pdf", "web page": "html htm", "style sheet": "css scss sass less", "settings or data file": "json yaml yml toml ini cfg conf lock xml csv tsv env properties gitignore gitattributes dockerignore editorconfig",
         "picture": "png jpg jpeg gif svg webp ico avif", "3D model": "glb gltf blend obj"}
OTHERS = {"TypeScript": "ts tsx mts cts", "Go": "go", "Java": "java", "Kotlin": "kt kts", "Ruby": "rb", "PHP": "php", "C": "c h", "C++": "cc cpp cxx hpp hh", "C#": "cs", "Swift": "swift", "Scala": "scala",
          "Shell": "sh bash zsh", "SQL": "sql", "Vue": "vue", "Svelte": "svelte", "XQuery": "xqy xq xquery", "server-side JavaScript": "sjs", "Terraform": "tf", "Lua": "lua", "Dart": "dart", "Elixir": "ex exs"}
NAMES = {"python": "Python", "rust": "Rust", "javascript": "JavaScript"}


REASONS = {"outside": "outside the city's root", "unknown": "a language that can't be read yet", "unset": "a language that isn't in \"language\" in city.json", "large": "a link, or too large",
           "skipped": "in a folder that is left out", "broken": "can't be parsed", "passes": "only passes names on"}


def left_out(path: str, name: str | None, city: City) -> dict:
    """What a file without a building is, and why it has none. name is its path from the city's root, or None if it is outside. changes.js has the words."""
    last = PurePosixPath(path).name.lower()
    suffix = last.rpartition(".")[2]
    if kind := next((kind for kind, all_of in PLAIN.items() if suffix in all_of.split()), None):
        return {"is": kind, "why": "plain"}
    language = SUFFIXES.get(f".{suffix}")
    kind = NAMES.get(language) or next((kind for kind, all_of in OTHERS.items() if suffix in all_of.split()), None)
    if not kind:
        return {"is": "other file", "why": "plain"}
    if name is None:
        why = "outside"
    elif not language:
        why = "unknown"
    elif language not in city.languages:
        why = "unset"
    elif not (city.root / name).is_file():
        why = "large"
    elif set(PurePosixPath(name).parts[:-1]) & importlib.import_module(READERS[language]).SKIP or any(part.startswith(".") for part in PurePosixPath(name).parts) or last.endswith(".min.js"):
        why = "skipped"
    else:
        why = "broken" if broken(city, name) else "passes"
    return {"is": kind, "why": why}


def broken(city: City, name: str) -> bool:
    """Whether a file is there but can't be parsed. Files in Rust are drawn all the same."""
    path, language = city.root / name, SUFFIXES.get(PurePosixPath(name).suffix)
    if language not in city.languages or language == "rust" or not path.is_file():
        return False
    source = path.read_text(encoding="utf-8", errors="replace")
    if own := part_of(language, "unreadable"):
        return own(source)
    try:
        ast.parse(source)
    except (SyntaxError, ValueError):
        return True
    return False


def tell_apart(old: City, new: City, files: list, within: Path) -> tuple[Difference, str]:
    """What is different between two versions of a city, and where the city's root is in the repository, as the start of a path."""
    prefix = (within / new.conf["root"]).as_posix().removeprefix("./")
    prefix = "" if prefix in (".", "") else f"{prefix}/"
    paths = {f["path"].removeprefix(prefix): f for f in files if f["path"].startswith(prefix)}
    moved = {now: f["was"].removeprefix(prefix) for now, f in paths.items() if "was" in f and now in new.modules and f["was"].removeprefix(prefix) in old.modules}
    # A file that is in both versions but has a building in only one may be there and impossible to read in the other.
    still = {name: name for name, f in paths.items() if f["status"] == "changed"} | {f["was"].removeprefix(prefix): now for now, f in paths.items() if "was" in f and now not in new.modules}
    unread = {key for key, now in still.items() if (key in old.modules) != (key in new.modules) and broken(*((new, now) if key in old.modules else (old, key)))}
    return Difference(old.modules, new.modules, moved, unread), prefix


def keep_lines(files: list, found: Difference, known: set, prefix: str, old: City, new: City, folder: Path, name: str = "") -> None:
    """Write the changed lines of every file for the page, and say on each building and file where they are."""
    for i, file in enumerate(files):
        rows, key = file.pop("rows"), file["path"].removeprefix(prefix) if file["path"].startswith(prefix) else None
        file["diff"] = f"{name}{i}.json"
        (folder / file["diff"]).write_text(json.dumps({"path": file["path"], "rows": rows[:LONGEST], "more": max(0, len(rows) - LONGEST)}, separators=(",", ":")))
        for one in (key, file["was"].removeprefix(prefix) if "was" in file else None):
            if one in found.modules:
                found.modules[one].update(plus=file["plus"], minus=file["minus"], diff=file["diff"])
        file["drawn"] = key in known
        if not file["drawn"]:
            file.update(left_out(file["path"], key, old if file["status"] == "gone" else new))


def measured(found: Difference, files: list) -> dict:
    """What the page is told about a change, besides who made it."""
    return {"modules": found.modules, "routes": found.routes, "touched": found.touched, "unsure": found.unsure, "elsewhere": [f for f in files if not f["drawn"]],
            "plus": sum(f["plus"] for f in files), "minus": sum(f["minus"] for f in files), "files": len(files)}


def write(new: City, old: City, change: dict, files: list, within: Path, base: str, head: str, made: Path) -> None:
    for city in (old, new):  # a recording is of the city as it is, not of a proposal
        city.stories = [{k: v for k, v in story.items() if k != "recording"} for story in city.stories]
    found, prefix = tell_apart(old, new, files, within)
    known = {**old.modules, **new.modules}
    plots = json.dumps(new.places.saved())
    old.build()
    new.build()
    # Lines that people wrote about the code, and that this change makes untrue.
    stale = [p for p in dict.fromkeys(new.problems) if p not in old.problems]
    new.places = Places(json.loads(plots))
    # What is taken away stays standing, so you can see what used to be there. It no longer has a part in anything.
    for key in set(old.modules) - set(new.modules):
        new.modules[key] = {**old.modules[key], "out": [], "in": [], "uses": [], "took": {}, "libs": [], "tests": 0, "exported": False, "fns": [{k: v for k, v in f.items() if k != "uses"} for f in old.modules[key]["fns"]]}
    world = new.build()
    for folder in ("src", "diff"):
        (made / folder).mkdir()
    for key, module in new.modules.items():
        (made / "src" / (key.replace("/", "__") + ".txt")).write_text(module["source"], encoding="utf-8")
    for name, path in new.extra.items():
        (made / "src" / name).write_text(path.read_text(), encoding="utf-8")
    keep_lines(files, found, set(known), prefix, old, new, made / "diff")
    world.update(stories=[], levers=[], traffic=None, change={**change, "base": base[:7], "head": head[:7], **measured(found, files), "stale": stale})
    (made / "world.json").write_text(json.dumps(world, separators=(",", ":")))
    tell_claude(change, files, new.repo, within, new.home, base, head)


def numbered(diff: bytes, gone: bool = False) -> bytes:
    """A diff with each line's number in the new file in front, or in the old one if the file is gone: Claude names lines by what it reads."""
    out, at, left = [], 0, [0, 0]
    for line in diff.split(b"\n"):
        found = re.match(rb"@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@", line) if left == [0, 0] else None
        if found:
            at, left = int(found[1 if gone else 3]), [int(found[2] or 1), int(found[4] or 1)]
        elif left != [0, 0] and line[:1] in (b" ", b"+", b"-"):
            counts = line[:1] != (b"+" if gone else b"-")
            out.append((b"%6d " % at if counts else b" " * 7) + line)
            at += counts
            left = [left[0] - (line[:1] != b"+"), left[1] - (line[:1] != b"-")]
            continue
        out.append(line)
    return b"\n".join(out)


def tell_claude(change: dict, files: list, copy: Path, within: Path, repo: Path, base: str, head: str) -> None:
    """Put the change itself in the copy of the code, where Claude can read it.

    Each file's changes go in a file with the same name and path, so that a rule that keeps the file private can keep them private too
    (see kept_private in serve.py). For the same reason, a file that moved is one that went and one that came.
    """
    folder, top = copy / HIDDEN, Path(run(repo, "rev-parse", "--show-toplevel").decode().strip())
    folder.mkdir()
    parts = run(top, "diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-status", "-z", base, head).decode("utf-8", "surrogateescape").split("\0")
    inside = "" if within == Path(".") else f"{within.as_posix()}/"
    for kind, path in zip(parts[::2], parts[1::2]):
        name = path.removeprefix(inside)
        if path.startswith(inside) and safe(name):
            target = folder / (GONE if kind == "D" else CHANGED) / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(numbered(run(top, "diff", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", base, head, "--", f":(literal,top){path}"), kind == "D"))
    said = f"# {change['title']}\n\nBy {change.get('author', 'someone')}. State: {change['state']}.\n\n## What its author wrote\n\n{change.get('body') or 'Nothing.'}\n\n## Files\n\n"
    (folder / "about.md").write_text(said + "".join(f"- {f['path']}: {f['status']}, {f['plus']} lines in, {f['minus']} out\n" for f in files), encoding="utf-8")


def is_number(text: str) -> bool:
    """Whether this is the number of a pull request. A commit can be all digits too, but not a short one."""
    return re.fullmatch(r"[0-9]{1,6}", text) is not None


def make(folder: Path, args: list[str], data: Path | None = None) -> tuple[Path, dict]:
    repo = (folder / Path(json.loads((folder / "city.json").read_text())["repo"]).expanduser()).resolve()
    if len(args) == 1 and is_number(args[0]):
        change, base, head = pull_request(repo, int(args[0]))
    elif len(args) == 1:
        head = commit_of(repo, args[0])
        change = merges(repo, head, 1)[0]
        base = change["base"] or nothing(repo)
        change["body"] = change["body"] or "\n".join(f"- {line}" for line in change["done"])
    else:
        base, head = (commit_of(repo, name) for name in args)
        base = run(repo, "merge-base", base, head).decode().strip()
        slug = re.sub(r"[^\w.-]+", "-", "..".join(args)).strip(".-") or "change"
        change = {"id": slug, "title": f"From {args[0]} to {args[1]}", "state": "compared", "body": ""}
    if base == head:
        raise Trouble("There is no difference between the two.")
    return build(folder, change, base, head, data), change


def main() -> None:
    args = sys.argv[1:]
    if len(args) not in (2, 3):
        sys.exit(__doc__)
    folder = Path(args[0]).resolve()
    fetch_parsers(folder)
    try:
        out, change = make(folder, args[1:])
    except Trouble as problem:
        sys.exit(str(problem))
    except ModuleNotFoundError as missing:
        sys.exit(f"Reading this language needs {missing.name}, which isn't here. README.md says how to get it, under Rust and JavaScript.")
    found = json.loads((out / "world.json").read_text())["change"]
    counts = Counter(m["status"] for m in found["modules"].values()), Counter(r["status"] for r in found["routes"])
    print(f"{change['title']}: {found['files']} files, {found['plus']} lines in, {found['minus']} out")
    for name, count in zip(("buildings", "routes"), counts):
        print(f"  {name}: {', '.join(f'{n} {status}' for status, n in count.items()) or 'none'}")
    print(f"  unchanged, but relying on something that changes: {sum(len(t) for t in found['touched'].values())} functions in {len(found['touched'])} buildings")
    print(f"  without a building: {len(found['elsewhere'])} files")
    for file in found["elsewhere"]:
        print(f"    {file['path']}: {file['is']}{'' if file['why'] == 'plain' else ', ' + REASONS[file['why']]}")
    for problem in found["stale"]:
        print(f"  no longer true: {problem}")
    print(f"Open http://localhost:8767/?city={folder.name}&change={change['id']} (with the port you gave serve.py, if you chose one)")


if __name__ == "__main__":
    main()
