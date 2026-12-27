"""python3 -m unittest record_paths_test: a tiny program, run with every combination of its inputs."""
import json
import tempfile
import unittest
from pathlib import Path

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
    "words": {"main.py::main#text": {"ask": "Is there any text?"}}}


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
        numbers = {"inputs": [{**CONF["inputs"][0], "choices": [CONF["inputs"][0]["choices"][i] for i in (0, 2)]}, CONF["inputs"][1]]}
        found = self.record(**numbers)
        went = {key: {found["gates"][s["gate"]]["text"]: s["went"] for s in run["steps"] if "gate" in s} for key, run in found["runs"].items()}
        self.assertEqual(sorted(went), ["number|no", "number|yes", "secret|no", "secret|yes"])
        self.assertEqual(went["number|no"]["text"], {"yes": 1})
        self.assertEqual(went["secret|no"]["match text.strip()"], {'"secret"': 1})
        self.assertEqual(went["number|no"]["(n := len(text)) > 3"], {"no": 1})
        log = 'Path("been").exists() or not Path(sys.argv[1]).with_name("log").exists()'
        self.assertEqual((went["number|no"][log], went["number|yes"][log]), ({"yes": 1}, {"no": 1}))  # the earlier run left its file
        self.assertEqual(found["gates"]["main.py|0"]["ask"], "Is there any text?")
        self.assertEqual(next(s for s in found["runs"]["number|no"]["steps"] if "from" in s), {"from": "main.py", "to": "helper.py", "fn": "size"})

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
        self.refuses("not in the code", words={"main.py::main#gone": {"ask": "?"}})
        self.refuses("no run made", calls={"helper.py > main.py": "?"})
        self.refuses("outside the made-up files", files={"in": "12", "../out": "x"})
        self.refuses("need the Python library", needs=["no_such_library"])


class Example(unittest.TestCase):
    def test_the_words_still_match_the_code(self):
        here = Path(__file__).parent
        conf = json.loads((here / "projects/code_worlds/paths.json").read_text())
        gates = set()
        for name in {key.split("::")[0] for key in conf["words"]}:
            source = (here / name).read_text()
            mark = record_paths.Mark(name, source)
            mark.visit(record_paths.ast.parse(source))
            gates |= {f"{name}::{g['fn']}#{g['text']}" for g in mark.gates}
        self.assertEqual(set(conf["words"]) - gates, set())


if __name__ == "__main__":
    unittest.main()
