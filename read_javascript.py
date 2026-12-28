"""Read JavaScript: its files, what is in them, who imports whom and who calls on whom.

Needs a parser. extract.py and compare.py fetch it with uv if it isn't there. To use this file on its own:

    uv run --no-project --with tree-sitter --with tree-sitter-javascript python -m unittest read_javascript_test

A file that only passes names on (most ``index.js`` files) gets no building. Names that travel through it are followed to
the file that defines them. Imports through an alias, such as ``@/shop``, are not followed.
"""

import os
import re
import subprocess
from pathlib import Path

import tree_sitter_javascript
from tree_sitter import Language, Parser

PARSER = Parser(Language(tree_sitter_javascript.language()))
SUFFIXES = (".js", ".mjs", ".cjs", ".jsx")
TESTS = {"tests", "test", "__tests__"}
SKIP = {"node_modules", "build", "dist", "coverage", "vendor", *TESTS}  # and every folder whose name starts with a dot
TEST_FILE = re.compile(r"\.(test|spec)\.\w+$")
MAKES = {"function_expression", "generator_function", "arrow_function"}
FUNCTIONS = {"function_declaration", "generator_function_declaration", "method_definition", *MAKES}
CLASSES = {"class_declaration", "class"}
DECLARES = {"lexical_declaration", "variable_declaration"}
WRAPS = {"memo", "forwardRef"}  # React's: what they are given is still the function you call
NOT_WORDS = re.compile(r"^(eslint|prettier|jshint|jslint|global |istanbul|c8 |@ts-|@flow|todo|fixme|[-=*#/]{2,}|use strict)|copyright|licen[cs]e", re.I)
OWN = set("assert async_hooks buffer child_process cluster console constants crypto dgram diagnostics_channel dns domain events fs http http2 https inspector module "
          "net os path perf_hooks process punycode querystring readline repl stream string_decoder sys timers tls trace_events tty url util v8 vm wasi worker_threads zlib".split())  # Node's
NOTHING = re.compile(r"\bvoid 0$|^(undefined|null)$")  # what compilers set an export to before the real thing
DEEP = 80  # steps from a name to what it stands for, before giving up


def text(node) -> str:
    return node.text.decode("utf-8", errors="replace")


def said(node) -> str | None:
    """What is in a string that is written out in full."""
    return text(node)[1:-1] if node is not None and (node.type == "string" or node.type == "template_string" and not any(c.type == "template_substitution" for c in node.children)) else None


def below(node, into=lambda n: True):
    """Every node under this one, in the order they are written, without going into those that `into` turns down."""
    todo = list(reversed(node.children))
    while todo:
        at = todo.pop()
        yield at
        if into(at):
            todo.extend(reversed(at.children))


def bound(pattern) -> list:
    """The nodes of the names that a parameter or the left side of a declaration makes."""
    if pattern is None:
        return []
    if pattern.type in ("identifier", "shorthand_property_identifier_pattern"):
        return [pattern]
    if pattern.type in ("assignment_pattern", "object_assignment_pattern"):
        return bound(pattern.child_by_field_name("left"))
    if pattern.type == "pair_pattern":
        return bound(pattern.child_by_field_name("value"))
    if pattern.type in ("object_pattern", "array_pattern", "rest_pattern", "formal_parameters"):
        return [name for child in pattern.named_children for name in bound(child)]
    return []


def given(function) -> list:
    return bound(function.child_by_field_name("parameters") or function.child_by_field_name("parameter"))


def export_name(left) -> str | None:
    """What is given to others by setting this, the older way: exports.name, or module.exports for all of it."""
    found = re.fullmatch(r"module\.exports|(?:module\.)?exports\.([\w$]+)", text(left)) if left.type == "member_expression" else None
    return found and (found[1] or "default")


def is_function(value) -> bool:
    """Whether a value is a function that is written there, perhaps inside React's memo or forwardRef."""
    if value is None:
        return False
    if value.type == "call_expression" and text(value.child_by_field_name("function")).split(".")[-1] in WRAPS:
        inside = value.child_by_field_name("arguments").named_children
        return bool(inside) and is_function(inside[0])
    return value.type in MAKES


def bare(value):
    """A value without the function that memo or forwardRef is wrapped round it."""
    return bare(value.child_by_field_name("arguments").named_children[0]) if value.type == "call_expression" else value


# ---- comments ----
def words_of(comments: list) -> str:
    """The first paragraph of a comment, without its marks."""
    lines = []
    for comment in comments:
        whole = text(comment)
        lines += [whole[2:].strip()] if whole.startswith("//") else [re.sub(r"^\s*\*+ ?", "", line).strip() for line in whole[2:-2].lstrip("*").split("\n")]
    kept = []
    for line in lines:
        if line.startswith("@") and not line.startswith(("@file", "@overview", "@description")):
            break
        line = re.sub(r"^@(fileoverview|file|overview|description)\s*", "", line)
        if line:
            kept.append(line)
        elif kept:
            break
    found = " ".join(" ".join(kept).split())
    return "" if NOT_WORDS.search(found) else found


def above(node) -> list:
    """The comments right above something, with no empty line between."""
    found, line, at = [], node.start_point[0], node.prev_sibling
    while at is not None and at.type == "comment" and at.end_point[0] in (line - 1, line):
        if at.prev_sibling is not None and at.prev_sibling.type != "comment" and at.prev_sibling.end_point[0] == at.start_point[0]:
            break  # it stands behind other code, and is about that
        found.insert(0, at)
        if text(at).startswith("/*"):
            break
        line, at = at.start_point[0], at.prev_sibling
    return found


class File:
    """One file: what it declares, imports and passes on. Nothing in here looks at other files."""

    def __init__(self, path: Path):
        self.path, self.source = path, path.read_text(encoding="utf-8", errors="replace")
        self.bytes = self.source.encode("utf-8", errors="replace")
        self.plain = len(self.bytes) == len(self.source)
        self.tree = PARSER.parse(self.bytes)
        self.root = self.tree.root_node
        self.broken = self.root.has_error
        self.static = set()  # which entries are static methods
        self.fns, self.nodes, self.whose = [], [], {}  # the entries, the code of each, and the entry that a piece of code is
        self.imports, self.exports, self.stars, self.reaches = [], {}, [], []
        if self.broken:
            return
        self.owner, self.scopes, self.up = {}, {}, {}
        self.read_scopes()
        self.head = self.opening()
        for node in self.root.named_children:
            self.statement(node)
        real = [n for n in self.root.named_children if n.type not in ("comment", "hash_bang_line")]
        self.passes_on = any(n.type == "export_statement" for n in real) and all(
            n.type == "import_statement" or n.type == "export_statement" and (n.child_by_field_name("source") or any(c.type == "export_clause" for c in n.children)) for n in real)

    def place(self, at: int) -> int:
        """Where a byte is, counted in characters."""
        return at if self.plain else len(self.bytes[:at].decode("utf-8", errors="replace"))

    # ---- which names can be seen where ----
    def read_scopes(self) -> None:
        """Give every node its parent and the innermost scope it is in. A scope is (its names, the scope around it, its node)."""
        top = self.scopes[self.root.id] = ({}, None, self.root)
        sets, self.assigned, self.handed = [], {}, {}  # assigned: a scope and a name in it -> what it is set to after it is made. None stands for something that can't be told
        todo = [(child, self.root, top) for child in reversed(self.root.children)]
        while todo:
            node, parent, scope = todo.pop()
            self.up[node.id], kind = parent, node.type
            if kind in DECLARES:
                home = self.function_scope(scope) if kind == "variable_declaration" else scope
                steady = node.children[0].type == "const"
                for part in node.named_children:
                    if part.type == "variable_declarator":
                        name, value = part.child_by_field_name("name"), part.child_by_field_name("value")
                        for one in bound(name):
                            self.declare(home, text(one), ("declared", name, value, steady))
            elif kind in ("function_declaration", "generator_function_declaration", "class_declaration"):
                self.declare(scope, text(node.child_by_field_name("name")), ("made", node))
            elif kind in ("assignment_expression", "augmented_assignment_expression", "update_expression"):
                left = node.child_by_field_name("left") or node.child_by_field_name("argument")
                right = node.child_by_field_name("right") if kind == "assignment_expression" else None
                sets += [(one, right if left.type == "identifier" else None) for one in bound(left)]
                if right and (name := export_name(left)) and not NOTHING.search(text(right)):
                    self.handed[name] = self.handed.get(name, 0) + 1
            elif kind == "for_in_statement" and not node.child_by_field_name("kind"):
                sets += [(one, None) for one in bound(node.child_by_field_name("left"))]
            if kind in FUNCTIONS or kind == "class":
                scope = ({}, scope, node)
                if kind != "class":
                    scope[0].update({text(one): ("hidden",) for one in given(node)})
                if kind not in ("function_declaration", "generator_function_declaration", "method_definition") and (own := node.child_by_field_name("name")):
                    scope[0][text(own)] = ("made", node)
            elif kind in ("statement_block", "for_statement", "for_in_statement", "switch_body", "catch_clause", "class_static_block"):
                scope = ({}, scope, node)
                if kind == "catch_clause":
                    scope[0].update({text(one): ("hidden",) for one in bound(node.child_by_field_name("parameter"))})
                if kind == "for_in_statement" and node.child_by_field_name("kind"):
                    home = self.function_scope(scope) if text(node.child_by_field_name("kind")) == "var" else scope
                    home[0].update({text(one): ("hidden",) for one in bound(node.child_by_field_name("left"))})
            self.scopes[node.id] = scope
            todo.extend((child, node, scope) for child in reversed(node.children))
        for one, value in sets:  # now that every name is known
            if scope := self.scope_of(text(one), one):
                self.assigned.setdefault((id(scope[0]), text(one)), []).append(value)

    @staticmethod
    def declare(scope, name: str, what: tuple) -> None:
        """Something that is declared twice could be either."""
        scope[0][name] = ("hidden",) if name in scope[0] else what

    @staticmethod
    def function_scope(scope):
        while scope[1] is not None and scope[2].type not in FUNCTIONS and scope[2].type != "class_static_block":
            scope = scope[1]
        return scope

    def scope_of(self, name: str, node):
        """The scope that a name belongs to at some place, and None if this file doesn't say."""
        scope = self.scopes[node.id]
        while scope is not None and name not in scope[0]:
            scope = scope[1]
        return scope

    def visible(self, name: str, node):
        return scope[0][name] if (scope := self.scope_of(name, node)) else None

    def later(self, name: str, node) -> list:
        """What a name is set to after it is made."""
        return self.assigned.get((id(self.scope_of(name, node)[0]), name), [])

    def this(self, node):
        """The class whose object `this` is at some place, and whether it is the class itself."""
        while (node := self.up.get(node.id)) is not None:
            if node.type in ("method_definition", "field_definition", "class_static_block"):
                body = self.up[node.id]
                return (self.up[body.id], node.type == "class_static_block" or any(c.type == "static" for c in node.children)) if body.type == "class_body" else (None, False)
            if node.type in FUNCTIONS and node.type != "arrow_function":
                return None, False
        return None, False

    # ---- what is in it ----
    def opening(self) -> str:
        """What the file says about itself at the top."""
        first = [n for n in self.root.children if n.type != "hash_bang_line"]
        while first and first[0].type == "comment":
            block = [first.pop(0)]
            while text(block[0]).startswith("//") and first and first[0].type == "comment" and text(first[0]).startswith("//") and first[0].start_point[0] == block[-1].end_point[0] + 1:
                block.append(first.pop(0))
            found = words_of(block)
            if found:
                next_to = first and first[0].type != "comment" and first[0].start_point[0] == block[-1].end_point[0] + 1
                made = next_to and (first[0].child_by_field_name("declaration") or first[0]).type in ("function_declaration", "generator_function_declaration", "class_declaration")
                if text(block[0]).startswith("/*") and made and not re.search(r"@(file|overview|module)", text(block[0])):
                    return ""  # it is about what comes next
                self.told = {c.id for c in block}
                return found
        return ""

    def add(self, name: str, kind: str, owner: str, whole, code, part=None) -> None:
        """An entry for a function or class. whole is all of it, with export in front, and code is the function itself.
        part is its own piece of a const, which can hold several. What stands before the first is kept apart, so that each stays the same when others come or go."""
        notes = [] if (notes := above(whole)) and {c.id for c in notes} & getattr(self, "told", set()) else notes
        about = {"n": name, "k": kind, "a": whole.start_point[0] + 1, "b": whole.end_point[0] + 1, "d": words_of(notes)[:260], "at": [self.place((part or whole).start_byte), self.place((part or whole).end_byte)]}
        if part:
            top = self.up[part.id]
            around = self.up[top.id] if self.up[top.id].type == "export_statement" else top
            about["pre"] = " ".join(self.bytes[around.start_byte : next(p for p in top.named_children if p.type == "variable_declarator").start_byte].decode("utf-8", errors="replace").split()) + " "
        if kind != "class":
            about["o"] = owner
            if names := [text(one) for one in given(code)]:
                about["p"] = names
        self.whose[code.id] = len(self.fns)
        self.fns.append(about)
        self.nodes.append(code)

    def add_class(self, node, whole, name: str, part=None) -> None:
        self.add(name, "class", "", whole, node, part)
        for part in node.child_by_field_name("body").named_children:
            if part.type == "method_definition":
                self.add(text(part.child_by_field_name("name")), "method", name, part, part)
            elif part.type == "field_definition" and is_function(value := part.child_by_field_name("value")):
                self.add(text(part.child_by_field_name("property")), "method", name, part, bare(value))
            else:
                continue
            if any(c.type == "static" for c in part.children):
                self.static.add(len(self.fns) - 1)

    def statement(self, node, whole=None) -> None:
        whole = whole or node
        if node.type in ("function_declaration", "generator_function_declaration"):
            self.add(text(node.child_by_field_name("name")), "function", "", whole, node)
        elif node.type == "class_declaration":
            self.add_class(node, whole, text(node.child_by_field_name("name")))
        elif node.type in DECLARES:
            parts = [p for p in node.named_children if p.type == "variable_declarator"]
            for part in parts:
                name, value = part.child_by_field_name("name"), part.child_by_field_name("value")
                if name.type == "identifier":
                    self.value(text(name), value, whole if len(parts) == 1 else part, part)
        elif node.type == "import_statement":
            self.imported(node)
        elif node.type == "export_statement":
            self.exported(node)
        elif node.type == "expression_statement" and node.named_children and node.named_children[0].type == "assignment_expression":
            self.handed_out(node.named_children[0], whole)

    def value(self, name: str, value, whole, part=None) -> bool:
        """Something that is given a name at the top of the file. It has an entry if it is a function or a class."""
        if is_function(value):
            self.add(name, "function", "", whole, bare(value), part)
        elif value is not None and value.type == "class":
            self.add_class(value, whole, name, part)
        else:
            return False
        return True

    def imported(self, node) -> None:
        source, here = said(node.child_by_field_name("source")), self.scopes[self.root.id][0]
        clause = next((c for c in node.named_children if c.type == "import_clause"), None)
        self.reaches.append((source, []))
        for part in clause.named_children if clause else []:
            if part.type == "identifier":
                found = [(text(part), "default")]
            elif part.type == "namespace_import":
                found = [(text(part.named_children[0]), None)]
            else:
                found = [(text(p.child_by_field_name("alias") or p.child_by_field_name("name")), text(p.child_by_field_name("name")).strip("'\"")) for p in part.named_children if p.type == "import_specifier"]
            for local, name in found:
                here[local] = ("import", source, name)
                self.reaches[-1][1].append(name)

    def exported(self, node) -> None:
        source, kinds = said(node.child_by_field_name("source")), {c.type for c in node.children}
        declared, value = node.child_by_field_name("declaration"), node.child_by_field_name("value")
        if source is not None:
            self.reaches.append((source, []))
        for clause in (c for c in node.children if c.type in ("export_clause", "namespace_export")):
            if clause.type == "namespace_export":
                self.exports[text(clause.named_children[0]).strip("'\"")] = ("from", source, None)
                self.reaches[-1][1].append(None)
            for part in clause.named_children if clause.type == "export_clause" else []:
                if part.type == "export_specifier":
                    name = text(part.child_by_field_name("name")).strip("'\"")
                    self.exports[text(part.child_by_field_name("alias") or part.child_by_field_name("name")).strip("'\"")] = ("from", source, name) if source is not None else ("here", name)
                    if source is not None:
                        self.reaches[-1][1].append(name)
        if "*" in kinds:
            self.stars.append(source)
            self.reaches[-1][1].append(None)
        if declared is not None:
            self.statement(declared, node)
            names = [text(one) for p in declared.named_children for one in bound(p.child_by_field_name("name"))] if declared.type in DECLARES else [text(declared.child_by_field_name("name"))]
            self.exports.update({"default" if "default" in kinds else name: ("here", name) for name in names})
        elif value is not None and "default" in kinds:
            own = value.child_by_field_name("name") if value.type in MAKES or value.type == "class" else None
            self.value(text(own) if own else "default", value, node)
            self.exports["default"] = ("value", value)

    def handed_out(self, node, whole) -> None:
        """module.exports = ... and exports.name = ..., the older way."""
        left, right = node.child_by_field_name("left"), node.child_by_field_name("right")
        exported = export_name(left)
        if not exported or NOTHING.search(text(right)) or self.visible(text(left).split(".")[0], node):
            return
        if exported == "default" and right.type == "object":
            for part in right.named_children:
                if part.type == "shorthand_property_identifier":
                    self.hand_out(text(part), part)
                elif part.type == "pair" and part.child_by_field_name("key").type == "property_identifier":
                    self.hand_out(text(part.child_by_field_name("key")), part.child_by_field_name("value"))
            return
        own = right.child_by_field_name("name") if right.type in MAKES or right.type == "class" else None
        self.value(text(own) if own and exported == "default" else exported, right, whole)
        self.handed[exported] -= 1
        self.hand_out(exported, right)

    def hand_out(self, name: str, value) -> None:
        """One name that is given to others. If it is set more than once, nobody can tell which they get."""
        self.handed[name] = self.handed.get(name, 0) + 1
        self.exports[name] = ("value", value) if self.handed[name] == 1 else ("unknown",)


def fetched(node) -> str | None:
    """The path in require('...') or import('...')."""
    if node.type != "call_expression":
        return None
    called, inside = node.child_by_field_name("function"), node.child_by_field_name("arguments")
    if (called.type == "import" or called.type == "identifier" and text(called) == "require") and inside.type == "arguments" and inside.named_children:
        return said(inside.named_children[0])
    return None


class Package:
    """The files together: where names come from, and who calls on whom. What can't be known for certain is left out."""

    def __init__(self, files: dict[str, File], others: list[File]):
        self.files, self.keys = files, {os.path.normpath(f.path): key for key, f in files.items()}
        self.at = {key: {(f.get("o", ""), f["n"], i in file.static): i for i, f in reversed(list(enumerate(file.fns)))} for key, file in files.items()}
        self.key_of = {id(file): key for key, file in files.items()}
        self.known, self.sets = {}, {}
        for file in [*files.values(), *others]:
            for node in below(file.root):
                if (source := fetched(node)) is not None and not (node.child_by_field_name("function").type == "identifier" and file.visible("require", node)):
                    file.reaches.append((source, self.taken(file, node)))

    @staticmethod
    def taken(file: File, call) -> list:
        """The names picked out of require('...') or await import('...') where it is written, or None for all of it."""
        at = file.up[call.id]
        while at.type in ("await_expression", "parenthesized_expression"):
            at = file.up[at.id]
        if at.type == "variable_declarator" and (pattern := at.child_by_field_name("name")).type == "object_pattern":
            return [Package.picked(one, file) for one in bound(pattern)]
        return [text(at.child_by_field_name("property"))] if at.type == "member_expression" else [None]

    @staticmethod
    def picked(one, file: File) -> str | None:
        """The name something has in the object it is picked out of. None if it is deeper inside."""
        at = file.up[one.id]
        if at.type in ("object_assignment_pattern", "assignment_pattern"):
            one, at = at, file.up[at.id]
        if at.type == "pair_pattern":
            key, at = at.child_by_field_name("key"), file.up[at.id]
        else:
            key = one if one.type != "object_assignment_pattern" else one.child_by_field_name("left")
        return text(key) if at.type == "object_pattern" and file.up[at.id].type == "variable_declarator" and key.type in ("property_identifier", "shorthand_property_identifier_pattern") else None

    # ---- from a path to a file, and from a name to where it is defined ----
    def find(self, file: File, source: str) -> str | None:
        if not source.startswith((".", "/")):
            return None
        whole = os.path.normpath(file.path.parent / source.split("?")[0])
        return next((self.keys[path] for path in (whole, *(whole + s for s in SUFFIXES), *(os.path.join(whole, "index" + s) for s in SUFFIXES)) if path in self.keys), None)

    def passed(self, key: str, name: str, seen=frozenset()) -> tuple | None:
        """The file and the name in it that an exported name stands for, however many files it is passed through. Third comes how it is given, if that isn't by a name of the file's own."""
        file = self.files[key]
        if (key, name) in seen:
            return None
        seen = seen | {(key, name)}
        found = file.exports.get(name)
        if found and found[0] == "from":
            there = self.find(file, found[1])
            return there and ((there, "", None) if found[2] is None else self.passed(there, found[2], seen))
        if found and found[0] == "here":
            own = file.scopes[file.root.id][0].get(found[1])
            if own and own[0] == "import" and (there := self.find(file, own[1])):
                return (there, "", None) if own[2] is None else self.passed(there, own[2], seen)
            return key, found[1], None
        if found:
            return key, name, found
        if name != "default":
            for source in file.stars:
                if (there := self.find(file, source)) and (on := self.passed(there, name, seen)):
                    return on
        return None

    def all_of(self, key: str, seen=None) -> set[str]:
        """The files with a building that you get by asking for all of one: itself, or what it passes on."""
        seen = set() if seen is None else seen
        if key in seen:
            return set()
        seen.add(key)
        if not self.files[key].passes_on:
            return {key}
        return {on for source, _ in self.files[key].reaches if (there := self.find(self.files[key], source)) for on in self.all_of(there, seen)}

    def targets(self, file: File) -> dict[str, list[str]]:
        """The files with a building that this one imports, and the names it takes from each."""
        out = {}
        for source, names in file.reaches:
            there = self.find(file, source)
            if not there:
                continue
            for name in names or [None]:
                on = self.passed(there, name) if name is not None else None
                if self.files[there].passes_on:
                    found = {on[0]: on[1]} if on and not self.files[on[0]].passes_on else dict.fromkeys(self.all_of(there), "")
                else:
                    found = {there: name if on is None or on[0] != there else on[1]}
                for key, taken in found.items():
                    names_there = out.setdefault(key, [])
                    if taken and taken not in names_there:
                        names_there.append(taken)
        return out

    @staticmethod
    def libraries(file: File) -> list[str]:
        """Packages from outside, but not what comes with Node."""
        found = set()
        for source, _ in file.reaches:
            if re.match(r"(@[\w.-]+/)?[\w][\w.-]*(/|$)", source):
                parts = source.split("/")
                found.add("/".join(parts[:2]) if source.startswith("@") else parts[0])
        return sorted(found - OWN)

    # ---- what a piece of code stands for ----
    # A thing is ("module", key), ("class", key, name), ("function", key, position) or ("one", key, class name): an object of that class.
    def entry(self, file: File, node):
        """The thing for a function or class that has an entry of its own."""
        index = file.whose.get(node.id)
        if index is None:
            return None
        fn, key = file.fns[index], self.key_of[id(file)]
        return ("class", key, fn["n"]) if fn["k"] == "class" else ("function", key, index)

    def named(self, file: File, name: str, node, depth: int):
        """What a name stands for where `node` is."""
        found = file.visible(name, node)
        if not found or found[0] == "hidden":
            return None
        if found[0] == "made":
            return self.entry(file, found[1]) if not file.later(name, node) else None
        if found[0] == "import":
            there = self.find(file, found[1])
            return there and (("module", there) if found[2] is None else self.member(there, found[2], depth))
        _, pattern, value, steady = found
        if pattern.type != "identifier":  # const { a } = require('./b.js')
            on = self.thing(file, value, depth + 1) if value is not None and pattern.type == "object_pattern" else None
            one = next(p for p in bound(pattern) if text(p) == name)
            there = self.picked(one, file) if on and on[0] == "module" and (steady or not file.later(name, node)) else None
            return self.member(on[1], there, depth) if there else None
        return self.agreed(file, [value, *([] if steady else file.later(name, node))], depth)

    def agreed(self, file: File, values: list, depth: int):
        """The one thing that all these values are, not counting null or nothing at all. None if they are not the same."""
        if values and values[0] is None:  # let x; and set later
            values = values[1:]
        found = None
        for value in values:
            if value is None or value.type not in ("null", "undefined"):
                on = value and self.thing(file, value, depth + 1)
                if not on or found and on != found:
                    return None  # no need to look at the rest, which can be thousands in a file that was made by a tool
                found = on
        return found

    def member(self, key: str, name: str, depth: int):
        """What a file exports under a name."""
        on = self.passed(key, name) if depth < DEEP else None
        if not on:
            return None
        if on[1] == "":
            return "module", on[0]
        file, given = self.files[on[0]], on[2]
        if given is None:
            return self.named(file, on[1], file.root, depth + 1)
        return self.thing(file, given[1], depth + 1) if given[0] == "value" else None

    def method(self, key: str, owner: str, name: str, static: bool, depth: int):
        if (owner, name, static) in self.at[key]:
            return "function", key, self.at[key][owner, name, static]
        base = self.base(key, owner, depth)
        return self.method(base[1], base[2], name, static, depth + 1) if base and depth < DEEP else None

    def base(self, key: str, owner: str, depth: int):
        """The class that a class extends, if it is one of ours."""
        file = self.files[key]
        node = file.nodes[self.at[key]["", owner, False]]
        heritage = next((c for c in node.children if c.type == "class_heritage"), None)
        on = self.thing(file, heritage.named_children[0], depth + 1) if heritage and heritage.named_children else None
        return on if on and on[0] == "class" and on != ("class", key, owner) else None

    def held(self, key: str, owner: str, name: str, depth: int):
        """What this.name holds in the objects of a class, if everything it is set to there is the same. False if it isn't set."""
        if (key, owner) not in self.sets:
            file, sets = self.files[key], {}
            node = file.nodes[self.at[key]["", owner, False]]
            for part in below(node):
                if part.type == "field_definition" and (value := part.child_by_field_name("value")) and file.up[file.up[part.id].id].id == node.id and not any(c.type == "static" for c in part.children):
                    sets.setdefault(text(part.child_by_field_name("property")), []).append(value)
                if part.type in ("assignment_expression", "augmented_assignment_expression") and (left := part.child_by_field_name("left")).type == "member_expression" and left.child_by_field_name("object").type == "this":
                    whose, itself = file.this(part)
                    field, right = text(left.child_by_field_name("property")), part.child_by_field_name("right")
                    if whose is not None and whose.id == node.id and not itself and text(right) != f"this.{field}.bind(this)":
                        sets.setdefault(field, []).append(right if part.type == "assignment_expression" else None)
            self.sets[key, owner] = sets
        if name in self.sets[key, owner]:
            return self.agreed(self.files[key], self.sets[key, owner][name], depth)
        base = self.base(key, owner, depth)
        return self.held(base[1], base[2], name, depth + 1) if base and depth < DEEP else False

    def thing(self, file: File, node, depth: int = 0):
        if depth > DEEP or node is None:
            return None
        mark = (id(file), node.id)
        if mark not in self.known:
            self.known[mark] = None  # and stays so while it is being worked out, for names that go round in a circle
            self.known[mark] = self.work_out(file, node, depth)
        return self.known[mark]

    def work_out(self, file: File, node, depth: int):
        kind, part = node.type, node.child_by_field_name
        if kind in ("identifier", "shorthand_property_identifier"):
            return self.named(file, text(node), node, depth)
        if kind in MAKES or kind == "class":
            return self.entry(file, node)
        if kind in ("parenthesized_expression", "await_expression"):
            return self.thing(file, node.named_children[0], depth + 1) if node.named_children else None
        if kind in ("this", "super"):
            owner, itself = file.this(node)
            on = self.entry(file, owner) if owner is not None else None
            on = on and on[0] == "class" and (self.base(on[1], on[2], depth) if kind == "super" else on)
            return (("class" if itself else "one"), on[1], on[2]) if on else None
        if kind == "new_expression":
            on = self.thing(file, part("constructor"), depth + 1)
            return ("one", *on[1:]) if on and on[0] == "class" else None
        if kind == "call_expression" and (source := fetched(node)) is not None:
            there = self.find(file, source)
            whole = there and self.files[there].exports.get("default") if part("function").type == "identifier" else None
            return there and (self.member(there, "default", depth) if whole and len(self.files[there].exports) == 1 else ("module", there))
        if kind == "member_expression" and part("property").type in ("property_identifier", "private_property_identifier"):
            on, name = self.thing(file, part("object"), depth + 1), text(part("property"))
            if on and on[0] == "module":
                return self.member(on[1], name, depth)
            if on and on[0] == "one" and part("object").type != "super" and (held := self.held(on[1], on[2], name, depth)) is not False:
                return held  # an object's own field comes before a method of its class
            if on and on[0] in ("class", "one"):
                return self.method(on[1], on[2], name, on[0] == "class", depth)
        return None

    def uses(self, file: File, node, index: int | None) -> list:
        """The functions and classes this code calls on, in the order it first does, as [file, position]."""
        found, key = [], self.key_of[id(file)]
        inner = {n.id for i, n in enumerate(file.nodes) if i != index} if index is None or file.fns[index]["k"] == "class" else set()  # they speak for themselves
        for part in below(node, lambda n: n.id not in inner and n.type not in ("import_statement", "export_clause")):
            if part.id in inner or part.type not in ("identifier", "shorthand_property_identifier", "member_expression", "super"):
                continue
            if part.type == "identifier" and file.up[part.id].type.startswith("jsx_") and text(part)[:1].islower():
                continue  # a tag of the page, such as <div>
            if part.type == "identifier" and file.up[part.id].type == "variable_declarator" and file.up[part.id].child_by_field_name("name").id == part.id:
                continue  # being given a name is not being used
            on = self.thing(file, part)
            if on and on[0] == "class" and part.type == "super":
                on = None
            if on and on[0] == "one" and part.type == "super" and file.up[part.id].type == "call_expression":
                on = self.method(on[1], on[2], "constructor", False, 0) or ("class", *on[1:])
            if on and on[0] in ("class", "function"):
                at = [on[1], self.at[on[1]]["", on[2], False] if on[0] == "class" else on[2]]
                if at not in found and at != [key, index]:
                    found.append(at)
        return found


def ignored(folder: Path) -> set[Path]:
    """What git is told to ignore in a folder: files and whole folders that are only on this computer."""
    def git(*args):
        try:
            return subprocess.run(["git", *args], cwd=folder, capture_output=True)
        except OSError:  # no git here
            return None

    inside = git("check-ignore", "-q", ".")
    if not inside or inside.returncode != 1:  # no repository, or all of it is ignored, as the copy of a pull request's code is
        return set()
    listed = git("ls-files", "--others", "--ignored", "--exclude-standard", "--directory", "-z").stdout.decode("utf-8", "surrogateescape")
    return {folder / name for name in listed.split("\0") if name}


def files_under(folder: Path, leave_out: set[str]):
    unwanted = ignored(folder)
    for here, folders, names in os.walk(folder):
        folders[:] = sorted(f for f in folders if not f.startswith(".") and f not in leave_out and Path(here, f) not in unwanted)
        yield from (Path(here, name) for name in sorted(names) if name.endswith(SUFFIXES) and not name.endswith(".min.js") and Path(here, name) not in unwanted)


def read(root: Path, tests: Path | None, package: str) -> dict:
    """Every module under ``root``, keyed by its path from there. JavaScript finds its files by path, so ``package`` is not needed."""
    files, others = {}, []
    for path in sorted(files_under(root, SKIP - TESTS)):
        key, file = path.relative_to(root).as_posix(), File(path)
        if TESTS & set(path.relative_to(root).parts[:-1]):
            others.append(file)
        elif file.broken:
            print(f"left out {key}: it can't be parsed as JavaScript (near line {first_error(file.root)})")
        else:
            files[key] = file
    inside = {f.path for f in others} | {f.path for f in files.values()}
    others += [File(path) for path in files_under(tests, SKIP - TESTS) if path not in inside] if tests else []
    others = [f for f in others if not f.broken]
    space = Package(files, others)
    shown = {key: file for key, file in files.items() if not file.passes_on}
    modules = {key: {"source": f.source, "lines": len(f.source.splitlines()), "doc": f.head, "fns": f.fns, "in": [], "tests": 0} for key, f in shown.items()}
    for key, file in shown.items():
        module = modules[key]
        module["uses"] = space.uses(file, file.root, None)
        for index, fn in enumerate(file.fns):
            if uses := space.uses(file, file.nodes[index], index):
                fn["uses"] = uses
        took = space.targets(file)
        called = {to for uses in [module["uses"], *(f.get("uses", []) for f in file.fns)] for to, _ in uses}  # an object can come by way of another file
        module["out"] = sorted((set(took) | called) - {key})
        module["took"] = {to: sorted(took.get(to, []))[:4] for to in module["out"]}
        module["libs"] = space.libraries(file)
        for target in module["out"]:
            modules[target]["in"].append(key)
    for key, file in files.items():
        for target in space.all_of(key) if file.passes_on else ():
            modules[target]["exported"] = True
        if TEST_FILE.search(key):
            others.append(file)
    for file in others:
        for target in space.targets(file):
            modules[target]["tests"] += 1
    return modules


def first_error(root) -> int:
    return next((n.start_point[0] + 1 for n in below(root, lambda n: n.has_error) if n.type == "ERROR" or n.is_missing), 1)


# ---- for compare.py ----
def unreadable(source: str) -> bool:
    return PARSER.parse(source.encode("utf-8", errors="replace")).root_node.has_error


def meaning(source: str) -> str:
    """The code without its comments and layout. A method is no code by itself, so it is put in a class."""
    for whole in (source, f"class _ {{{source}\n}}"):
        code = whole.encode("utf-8", errors="replace")
        root = PARSER.parse(code).root_node
        if not root.has_error:
            return written(root, code)
    return " ".join(source.split())


def written(root, code: bytes) -> str:
    out, todo = [], [root]
    while todo:
        node = todo.pop()
        if isinstance(node, str):
            out.append(node)
        elif node.type == "comment" or node.type == ";":
            continue
        elif not node.children:
            out.append("'" if node.type in ("'", '"') else repr(text(node)))
        else:  # its kind is kept, because where a line ends can matter: return, and then a value on the next line
            parts, at = [f"({node.type}"], node.start_byte
            for child in node.children:
                between = code[at : child.start_byte].decode("utf-8", errors="replace")
                parts += [repr(between)] if between and node.type in ("string", "template_string", "regex") else []
                parts.append(child)
                at = child.end_byte
            todo.extend(reversed([*parts, ")"]))
    return " ".join(out)


def values(source: str) -> dict[str, str]:
    """The names a file sets outside its functions, and what to."""
    code, out = source.encode("utf-8", errors="replace"), {}
    for node in PARSER.parse(code).root_node.named_children:
        node = node.child_by_field_name("declaration") or node
        for part in node.named_children if node.type in DECLARES else []:
            value = part.child_by_field_name("value") if part.type == "variable_declarator" else None
            if value is not None and not is_function(value) and value.type != "class":
                out.update({text(one): written(part, code) for one in bound(part.child_by_field_name("name"))})
    return out
