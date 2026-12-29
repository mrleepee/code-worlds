"""Read a Rust crate or a workspace of crates: its files, what is in them, which uses which and who calls on whom.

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
SKIP = {".code-worlds", "target", ".git", "node_modules"}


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


def without_test(condition) -> list[set[bool]]:
    """What each part of a cfg(...) can come to in a build that isn't for tests. Any other flag may be on or off."""
    found, last = [], ""
    for token in condition.children:
        if token.type == "token_tree":  # what the not, all or any before it holds
            parts = without_test(token)
            if last == "not":
                found[-1] = {not value for value in parts[0]}
            else:
                agree = last == "all"  # all is true if every part is, any is false if every part is
                found[-1] = {value for value in (True, False) if (all if value is agree else any)(value in part for part in parts)}
        elif token.type == "identifier":
            last = text(token)
            found.append({False} if last == "test" else {True, False})
    return found


def only_for_tests(node) -> bool:
    for attribute in before(node)[1]:
        found = words(attribute)
        if "test" not in found or "cfg_attr" in found:
            continue
        if "cfg" not in found:
            if node.type == "function_item":  # #[test], #[tokio::test]
                return True
        elif "not" not in found or without_test(attribute.named_children[0].child_by_field_name("arguments")) == [{False}]:
            return True  # any(test, feature = "x") counts as well: that is mostly help for tests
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


def held(node) -> list[str] | None:
    """The type a value holds, seen through references and wrappers such as Arc<...> and Option<...>."""
    while node is not None:
        if node.type in ("reference_type", "pointer_type"):
            node = node.child_by_field_name("type")
        elif node.type == "generic_type" and steps_of(node)[-1:] and steps_of(node)[-1] in ("Arc", "Rc", "Box", "Option", "Result", "Mutex", "RwLock", "Cow"):
            inside = node.child_by_field_name("type_arguments").named_children
            node = next((n for n in inside if n.type != "lifetime"), None)
        else:
            return steps_of(node) or None
    return None


class File:
    """One source file, read once."""

    def __init__(self, path: Path):
        self.source = path.read_text(encoding="utf-8", errors="replace")
        root = PARSER.parse(self.source.encode()).root_node
        self.broken = root.has_error
        self.functions, self.defines, self.children = [], set(), set()
        self.uses, self.passes_on, self.paths, self.test_paths = [], [], [], []
        self.tested, self.bodies, self.holds = False, [], {}  # holds: (type, field) -> the type of that field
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
                self.bodies.append(None)
                fields = node.child_by_field_name("body")
                for part in fields.named_children if fields else []:
                    if part.type == "field_declaration" and (kind := held(part.child_by_field_name("type"))):
                        self.holds[field(node, "name"), field(part, "name")] = kind
                    if part.type == "enum_variant" and (inside := part.child_by_field_name("body")) and len(inside.named_children) == 1 and (kind := held(inside.named_children[0])):
                        self.holds[field(node, "name"), field(part, "name")] = kind
                if node.type == "trait_item":
                    self.items(node.child_by_field_name("body"), field(node, "name"))
            elif node.type == "function_item":
                about = {"n": field(node, "name"), "k": "method" if owner else "function", "o": owner, **place}
                given = [field(p, "pattern").removeprefix("mut ") for p in node.child_by_field_name("parameters").named_children if p.type == "parameter"]
                if given:
                    about["p"] = given
                if back := " ".join(field(node, "return_type").split()):
                    about["r"] = back if len(back) <= 70 else back[:67] + "..."
                self.functions.append(about)
                self.bodies.append(node)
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
            try:
                about = tomllib.loads(manifest.read_text(encoding="utf-8"))
            except ValueError as problem:  # an older version can have one that was left half done
                print(f"{manifest.relative_to(root).as_posix()}: left out, because it can't be read: {problem}")
                continue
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
        """The file that holds what this path points at, or None if it isn't ours.

        ``seen`` holds the use declarations followed so far. Each is followed once: after ``use quote::quote`` the
        name leads back to itself, and the path would only grow.
        """
        if not path:
            return None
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
            if name == first and (step := (file.home, name, *source)) not in seen:
                return self.find([*source, *rest], file, seen | {step})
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
                step = (file.home, name, *source)
                if name == rest[0] and step not in seen and (found := self.find([*source, *rest[1:]], file, seen | {step})):
                    return found
            for source, name in file.passes_on:
                step = (file.home, name, *source)
                if name == "*" and step not in seen and (behind := self.find([*source, *rest], file, seen | {step})) and rest[0] in self.files[behind].defines:
                    return behind
        return key

    def place(self, path: list[str], key: str, owner: str) -> tuple[str, str, str] | None:
        """(file, owner, name) of the function or type of ours that a path names, seen from inside a file."""
        file = self.files[key]
        if path[0] == "Self" and owner:
            return self.method(key, owner, path[1]) if len(path) == 2 else (key, "", owner) if len(path) == 1 else None
        home = key if path[0] in file.defines else self.find(path, file)
        if not home:
            return None
        while len(path) == 1 and home != key and path[0] not in self.files[home].defines:
            return None
        for owner, name in ((path[-2], path[-1]) if len(path) > 1 else ("", ""), ("", self.original(path, file))):
            if name and (owner, name) in self.where[home]:
                return home, owner, name
        return self.method(home, path[-2], path[-1]) if len(path) > 1 else None

    @staticmethod
    def original(path: list[str], file: File) -> str:
        """The name a thing was given where it is defined, if this file calls it something else."""
        return next((source[-1] for source, local in file.uses if len(path) == 1 and local == path[0] and source), path[-1])

    def method(self, key: str, owner: str, name: str) -> tuple[str, str, str] | None:
        """A method may be written in another file of the crate than its type."""
        if (owner, name) in self.where[key]:
            return key, owner, name
        found = [k for k, f in self.files.items() if f.crate == self.files[key].crate and (owner, name) in self.where[k]]
        return (found[0], owner, name) if len(found) == 1 else None

    def value(self, node, key: str, owner: str, scope: dict):
        """The type of a value, as (file, name), where that is one of ours and can be known for certain."""
        while node.type in ("reference_expression", "try_expression", "await_expression", "parenthesized_expression") and node.named_children:
            node = node.named_children[-1] if node.type == "reference_expression" else node.named_children[0]
        if node.type == "self":
            return (key, owner) if owner else None
        if node.type == "identifier":
            return scope.get(text(node))
        if node.type == "field_expression":
            on = self.value(node.child_by_field_name("value"), key, owner, scope)
            kind = on and self.files[on[0]].holds.get((on[1], field(node, "field")))
            return self.type_at(kind, on[0], on[1]) if kind else None
        if node.type == "struct_expression":
            return self.type_at(steps_of(node.child_by_field_name("name")), key, owner)
        if node.type == "call_expression" and (called := self.called(node, key, owner, scope)):
            index = self.where[called[0]].get(called[1:])
            entry = None if index is None else self.files[called[0]].bodies[index]
            back = held(entry.child_by_field_name("return_type")) if entry else None
            return self.type_at(back, called[0], called[1]) if back else None
        return None

    def type_at(self, path, key: str, owner: str):
        found = self.place(path, key, owner) if path else None
        return (found[0], found[2]) if found and not found[1] else None

    def called(self, node, key: str, owner: str, scope: dict):
        on = node.child_by_field_name("function")
        if on.type == "generic_function":
            on = on.child_by_field_name("function")
        if on.type == "field_expression":
            kind = self.value(on.child_by_field_name("value"), key, owner, scope)
            return self.method(*kind, field(on, "field")) if kind else None
        path = steps_of(on)
        return None if not path or len(path) == 1 and path[0] in scope else self.place(path, key, owner)

    def calls(self, key: str, index: int) -> list:
        """The functions and types one function calls on, in the order it first does, as [file, position]."""
        file, found = self.files[key], []
        node, owner = file.bodies[index], file.functions[index].get("o", "")
        scope = {}
        for given in node.child_by_field_name("parameters").named_children:
            if given.type == "parameter":
                scope[field(given, "pattern").removeprefix("mut ")] = self.type_at(held(given.child_by_field_name("type")), key, owner)

        def visit(part):
            for child in part.named_children:
                visit(child)
            on = None
            if part.type == "let_declaration" and part.child_by_field_name("pattern").type == "identifier":
                told, value = part.child_by_field_name("type"), part.child_by_field_name("value")
                scope[field(part, "pattern")] = self.type_at(held(told), key, owner) if told else self.value(value, key, owner, scope) if value else None
            elif part.type == "tuple_struct_pattern" and [c.type for c in part.named_children[1:]] == ["identifier"]:  # Kind::This(name) => ...
                steps = steps_of(part.child_by_field_name("type"))
                kind = self.type_at(steps[:-1], key, owner)
                inside = kind and self.files[kind[0]].holds.get((kind[1], steps[-1]))
                scope[text(part.named_children[1])] = self.type_at(inside, *kind) if inside else None
            elif part.type == "call_expression":
                on = self.called(part, key, owner, scope)
            elif part.type == "struct_expression":
                kind = self.type_at(steps_of(part.child_by_field_name("name")), key, owner)
                on = kind and (kind[0], "", kind[1])
            elif part.type in SCOPED and part.parent.type in ("arguments", "token_tree") and len(steps_of(part)) > 1:
                on = self.place(steps_of(part), key, owner)  # handed over by name
            if on and on[1:] not in self.where[on[0]]:  # Self, in an impl written in another file than its type
                on = self.place([on[2]], on[0], "")
            if on:
                at = [on[0], self.where[on[0]][on[1:]]]
                if at not in found and at != [key, index]:
                    found.append(at)

        if body := node.child_by_field_name("body"):
            visit(body)
        return found

    def outside(self, file: File) -> list[str]:
        """Crates from elsewhere that a file uses."""
        needs = self.crates[file.crate]["needs"] - set(self.crates)
        return sorted({path[0] for path in file.paths if len(path) > 1 and path[0] in needs})

    def reached(self, paths: list, file: File) -> set[str]:
        return {found for path in paths if (found := self.find(path, file))}


def read(root: Path, tests: Path | None, package: str) -> dict:
    """Every source file under ``root``, keyed by its path from there. Cargo.toml says where crates and their tests are."""
    space = Workspace(root)
    if not space.files:
        raise SystemExit(f"no crate with a src folder under {root}")
    shown = {key: file for key, file in space.files.items() if not file.only_declares}
    modules = {key: {"source": f.source, "lines": f.lines, "name": f.name, "doc": f.doc, "fns": f.functions, "in": [], "tests": int(f.tested)} for key, f in shown.items()}
    space.where = {key: {(f.get("o", ""), f["n"]): i for i, f in reversed(list(enumerate(file.functions)))} for key, file in space.files.items()}
    for key, file in shown.items():
        for index, function in enumerate(file.functions):
            if file.bodies[index] and (uses := [at for at in space.calls(key, index) if at[0] in shown]):
                function["uses"] = uses
        modules[key].update(uses=[], libs=space.outside(file), took={})
        for path in file.paths:
            if (target := space.find(path, file)) in shown and target != key and path[-1] not in modules[key]["took"].setdefault(target, []):
                modules[key]["took"][target].append(path[-1])
        called = {at[0] for function in file.functions for at in function.get("uses", [])}  # a method can be reached without naming its file
        modules[key]["out"] = sorted((space.reached(file.paths, file) & set(shown) | called) - {key})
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
