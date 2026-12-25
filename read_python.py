"""Read a Python package: its modules, what is in them, and who imports whom.

A reader for another language needs one function with the same shape as ``read``.
"""

import ast
from pathlib import Path

SKIP = {".venv", "venv", "node_modules", "__pycache__", "tests", "test", "build", "dist"}


def first_paragraph(node) -> str:
    text = ast.get_docstring(node) or ""
    return " ".join(text.split("\n\n")[0].split())


def read_module(path: Path) -> tuple[dict, ast.AST]:
    source = path.read_text(encoding="utf-8", errors="replace")
    tree = ast.parse(source)
    functions = []

    def visit(body, owner=""):
        for node in body:
            if isinstance(node, ast.ClassDef):
                functions.append({"n": node.name, "k": "class", "a": node.lineno, "b": node.end_lineno, "d": first_paragraph(node)[:260]})
                visit(node.body, node.name)
            elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                start = min([node.lineno, *(d.lineno for d in node.decorator_list)])
                functions.append({"n": node.name, "k": "method" if owner else "function", "o": owner, "a": start, "b": node.end_lineno, "d": first_paragraph(node)[:260]})

    visit(tree.body)
    return {"source": source, "lines": len(source.splitlines()), "doc": first_paragraph(tree), "fns": functions}, tree


def imported_modules(tree, here: tuple, known: set[str], package: str) -> set[str]:
    """Modules of this package that a file in folder ``here`` imports, including imports inside functions.

    ``package`` is the name the code uses for the root folder, or "" when it imports from the root directly.
    """
    found = set()

    def add(parts):
        for end in (len(parts), len(parts) - 1):
            name = "/".join(parts[:end]) + ".py"
            if end > 0 and name in known:
                found.add(name)
                return

    def inside(parts):
        """The path below the root, or None for somebody else's package."""
        if not package:
            return parts
        parts = parts[1:] if parts[:1] == ["src"] else parts
        return parts[1:] if parts[:1] == [package] else None

    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom):
            module = node.module.split(".") if node.module else []
            if node.level:
                base = [*here[: len(here) - (node.level - 1)], *module]
            else:
                base = inside(module)
                if base is None:
                    continue
            for alias in node.names:
                add([*base, alias.name])
        elif isinstance(node, ast.Import):
            for alias in node.names:
                add(inside(alias.name.split(".")) or [])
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
    known = set(modules)
    for key, module in modules.items():
        module["out"] = sorted(imported_modules(trees[key], tuple(key.split("/")[:-1]), known, package) - {key})
        module["in"], module["tests"] = [], 0
    for key, module in modules.items():
        for target in module["out"]:
            modules[target]["in"].append(key)
    for path in files:  # what a package re-exports counts as used
        if path.name == "__init__.py":
            for target in imported_modules(ast.parse(path.read_text(encoding="utf-8")), path.relative_to(root).parts[:-1], known, package):
                modules[target]["exported"] = True
    for path in tests.rglob("*.py") if tests else []:
        try:
            tree = ast.parse(path.read_text(encoding="utf-8", errors="replace"))
        except SyntaxError:
            continue
        for target in imported_modules(tree, (), known, package):
            modules[target]["tests"] += 1
    return modules
