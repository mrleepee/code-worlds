"""python3 -m unittest record_paths_test: a tiny program, run with every combination of its inputs."""
import json
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from unittest.mock import patch

import record_paths

MAIN = '''"""Reads a file."""
import sys
from pathlib import Path
from helper import size


def main():
    text = Path(sys.argv[1]).read_text()
    if text:
        print(size(text))
    if Path("been").exists() or not Path(sys.argv[1]).with_name("log").exists():
        Path(sys.argv[1]).with_name("log").write_text("x")
    match text.strip():
        case "secret":
            sys.exit("that is a secret")
        case _:
            pass
    try:
        int(text)
    except ValueError:
        raise


if __name__ == "__main__":
    main()
'''
HELPER = 'def size(text):\n    return "long" if (n := len(text)) > 3 else "short"\n\n\ndef unused():\n    return 1 if size("") else 2\n'
CONF = {"title": "T", "run": "main", "args": ["{files}/in"], "files": {"in": "12"}, "inputs": [
    {"id": "what", "ask": "What?", "choices": [{"id": "number", "label": "Number"}, {"id": "empty", "label": "Empty", "files": {"in": ""}}, {"id": "secret", "label": "Secret", "since": {"files": {"in": "secret"}}}]},
    {"id": "again", "ask": "Again?", "choices": [{"id": "no", "label": "No"}, {"id": "yes", "label": "Yes", "earlier": True}]}],
    "words": {"main.py::main#text": "there is any text"}}


class Recording(unittest.TestCase):
    def record(self, **more):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / "main.py").write_text(MAIN)
            (root / "helper.py").write_text(HELPER)
            found = record_paths.record({**CONF, **more}, root)
            self.assertEqual(sorted(p.name for p in root.iterdir()), ["helper.py", "main.py"])  # it ran in a copy
            return found

    def test_every_combination(self):
        what, again = CONF["inputs"]
        found = self.record(inputs=[{**what, "choices": [what["choices"][0], what["choices"][2]]}, again])
        self.assertEqual(sorted(found["runs"]), ["number|no", "number|yes", "secret|no", "secret|yes"])
        went = {key: [found["maps"]["main.py::main"]["calls"][i] for i in run["calls"]["main.py::main"]] for key, run in found["runs"].items()}
        text, log, match = 1, 2, 3  # 0 is the one that calls main()
        self.assertEqual(went["number|no"], [{"went": [[text, 1], [log, 1], [match, "_"]]}])
        self.assertEqual(went["number|yes"], [{"went": [[text, 1], [log, 0], [match, "_"]]}])  # the earlier run left its file
        self.assertEqual(went["secret|no"], [{"went": [[text, 1], [log, 1], [match, '"secret"']], "error": 15}])
        self.assertEqual(found["maps"]["helper.py::size"]["calls"], [{"went": [[0, 0]]}, {"went": [[0, 1]]}])

    def test_the_steps(self):
        found = self.record(inputs=CONF["inputs"][:1])["maps"]["main.py::main"]
        self.assertIn({"went": [[1, 0], [2, 1], [3, "_"], [4, 1, 19]], "error": 19}, found["calls"])  # nothing in the file: int() fails, and the error is passed on
        steps = found["steps"]
        self.assertEqual([s["t"] for s in steps], ["do", "if", "if", "match", "try"])
        self.assertEqual(steps[1]["ways"][0]["say"], "there is any text")
        self.assertEqual(steps[1]["ways"][0]["body"][0]["lines"][0]["calls"], ["helper.py::size"])
        self.assertEqual(steps[1]["ways"][1], {"body": []})
        self.assertEqual([w["text"] for w in steps[3]["ways"]], ['"secret"', "_"])
        self.assertEqual((steps[4]["caught"][0]["text"], steps[4]["caught"][0]["body"][0]["how"]), ("ValueError", "raise"))

    def one(self, files, **more):
        """One run of these files."""
        with tempfile.TemporaryDirectory() as d:
            root = Path(d) / "shop"
            root.mkdir()
            for name, text in files.items():
                (root / name).write_text(text)
            found = record_paths.record({**CONF, "words": {}, "inputs": [{"id": "a", "ask": "?", "choices": [{"id": "x", "label": "X"}]}], **more}, root)
        return found, found["runs"]["x"]["trail"]

    def test_who_called_whom_and_when(self):
        source = "from helper import size\n\n\ndef pass_on(t):\n    return size(t)\n\n\ndef f(xs):\n    for x in xs:\n        if size(x) == 'long':\n            size(x + 'y')\n    pass_on('ab')\n    return [x for x in xs if x]\n\n\nf(['a', 'abcd'])\n"
        found, trail = self.one({"main.py": source, "helper.py": HELPER})
        f, size = "main.py::f", "helper.py::size"
        self.assertEqual(sorted(found["maps"]), [size, f])
        self.assertEqual([[fn, above, after, line] for fn, _, above, after, line in trail],
                         [[f, None, 0, 0], [size, 0, 1, 10], [size, 0, 3, 10], [size, 0, 4, 11], [size, 0, 5, 12]])  # the last one through pass_on, which decides nothing
        self.assertEqual([found["maps"][size]["calls"][call]["went"] for _, call, *_ in trail[1:]], [[[0, 0]], [[0, 1]], [[0, 1]], [[0, 0]]])

    def test_calls_left_out_are_counted(self):
        source = "from helper import size\n\n\ndef f(x):\n    return size('a') if x else size('b')\n\n\ndef g():\n    for i in range(43):\n        f(1)\n\n\ng()\n"
        found, trail = self.one({"main.py": source, "helper.py": HELPER})
        self.assertEqual(found["runs"]["x"]["missed"], {"main.py::f": 3, "helper.py::size": 3})
        self.assertEqual({trail[above][0] for fn, _, above, *_ in trail if fn == "helper.py::size"}, {"main.py::f"})  # none is handed to g
        self.assertNotIn("missed", self.one({"main.py": source.replace("43", "3"), "helper.py": HELPER})[0]["runs"]["x"])

    def test_a_package_that_calls_itself_by_name(self):
        found, _ = self.one({"__init__.py": "", "main.py": "import timeit\n", "till.py": "from shop.helper import size\n\n\ndef pay(x):\n    return size(x) if x else 0\n", "helper.py": HELPER},
                            run="timeit", args=["-n1", "-r1", "-s", "from shop.till import pay", "pay('a')"])
        self.assertEqual(sorted(found["maps"]), ["helper.py::size", "till.py::pay"])

    def test_errors_say_which_line_they_came_through(self):
        source = "def f():\n    try:\n        try:\n            int('1')\n            int('x')\n        finally:\n            y = 1\n    except ValueError:\n        return y\n\n\nf()\n"
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "main.py").write_text(source)
            found = record_paths.record({**CONF, "words": {}, "inputs": [{"id": "a", "ask": "?", "choices": [{"id": "x", "label": "X"}]}]}, Path(d))
        self.assertEqual(found["maps"]["main.py::f"]["calls"], [{"went": [[-1, 1, 5], [0, 1, 5]]}])

    def test_words_for_the_second_of_two(self):
        maps = {"m.py::f": {"steps": record_paths.Module("m.py", "def f(x):\n    if x:\n        a()\n    if x:\n        b()\n").logic("f")}}
        record_paths.describe(maps, {"m.py::f#x@2": "again"})
        self.assertEqual([s["ways"][0].get("say") for s in maps["m.py::f"]["steps"]], [None, "again"])
        for wrong in ("x@3", "x@0", "a()@2", "a()@0"):
            with self.subTest(wrong), self.assertRaises(SystemExit):
                record_paths.describe(maps, {f"m.py::f#{wrong}": "never"})

    def test_loops_and_else_if(self):
        source = "def f(xs):\n    for x in xs:\n        if x == 1:\n            continue\n        elif x == 2:\n            break\n        else:\n            y = 1 if x else 2\n    while xs:\n        xs.pop()\n    return xs if y else None\n"
        steps = record_paths.Module("m.py", source).logic("f")
        self.assertEqual([(s["t"], s.get("kind")) for s in steps], [("loop", "for"), ("loop", "while"), ("if", None)])
        [fork] = steps[0]["body"]
        self.assertEqual([w.get("text") for w in fork["ways"]], ["x == 1", "x == 2", None])
        self.assertEqual([w["body"][0].get("how", w["body"][0]["t"]) for w in fork["ways"]], ["continue", "break", "if"])
        self.assertEqual([w["body"][0]["text"] for w in steps[2]["ways"]], ["xs", "None"])

    def test_how_it_ends(self):
        found = self.record(inputs=CONF["inputs"][:1])
        self.assertEqual(found["runs"]["number"]["end"], {"how": "finished", "text": ""})
        self.assertEqual(found["runs"]["number"]["printed"], ["short"])
        self.assertEqual(found["runs"]["secret"]["end"], {"how": "stopped", "text": "that is a secret", "at": {"module": "main.py", "line": 15}})
        self.assertEqual(found["runs"]["empty"]["end"]["how"], "failed")
        self.assertIn("ValueError", found["runs"]["empty"]["end"]["text"])

    def refuses(self, expected, /, **more):
        with self.assertRaises(SystemExit) as stopped:
            self.record(inputs=CONF["inputs"][:1], **more)
        self.assertIn(expected, str(stopped.exception))

    def test_words_about_code_that_is_not_there(self):
        self.refuses("there 0 times", words={"main.py::main#gone": "?"})
        self.refuses("which no run went into", aside=["helper.py::unused"])
        self.refuses("outside the made-up files", files={"in": "12", "../out": "x"})
        self.refuses("need the Python library", needs=["no_such_library"])


class Cities(unittest.TestCase):
    def main(self, language):
        """What main writes for a city in this language, or in these."""
        with tempfile.TemporaryDirectory() as d:
            root, project = Path(d) / "code", Path(d) / "projects" / "tiny"
            root.mkdir()
            project.mkdir(parents=True)
            for name, text in {"main.py": MAIN, "helper.py": HELPER, "page.js": "export const a = 1;\n"}.items():
                (root / name).write_text(text)
            (project / "city.json").write_text(json.dumps({"title": "T", "repo": "../../code", "root": ".", **({"language": language} if language else {})}))
            (project / "paths.json").write_text(json.dumps({**CONF, "inputs": CONF["inputs"][:1]}))
            with patch.object(record_paths, "HERE", Path(d)), patch.object(sys, "argv", ["record_paths.py", str(project)]), redirect_stdout(StringIO()):
                record_paths.main()
            return json.loads((Path(d) / "data" / "tiny" / "paths.json").read_text())["sets"][0]

    def test_the_python_in_a_city_that_has_it(self):
        for language in (None, "python", ["python"], ["python", "javascript"], ["javascript", "python"]):
            with self.subTest(language):
                self.assertEqual({about["module"] for about in self.main(language)["maps"].values()}, {"main.py", "helper.py"})

    def test_more_than_one_set_of_runs(self):
        with tempfile.TemporaryDirectory() as d:
            project = Path(d) / "projects" / "tiny"
            project.mkdir(parents=True)
            (Path(d) / "main.py").write_text(MAIN)
            (Path(d) / "helper.py").write_text(HELPER)
            (project / "city.json").write_text(json.dumps({"title": "T", "repo": "../..", "root": "."}))
            for name, title in {"paths-b.json": "B", "paths-a.json": "A", "paths.json": "Z"}.items():
                (project / name).write_text(json.dumps({**CONF, "title": title, "copy": ["*.py"], "inputs": CONF["inputs"][:1]}))
            with patch.object(record_paths, "HERE", Path(d)), patch.object(sys, "argv", ["record_paths.py", str(project)]), redirect_stdout(StringIO()):
                record_paths.main()
            self.assertEqual([s["title"] for s in json.loads((Path(d) / "data" / "tiny" / "paths.json").read_text())["sets"]], ["Z", "A", "B"])

    def test_a_city_without_python(self):
        for language in ("rust", ["javascript"]):
            with self.subTest(language), self.assertRaisesRegex(SystemExit, "Only Python"):
                self.main(language)


class Example(unittest.TestCase):
    def test_the_words_still_match_the_code(self):
        here = Path(__file__).parent
        conf = json.loads((here / "projects/code_worlds/paths.json").read_text())
        maps = {}
        for fn in {key.split("#")[0] for key in conf["words"]} | {conf["open"]}:
            name, path = fn.split("::", 1)
            maps[fn] = {"steps": record_paths.Module(name, (here / name).read_text()).logic(path)}
        record_paths.describe(maps, conf["words"])  # stops if one of them is not in the code
        self.assertTrue(maps[conf["open"]]["steps"])


if __name__ == "__main__":
    unittest.main()
