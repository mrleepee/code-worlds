"""Record one real run of a Python program, for the city to replay.

    python record_python.py --package PATH/TO/PACKAGE --out FOLDER [--files FOLDER] -- MODULE ARGS...

Starts MODULE the way "python -m MODULE ARGS" would and watches it from outside; the program
needs no changes. Every process writes its own FOLDER/run-PID.jsonl. Use only made-up input: model
prompts and answers are kept, cut short. Never written: passwords, tokens, headers, query strings,
the values given to a database statement.

Only the package's own functions are timed, so library code runs at its normal speed. A line is a
"span" (one call of a function in the package) or an "edge" (something that left the program: a web
request, a database statement, a queue command, a file). Calls shorter than a millisecond that
reach nothing outside are only counted.
"""
import argparse
import ast
import atexit
import contextvars
import json
import os
import runpy
import sys
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from importlib.machinery import PathFinder, SourceFileLoader
from itertools import count
from pathlib import Path
from urllib.parse import urlsplit

SHORT, KEEP = 0.001, 20000         # seconds, characters
now = time.time


class Span:
    __slots__ = ("id", "parent", "module", "name", "line", "start", "keep")

    def __init__(self, id, parent, module, name, line):
        self.id, self.parent, self.module, self.name, self.line = id, parent, module, name, line
        self.start, self.keep = now(), False


class Mark(ast.NodeTransformer):
    """Wraps the body of every function so that it says when it starts and ends. Line numbers stay."""

    def __init__(self, module):
        self.module, self.path = module, []

    def visit_ClassDef(self, node):
        self.path.append(node.name)
        self.generic_visit(node)
        self.path.pop()
        return node

    def visit_FunctionDef(self, node):
        name = ".".join([*self.path, node.name])
        self.path.append(node.name)
        self.generic_visit(node)
        self.path.pop()
        has_doc = ast.get_docstring(node, clean=False) is not None
        doc, body = node.body[:has_doc], node.body[has_doc:]
        if body:
            pauses = self.yields(node)
            start = ast.parse(f"_span_ = _enter_({self.module!r}, {name!r}, {node.lineno}, {pauses})").body
            guard = ast.parse(f"try:\n pass\nfinally:\n _leave_(_span_, {pauses})").body[0]
            for new in [*start, guard]:
                for part in ast.walk(new):
                    if hasattr(part, "lineno"):
                        part.lineno = part.end_lineno = body[0].lineno
            guard.body = body
            node.body = [*doc, *start, guard]
        return node

    visit_AsyncFunctionDef = visit_FunctionDef

    @staticmethod
    def yields(function):
        todo = list(function.body)
        while todo:
            node = todo.pop()
            if isinstance(node, (ast.Yield, ast.YieldFrom)):
                return True
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef)):
                todo.extend(ast.iter_child_nodes(node))
        return False


class Marked(SourceFileLoader):
    def get_code(self, fullname):                     # straight from the source: never read or leave a .pyc
        module = os.path.abspath(self.path)[len(self.recorder.package):]
        return compile(Mark(module).visit(ast.parse(self.get_data(self.path), self.path)), self.path, "exec", dont_inherit=True)

    def exec_module(self, module):
        module._enter_, module._leave_ = self.recorder.enter, self.recorder.leave
        super().exec_module(module)


class Recorder:
    def __init__(self, package: Path, out: Path, files: Path | None):
        self.package, self.out, self.files = str(package.resolve()) + os.sep, out, str(files.resolve()) + os.sep if files else None
        self.here = contextvars.ContextVar("span", default=None)
        self.lines, self.counts = [], Counter()
        self.ids, self.lock, self.busy = count(1), threading.Lock(), threading.local()
        out.mkdir(parents=True, exist_ok=True)

    # ---- calls inside the package ----
    def enter(self, module, name, line, pauses):
        span = Span(next(self.ids), self.here.get(), module, name, line)
        if not pauses:                               # a generator hands control back between its steps
            self.here.set(span)
        return span

    def leave(self, span, pauses):
        if not pauses:
            self.here.set(span.parent)
        end = now()
        if span.keep or end - span.start >= SHORT:
            if span.parent:
                span.parent.keep = True
            self.write(kind="span", id=span.id, parent=span.parent and span.parent.id, module=span.module, name=span.name, line=span.line, start=span.start, end=end)
        else:
            self.counts[f"{span.module}::{span.name}"] += 1
        if span.parent is None:
            self.flush()

    def find_spec(self, name, path=None, target=None):
        """Python asks this for every import; only modules of the package are marked."""
        spec = PathFinder.find_spec(name, path, target)
        if spec and isinstance(spec.loader, SourceFileLoader) and os.path.abspath(spec.origin or "").startswith(self.package):
            spec.loader = Marked(spec.loader.name, spec.loader.path)
            spec.loader.recorder = self
        return spec

    # ---- things that leave the program ----
    def edge(self, to, what, start, **more):
        span = self.here.get()
        if span is None:
            return
        span.keep = True
        self.write(kind="edge", parent=span.id, to=to, what=what, start=start, end=now(), **more)

    def around(self, owner, name, describe):
        """Replace owner.name with a version that notes each call. describe says what to write."""
        real = getattr(owner, name)

        def noted(*args, **kwargs):
            if getattr(self.busy, "on", False):       # one library calling another: note the outer one
                return real(*args, **kwargs)
            self.busy.on, start, result = True, now(), None
            try:
                result = real(*args, **kwargs)
                return result
            finally:
                self.busy.on = False
                try:
                    to, what, more = describe(result, *args, **kwargs)
                    self.edge(to, what, start, **more)
                except Exception as error:            # the recording must never harm the run
                    self.edge("?", f"not described: {type(error).__name__}", start)

        noted.__wrapped__ = real
        setattr(owner, name, noted)

    def around_async(self, owner, name, describe):
        real = getattr(owner, name)

        async def noted(*args, **kwargs):
            start, result = now(), None
            try:
                result = await real(*args, **kwargs)
                return result
            finally:
                self.edge(*describe(result, *args, **kwargs)[:2], start, **describe(result, *args, **kwargs)[2])

        setattr(owner, name, noted)

    def hook_libraries(self):
        def web(result, _client, request, *_, **__):
            url = urlsplit(str(request.url))
            return url.hostname, f"{request.method} {url.path}", {"status": getattr(result, "status_code", None)}

        def statement(_result, _session, query, *_, **__):
            return "database", " ".join(str(getattr(query, "text", query)).split())[:300], {}

        def command(_result, _client, *args, **__):
            return "queue", " ".join(str(a)[:80] for a in args[:2]), {}

        def aws(result, client, operation, params):
            body = params.get("body")
            more = {"sent": len(body), "asked": body[:KEEP] if isinstance(body, str) else None} if body else {}
            return client.meta.service_model.service_name, operation, {**more, "model": params.get("modelId")}

        import importlib
        for library, owner, name, describe, is_async in [
            ("requests", "Session", "send", web, False), ("httpx", "Client", "send", web, False), ("httpx", "AsyncClient", "send", web, True),
            ("neo4j", "Session", "run", statement, False), ("neo4j", "Transaction", "run", statement, False), ("neo4j", "ManagedTransaction", "run", statement, False),
            ("neo4j", "Driver", "execute_query", statement, False), ("redis", "Redis", "execute_command", command, False), ("botocore.client", "BaseClient", "_make_api_call", aws, False),
        ]:
            try:
                target = getattr(importlib.import_module(library), owner)
            except (ImportError, AttributeError):
                continue
            (self.around_async if is_async else self.around)(target, name, describe)

        submit = ThreadPoolExecutor.submit            # so work handed to a pool still knows who asked for it
        ThreadPoolExecutor.submit = lambda pool, fn, /, *a, **k: submit(pool, contextvars.copy_context().run, fn, *a, **k)

        if self.files:
            def opened(event, args):
                if event == "open" and isinstance(args[0], (str, os.PathLike)) and self.here.get() is not None:
                    path = os.path.abspath(args[0])
                    if path.startswith(self.files):
                        self.edge("files", ("write " if args[2] & (os.O_WRONLY | os.O_RDWR) else "read ") + path[len(self.files):], now())
            sys.addaudithook(opened)

    # ---- writing it down ----
    def write(self, **line):
        with self.lock:
            self.lines.append(line)

    def flush(self):
        with self.lock:
            lines, self.lines = self.lines, []
            if lines or self.counts:
                with open(self.out / f"run-{os.getpid()}.jsonl", "a", encoding="utf-8") as f:
                    f.writelines(json.dumps({"pid": os.getpid(), **line}) + "\n" for line in lines)
                    if self.counts:
                        f.write(json.dumps({"pid": os.getpid(), "kind": "counts", "calls": self.counts}) + "\n")
                self.counts = Counter()

    def forked(self):
        self.lock, self.lines, self.counts = threading.Lock(), [], Counter()

    def start(self):
        self.hook_libraries()
        os.register_at_fork(after_in_child=self.forked)
        atexit.register(self.flush)
        sys.meta_path.insert(0, self)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--package", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--files", type=Path, help="note files opened under this folder")
    parser.add_argument("module")
    parser.add_argument("args", nargs=argparse.REMAINDER)
    a = parser.parse_args()
    sys.argv = [a.module, *a.args]
    sys.path.insert(0, os.getcwd())
    Recorder(a.package, a.out.resolve(), a.files).start()
    runpy.run_module(a.module, run_name="__main__", alter_sys=True)


if __name__ == "__main__":
    main()
