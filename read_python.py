"""Read a Python package: its modules, what is in them, who imports whom and who calls on whom.

A reader for another language needs one function with the same shape as ``read``.
"""

import ast
import sys
from pathlib import Path

SKIP = {".code-worlds", ".venv", "venv", "node_modules", "__pycache__", "tests", "test", "build", "dist"}
FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)
QUIET = {"property", "staticmethod", "classmethod", "dataclass", "abstractmethod", "override", "wraps", "lru_cache", "cache", "cached_property"}


def first_paragraph(node) -> str:
    text = ast.get_docstring(node) or ""
    return " ".join(text.split("\n\n")[0].split())


def short(node, most: int) -> str:
    text = ast.unparse(node)
    return text if len(text) <= most else text[: most - 3] + "..."


def way_in(decorator) -> str:
    """How a framework reaches a function, such as @router.post('/upload'). Empty for a decorator that says nothing about that."""
    called = decorator.func if isinstance(decorator, ast.Call) else decorator
    last = called.attr if isinstance(called, ast.Attribute) else getattr(called, "id", "")
    if last in QUIET or isinstance(called, ast.Attribute) and called.attr in ("setter", "deleter"):
        return ""
    first = decorator.args[:1] if isinstance(decorator, ast.Call) else []
    return f"@{ast.unparse(called)}" + (f"({short(first[0], 60)})" if first else "")


def read_module(path: Path) -> tuple[dict, ast.AST]:
    source = path.read_text(encoding="utf-8", errors="replace")
    tree = ast.parse(source)
    functions = []

    def visit(body, owner=""):
        for node in body:
            if isinstance(node, ast.ClassDef):
                functions.append({"n": node.name, "k": "class", "a": node.lineno, "b": node.end_lineno, "d": first_paragraph(node)[:260], "node": node})
                visit(node.body, node.name)
            elif isinstance(node, FUNCTIONS):
                start = min([node.lineno, *(d.lineno for d in node.decorator_list)])
                about = {"n": node.name, "k": "method" if owner else "function", "o": owner, "a": start, "b": node.end_lineno, "d": first_paragraph(node)[:260], "node": node}
                given = [a.arg for a in [*node.args.posonlyargs, *node.args.args, *node.args.kwonlyargs] if a.arg not in ("self", "cls")]
                if given:
                    about["p"] = given
                if node.returns and ast.unparse(node.returns) != "None":
                    about["r"] = short(node.returns, 70)
                if ways := [w for w in map(way_in, node.decorator_list) if w]:
                    about["via"] = ways[0]
                functions.append(about)

    visit(tree.body)
    return {"source": source, "lines": len(source.splitlines()), "doc": first_paragraph(tree), "fns": functions}, tree


class Imports:
    """Follows import statements to the modules of this package.

    ``package`` is the name the code uses for the root folder, or "" when it imports from the root directly.
    """

    def __init__(self, known: set[str], package: str):
        self.known, self.package = known, package
        self.passed_on = {}  # what each package's __init__.py passes on: folder parts -> {name: (module, name there)}

    def module(self, parts) -> str | None:
        name = "/".join(parts) + ".py"
        return name if parts and name in self.known else None

    def inside(self, parts):
        """The path below the root, or None for somebody else's package."""
        if not self.package:
            return parts
        parts = parts[1:] if parts[:1] == ["src"] else parts
        return parts[1:] if parts[:1] == [self.package] else None

    def names(self, tree, here: tuple):
        """Each name imported from this package, imports inside functions included, as (local name, module, name there or None)."""
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom):
                module = node.module.split(".") if node.module else []
                base = [*here[: len(here) - (node.level - 1)], *module] if node.level else self.inside(module)
                if base is None:
                    continue
                for alias in node.names:
                    local = alias.asname or alias.name
                    if whole := self.module([*base, alias.name]):
                        yield local, whole, None
                    elif part := self.module(base):
                        yield local, part, alias.name
                    elif found := self.passed_on.get(tuple(base), {}).get(alias.name):
                        yield local, *found
            elif isinstance(node, ast.Import):
                for alias in node.names:
                    parts = self.inside(alias.name.split(".")) or []
                    if whole := self.module(parts):
                        yield alias.asname or alias.name, whole, None

    def libraries(self, tree) -> set[str]:
        """Packages from outside: neither this one nor Python's own."""
        found = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                found |= {a.name.split(".")[0] for a in node.names if self.inside(a.name.split(".")) is None or not self.package}
            elif isinstance(node, ast.ImportFrom) and not node.level and node.module and (self.inside(node.module.split(".")) is None or not self.package):
                found.add(node.module.split(".")[0])
        ours = {k.split("/")[0].removesuffix(".py") for k in self.known} if not self.package else set()
        return found - ours - set(sys.stdlib_module_names) - {"src", self.package}


class Calls:
    """Who calls on whom, worked out from names, annotations and constructors. What can't be known for certain is left out."""

    def __init__(self, modules: dict, names: dict):
        self.fns = {key: m["fns"] for key, m in modules.items()}
        self.at = {key: {(f.get("o", ""), f["n"]): i for i, f in reversed(list(enumerate(m["fns"])))} for key, m in modules.items()}
        self.names, self.fields = names, {}
        self.busy = set()

    # A thing is ("module", key), ("class", key, name), ("function", key, owner, name) or ("one", key, class name): an object of that class.
    def named(self, key, name, depth=0):
        if ("", name) in self.at[key]:
            entry = self.fns[key][self.at[key]["", name]]
            return ("class", key, name) if entry["k"] == "class" else ("function", key, "", name)
        if name in self.names[key] and depth < 6:
            module, there = self.names[key][name]
            return ("module", module) if there is None else self.named(module, there, depth + 1)
        return None

    def method(self, key, owner, name, depth=0):
        if (owner, name) in self.at[key]:
            return ("function", key, owner, name)
        index = self.at[key].get(("", owner))
        for base in self.fns[key][index]["node"].bases if index is not None and depth < 6 else []:
            found = self.thing(base, key, {}, "")
            if found and found[0] == "class" and (inherited := self.method(found[1], found[2], name, depth + 1)):
                return inherited
        return None

    def told(self, note, key):
        """The class of ours that an annotation names, seen through Optional and ``| None``."""
        if isinstance(note, ast.Constant) and isinstance(note.value, str):
            try:
                note = ast.parse(note.value, mode="eval").body
            except SyntaxError:
                return None
        if isinstance(note, ast.BinOp):
            return self.told(note.left, key) or self.told(note.right, key)
        if isinstance(note, ast.Subscript) and ast.unparse(note.value).split(".")[-1] in ("Optional", "Annotated"):
            return self.told(note.slice.elts[0] if isinstance(note.slice, ast.Tuple) else note.slice, key)
        found = self.thing(note, key, {}, "") if isinstance(note, (ast.Name, ast.Attribute)) else None
        return ("one", *found[1:]) if found and found[0] == "class" else None

    def attributes(self, key, owner) -> dict:
        """What each self.x of a class holds, where that is one of our classes."""
        if (key, owner) in self.fields:
            return self.fields[key, owner]
        found = self.fields[key, owner] = {}
        for node in self.fns[key][self.at[key]["", owner]]["node"].body:
            if isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name) and (kind := self.told(node.annotation, key)):
                found[node.target.id] = kind
            if isinstance(node, FUNCTIONS):
                scope = self.scope(node, key, owner)
                for part in ast.walk(node):
                    targets = part.targets if isinstance(part, ast.Assign) else [part.target] if isinstance(part, ast.AnnAssign) else []
                    for target in targets:
                        if isinstance(target, ast.Attribute) and isinstance(target.value, ast.Name) and target.value.id == "self" and target.attr not in found:
                            kind = self.told(part.annotation, key) if isinstance(part, ast.AnnAssign) else self.thing(part.value, key, scope, owner)
                            if kind and kind[0] == "one":
                                found[target.attr] = kind
        return found

    def scope(self, node, key, owner) -> dict:
        """What the local names of a function hold. None marks a name that hides one from outside."""
        args = [*node.args.posonlyargs, *node.args.args, *node.args.kwonlyargs, *filter(None, (node.args.vararg, node.args.kwarg))]
        known = {a.arg: self.told(a.annotation, key) if a.annotation else None for a in args}
        for part in ast.walk(node):
            if isinstance(part, ast.Name) and isinstance(part.ctx, ast.Store):
                known.setdefault(part.id, None)
        for part in ast.walk(node):
            if isinstance(part, ast.Assign) and len(part.targets) == 1 and isinstance(part.targets[0], ast.Name):
                name, value = part.targets[0].id, part.value
            elif isinstance(part, ast.withitem) and isinstance(part.optional_vars, ast.Name):
                name, value = part.optional_vars.id, part.context_expr
            else:
                continue
            kind = self.thing(value, key, known, owner)
            if kind and kind[0] == "one" and not known.get(name):
                known[name] = kind
        return known

    def thing(self, node, key, scope, owner):
        if isinstance(node, ast.Name):
            if node.id in ("self", "cls") and owner:
                return ("one", key, owner)
            return scope[node.id] if node.id in scope else self.named(key, node.id)
        if isinstance(node, ast.Attribute):
            if isinstance(node.value, ast.Call) and getattr(node.value.func, "id", "") == "super" and owner:
                index = self.at[key]["", owner]
                for base in self.fns[key][index]["node"].bases:
                    found = self.thing(base, key, {}, "")
                    if found and found[0] == "class" and (above := self.method(found[1], found[2], node.attr)):
                        return above
                return None
            on = self.thing(node.value, key, scope, owner)
            if not on:
                return None
            if on[0] == "module":
                return self.named(on[1], node.attr)
            if on[0] in ("class", "one"):
                return self.method(on[1], on[2], node.attr) or (self.attributes(on[1], on[2]).get(node.attr) if on[0] == "one" else None)
            return None
        if isinstance(node, ast.Await):
            return self.thing(node.value, key, scope, owner)
        if isinstance(node, ast.BoolOp):
            return next(filter(None, (self.thing(v, key, scope, owner) for v in node.values)), None)
        if isinstance(node, ast.IfExp):
            return self.thing(node.body, key, scope, owner) or self.thing(node.orelse, key, scope, owner)
        if isinstance(node, ast.Call):
            on = self.thing(node.func, key, scope, owner)
            if on and on[0] == "class":
                return ("one", *on[1:])
            if on and on[0] == "function":
                made = self.fns[on[1]][self.at[on[1]][on[2], on[3]]]["node"].returns
                return self.told(made, on[1]) if made is not None else None
        return None

    def uses(self, node, key, owner="", index=None) -> list:
        """The functions and classes this code calls on, in the order it first does, as [module, position]."""
        scope = self.scope(node, key, owner) if isinstance(node, FUNCTIONS) else {}
        found = []

        def visit(part):
            if isinstance(part, ast.ClassDef) and part is not node or isinstance(part, FUNCTIONS) and part is not node and isinstance(node, (ast.ClassDef, ast.Module)):
                if isinstance(node, ast.Module):
                    return  # it speaks for itself
                return
            for name, value in ast.iter_fields(part):
                if name in ("annotation", "returns"):
                    continue
                for child in value if isinstance(value, list) else [value]:
                    if isinstance(child, ast.AST):
                        visit(child)
            if isinstance(part, (ast.Name, ast.Attribute)) and isinstance(part.ctx, ast.Load):
                on = self.thing(part, key, scope, owner)
                if on and on[0] in ("class", "function"):
                    at = [on[1], self.at[on[1]][("", on[2]) if on[0] == "class" else (on[2], on[3])]]
                    if at not in found and at != [key, index]:
                        found.append(at)

        visit(node)
        return found


def read(root: Path, tests: Path | None, package: str) -> dict:
    """Every module under ``root``, keyed by its path from there."""
    files = [p for p in sorted(root.rglob("*.py")) if not SKIP & set(p.relative_to(root).parts[:-1])]
    modules, trees = {}, {}
    for path in files:
        if path.name == "__init__.py":
            continue
        key = path.relative_to(root).as_posix()
        try:
            modules[key], trees[key] = read_module(path)
        except SyntaxError as error:
            print(f"left out {key}: this Python can't parse it ({error.msg}, line {error.lineno})")
    imports = Imports(set(modules), package)
    fronts = []
    for path in files:
        if path.name == "__init__.py":
            try:
                fronts.append((path.relative_to(root).parts[:-1], ast.parse(path.read_text(encoding="utf-8", errors="replace"))))
            except SyntaxError as error:
                print(f"left out {path.relative_to(root).as_posix()}: this Python can't parse it ({error.msg}, line {error.lineno})")
    fronts.sort(key=lambda f: -len(f[0]))  # deepest first, so that names can be passed up
    for _ in fronts:  # and again while there is news, for names passed sideways or down
        before = dict(imports.passed_on)
        for here, tree in fronts:
            imports.passed_on[here] = {local: (module, there) for local, module, there in imports.names(tree, here)}
        if imports.passed_on == before:
            break
    names = {}
    for key, module in modules.items():
        found = list(imports.names(trees[key], tuple(key.split("/")[:-1])))
        names[key] = {local: (target, there) for local, target, there in found}
        module["out"] = sorted({target for _, target, _ in found} - {key})
        module["took"] = {t: sorted({there for _, target, there in found if target == t and there})[:4] for t in module["out"]}
        module["libs"] = sorted(imports.libraries(trees[key]))
        module["in"], module["tests"] = [], 0
    for key, module in modules.items():
        for target in module["out"]:
            modules[target]["in"].append(key)
    calls = Calls(modules, names)
    for key, module in modules.items():
        module["uses"] = calls.uses(trees[key], key)
        for index, fn in enumerate(module["fns"]):
            if uses := calls.uses(fn["node"], key, fn.get("o") or (fn["n"] if fn["k"] == "class" else ""), index):
                fn["uses"] = uses
    for module in modules.values():
        for fn in module["fns"]:
            del fn["node"]
    for _, tree in fronts:  # what a package re-exports counts as used
        for target in {target for _, target, _ in imports.names(tree, _)}:
            modules[target]["exported"] = True
    for path in tests.rglob("*.py") if tests else []:
        try:
            tree = ast.parse(path.read_text(encoding="utf-8", errors="replace"))
        except SyntaxError:
            continue
        for target in {target for _, target, _ in imports.names(tree, ())}:
            modules[target]["tests"] += 1
    return modules
