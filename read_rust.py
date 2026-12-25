"""Read a Rust crate or a workspace of crates: its files, what is in them, and which uses which.

Needs a parser, so run extract.py with it:

    uv run --no-project --with tree-sitter --with tree-sitter-rust python extract.py <project folder>

A file that only declares modules and passes names on (most ``mod.rs`` and ``lib.rs`` files) gets no
building. Names that travel through it are followed to the file that defines them.
"""

import tomllib
from pathlib import Path

import tree_sitter_rust
from tree_sitter import Language, Parser

PARSER = Parser(Language(tree_sitter_rust.language()))
TYPES = {"struct_item": "struct", "enum_item": "enum", "trait_item": "trait", "union_item": "union"}
NAMED = {*TYPES, "function_item", "type_item", "const_item", "static_item", "macro_definition"}
SCOPED = {"scoped_identifier", "scoped_type_identifier"}
STEPS = {"identifier", "type_identifier", "crate", "self", "super"}
SKIP = {"target", ".git", "node_modules"}


def text(node) -> str:
    return node.text.decode("utf-8", errors="replace")


def field(node, name) -> str:
    child = node.child_by_field_name(name)
    return text(child) if child else ""


def doc_line(comment, inner: bool) -> str | None:
    """The words of a doc comment, or None for an ordinary one."""
    mark = comment.child_by_field_name("inner" if inner else "outer")
    body = comment.child_by_field_name("doc")
    return (text(body).strip() if body else "") if mark else None


def first_paragraph(lines: list[str]) -> str:
    kept = []
    for line in lines:
        if line:
            kept.append(line.lstrip("# ") if not kept else line)
        elif kept:
            break
    return " ".join(" ".join(kept).split())


def before(node) -> tuple[list, list]:
    """The doc lines and the attributes written above an item."""
    docs, attributes, at = [], [], node.prev_named_sibling
    while at and at.type in ("line_comment", "block_comment", "attribute_item"):
        if at.type == "attribute_item":
            attributes.append(at)
        elif (line := doc_line(at, inner=False)) is not None:
            docs.insert(0, line)
        at = at.prev_named_sibling
    return docs, attributes


def words(node) -> set[str]:
    """Every identifier below a node, macro and attribute arguments included."""
    found, todo = set(), [node]
    while todo:
        at = todo.pop()
        if at.type == "identifier":
            found.add(text(at))
        todo.extend(at.children)
    return found


def only_for_tests(node) -> bool:
    for attribute in before(node)[1]:
        found = words(attribute)
        if "test" in found and ("cfg" in found and "not" not in found or node.type == "function_item"):
            return True
    return False


def steps_of(node) -> list[str]:
    """a::b::c as a list, without type arguments."""
    if node.type in STEPS:
        return [text(node)]
    if node.type == "generic_type":
        return steps_of(node.child_by_field_name("type"))
    if node.type in SCOPED:
        path, name = node.child_by_field_name("path"), node.child_by_field_name("name")
        return [*(steps_of(path) if path else []), text(name)]
    return []


def use_tree(node, base: list[str]):
    """Each name a use declaration brings in, as (path, local name). The local name is "*" for a glob."""
    if node.type == "use_list":
        for child in node.named_children:
            yield from use_tree(child, base)
    elif node.type == "scoped_use_list":
        path = node.child_by_field_name("path")
        yield from use_tree(node.child_by_field_name("list"), [*base, *(steps_of(path) if path else [])])
    elif node.type == "use_as_clause":
        yield [*base, *steps_of(node.child_by_field_name("path"))], field(node, "alias")
    elif node.type == "use_wildcard":
        yield [*base, *(steps_of(node.named_children[0]) if node.named_children else [])], "*"
    elif parts := steps_of(node):
        if parts == ["self"] and base:
            yield base, base[-1]
        else:
            yield [*base, *parts], parts[-1]


class File:
    """One source file, read once."""

    def __init__(self, path: Path):
        self.source = path.read_text(encoding="utf-8", errors="replace")
        root = PARSER.parse(self.source.encode()).root_node
        self.broken = root.has_error
        self.functions, self.defines, self.children = [], set(), set()
        self.uses, self.passes_on, self.paths, self.test_paths = [], [], [], []
        self.tested = False
        docs = []
        for node in root.children:
            if node.type not in ("line_comment", "block_comment") or (line := doc_line(node, inner=True)) is None:
                if node.type not in ("line_comment", "block_comment", "inner_attribute_item"):
                    break
                continue
            docs.append(line)
        self.doc = first_paragraph(docs)
        self.items(root, "")
        self.walk(root, False)

    def items(self, body, owner: str) -> None:
        for node in body.named_children:
            if node.type == "foreign_mod_item" or only_for_tests(node):
                self.tested |= only_for_tests(node)
                continue
            if node.type in NAMED and not owner:
                self.defines.add(field(node, "name"))
            docs, attributes = before(node)
            place = {"a": min([node, *attributes], key=lambda n: n.start_point.row).start_point.row + 1, "b": node.end_point.row + 1, "d": first_paragraph(docs)[:260]}
            if node.type in TYPES:
                self.functions.append({"n": field(node, "name"), "k": "class", "w": TYPES[node.type], **place})
                if node.type == "trait_item":
                    self.items(node.child_by_field_name("body"), field(node, "name"))
            elif node.type == "function_item":
                self.functions.append({"n": field(node, "name"), "k": "method" if owner else "function", "o": owner, **place})
            elif node.type == "impl_item" and (inside := node.child_by_field_name("body")):
                self.items(inside, (steps_of(node.child_by_field_name("type")) or [field(node, "type")])[-1])
            elif node.type == "mod_item":
                if inside := node.child_by_field_name("body"):
                    self.items(inside, "")  # written inside this file, so it belongs to this building
                else:
                    self.children.add(field(node, "name"))

    def walk(self, node, testing: bool) -> None:
        """Collect every path the code mentions, keeping those in tests apart."""
        for child in node.named_children:
            inside = testing or (child.type in ("mod_item", "function_item", "use_declaration", "impl_item") and only_for_tests(child))
            if child.type == "use_declaration":
                found = list(use_tree(child.child_by_field_name("argument"), []))
                (self.test_paths if inside else self.paths).extend(path for path, _ in found)
                if not inside:
                    self.uses.extend(found)
                    if any(c.type == "visibility_modifier" for c in child.children):
                        self.passes_on.extend(found)
            elif child.type in SCOPED:
                (self.test_paths if inside else self.paths).append(steps_of(child))
                self.walk(child, inside)
            elif child.type == "token_tree":  # macro arguments come as loose tokens: glue a :: b back together
                run, last = [], None
                for token in [*child.children, None]:
                    if token and token.type in STEPS and (last == "::" or not run):
                        run.append(text(token))
                    elif not (token and token.type == "::" and run):
                        if len(run) > 1:
                            (self.test_paths if inside else self.paths).append(run)
                        run = [text(token)] if token and token.type in STEPS else []
                    last = token and token.type
                self.walk(child, inside)
            else:
                self.walk(child, inside)

    @property
    def only_declares(self) -> bool:
        return not self.functions and not self.defines and bool(self.children)


class Workspace:
    def __init__(self, root: Path):
        self.root, self.files, self.at, self.crates, self.test_files = root, {}, {}, {}, []
        manifests = [p for p in sorted(root.rglob("Cargo.toml")) if not SKIP & set(p.relative_to(root).parts)]
        for manifest in manifests:
            about = tomllib.loads(manifest.read_text())
            source = manifest.parent / "src"
            if "package" not in about or not source.is_dir():
                continue
            name = about.get("lib", {}).get("name", about["package"]["name"]).replace("-", "_")
            self.crates[name] = {"folder": manifest.parent, "needs": self.needs(about)}
            for path in sorted(source.rglob("*.rs")):
                key, steps = path.relative_to(root).as_posix(), list(path.relative_to(source).with_suffix("").parts)
                file = self.files[key] = File(path)
                file.crate, file.lines = name, len(file.source.splitlines())
                program = (steps == ["main"] and (source / "lib.rs").exists()) or steps[0] == "bin"  # a crate of its own beside the library
                if steps[-1] in ("mod", "lib", "main"):
                    file.name = "/".join([*(steps[:-1] or [manifest.parent.name]), *([steps[-1]] if len(steps) == 1 else [])])
                    steps = steps[:-1]
                else:
                    file.name = steps[-1]
                file.home = (name + " (program)", *steps) if program else (name, *steps)
                self.at[file.home] = key
                if file.broken:
                    print(f"{key}: parts of this file could not be parsed")
            tests = manifest.parent / "tests"
            for path in sorted(tests.rglob("*.rs")) if tests.is_dir() else []:
                file = File(path)
                file.crate, file.home = name, (name + " (tests)", path.stem)
                self.test_files.append(file)

    @staticmethod
    def needs(about: dict) -> set[str]:
        """The names by which a crate may call its dependencies."""
        tables = [about.get(k, {}) for k in ("dependencies", "dev-dependencies", "build-dependencies")]
        return {name.replace("-", "_") for table in tables for name in table}

    def find(self, path: list[str], file: File, seen: frozenset = frozenset()) -> str | None:
        """The file that holds what this path points at, or None if it isn't ours."""
        if not path or (file.home, tuple(path)) in seen:
            return None
        seen |= {(file.home, tuple(path))}
        first, rest = path[0], path[1:]
        if first == "crate":
            return self.descend((file.home[0],), rest, seen)
        if first == "self":
            return self.descend(file.home, rest, seen)
        if first == "super":
            home = file.home[:-1]
            while rest[:1] == ["super"]:
                home, rest = home[:-1], rest[1:]
            return self.descend(home, rest, seen) if home else None
        if first in file.children:
            return self.descend((*file.home, first), rest, seen)
        for source, name in file.uses:
            if name == first and source != path:
                return self.find([*source, *rest], file, seen)
        if first in self.crates and (first == file.crate or first in self.crates[file.crate]["needs"]):
            return self.descend((first,), rest, seen)
        return None

    def descend(self, home: tuple, rest: list[str], seen: frozenset) -> str | None:
        while rest and (*home, rest[0]) in self.at:
            home, rest = (*home, rest[0]), rest[1:]
        key = self.at.get(home)
        if not key:
            return None
        file = self.files[key]
        if rest and rest[0] not in file.defines:
            for source, name in file.passes_on:
                if name == rest[0] and (found := self.find([*source, *rest[1:]], file, seen)):
                    return found
            for source, name in file.passes_on:
                if name == "*" and (behind := self.find([*source, *rest], file, seen)) and rest[0] in self.files[behind].defines:
                    return behind
        return key

    def reached(self, paths: list, file: File) -> set[str]:
        return {found for path in paths if (found := self.find(path, file))}


def read(root: Path, tests: Path | None, package: str) -> dict:
    """Every source file under ``root``, keyed by its path from there. Cargo.toml says where crates and their tests are."""
    space = Workspace(root)
    if not space.files:
        raise SystemExit(f"no crate with a src folder under {root}")
    shown = {key: file for key, file in space.files.items() if not file.only_declares}
    modules = {key: {"source": f.source, "lines": f.lines, "name": f.name, "doc": f.doc, "fns": f.functions, "in": [], "tests": int(f.tested)} for key, f in shown.items()}
    for key, file in shown.items():
        modules[key]["out"] = sorted((space.reached(file.paths, file) & set(shown)) - {key})
        for target in modules[key]["out"]:
            modules[target]["in"].append(key)
    for file in space.files.values():  # what a lib.rs passes on is meant for other people
        if file.home == (file.crate,):
            for target in space.reached([path for path, _ in file.passes_on], file) & set(shown):
                modules[target]["exported"] = True
    for file in space.test_files:
        for target in space.reached([*file.paths, *file.test_paths], file) & set(shown):
            modules[target]["tests"] += 1
    return modules
