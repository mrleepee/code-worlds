"""python3 -m unittest introduce_test: gives a small shop its first lines from a made-up Claude, and changes the code."""
import contextlib
import copy
import io
import json
import subprocess
import tempfile
import unittest
import unittest.mock
from pathlib import Path

import introduce

SOURCE = '"""Selling."""\n\n\nclass Till:\n    size = 3\n\n    def add(self, n):\n        return n + 1\n\n\ndef total(prices):\n    """The sum."""\n    return sum(prices)\n'


def shop():
    fns = [{"n": "Till", "k": "class", "o": "", "a": 4, "b": 8, "d": ""}, {"n": "add", "k": "method", "o": "Till", "a": 7, "b": 8, "d": ""}, {"n": "total", "k": "function", "o": "", "a": 11, "b": 13, "d": "The sum."}]
    return {"shop.py": {"doc": "Selling.", "fns": fns, "source": SOURCE}}


def ready(modules):
    sources = {k: m["source"] for k, m in modules.items()}
    people = [one for k, m in modules.items() for one in introduce.everyone(k, m, m["source"])]
    for one in people:
        one["code"] = introduce.code_of(one, sources, modules)
    return people


class Introduce(unittest.TestCase):
    def written(self, modules, *answers):
        lines, asked = {}, iter(answers)
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            self.missed = introduce.write(ready(modules), modules, lines, lambda text: next(asked), lambda: None)
        return lines

    def test_everyone_gets_a_line_that_says_what_it_was_written_from(self):
        modules = shop()
        introduce.apply(modules, self.written(modules, {1: "I sell what is in the shop.", 2: "I hold the size of the till.", 3: "I add two to a number.", 4: "I add up the prices."}, {3: "I add one to a number."}))
        self.assertEqual(modules["shop.py"]["says"], ["I sell what is in the shop.", "doc"])
        self.assertEqual(modules["shop.py"]["fns"][1]["says"][0], "I add one to a number.")  # the check found the first one wrong
        self.assertEqual([f["says"][1] for f in modules["shop.py"]["fns"]], ["code", "code", "doc"])

    def test_a_line_goes_when_its_code_changes_and_only_that_one(self):
        modules = shop()
        lines = self.written(modules, {n: "I do one thing here." for n in range(1, 5)}, {})
        after = shop()
        after["shop.py"]["source"] = SOURCE.replace("sum(prices)", "sum(prices) + 1")
        introduce.apply(after, lines)
        self.assertEqual(["says" in f for f in after["shop.py"]["fns"]], [True, True, False])
        self.assertIn("says", after["shop.py"])

    def test_a_line_that_does_not_begin_with_I_is_asked_for_again(self):
        modules = shop()
        lines = self.written(modules, {1: "I sell what is in the shop.", 2: "I am the till.", 3: "I add one to `n`."}, {}, {1: "I hold the size of the till.", 2: "I add one to a number.", 3: "Nothing"}, {})
        self.assertEqual(sorted(lines), ["shop.py", "shop.py::Till", "shop.py::Till.add"])
        self.assertEqual(self.missed, ["shop.py::total: doesn't begin with what they do"])

    def test_it_stops_when_claude_does_not_answer(self):
        modules, asked = {f"{n}.py": copy.deepcopy(shop()["shop.py"]) for n in range(80)}, []

        def ask(text):
            asked.append(text)
            raise introduce.Trouble("signed out")
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            missed = introduce.write(ready(modules), modules, {}, ask, lambda: None)
        self.assertEqual(len(missed), 320)
        self.assertLess(len(asked), 3 + introduce.AT_ONCE)

    def test_claude_sees_the_code_and_only_the_beginning_of_a_long_class(self):
        till, add = ready(shop())[1:3]
        self.assertIn("return n + 1", till["code"])
        with unittest.mock.patch.object(introduce, "CLASS", 2):
            short = ready(shop())[1]["code"]
        self.assertNotIn("return n + 1", short)
        self.assertIn("Its methods:\nadd)", short)
        self.assertIn("return n + 1", add["code"])
        text = introduce.question(ready(shop()), shop())
        self.assertIn("It has no description.", text)
        self.assertIn("Its authors' description: The sum.", text)

    def test_two_of_one_name_are_told_apart(self):
        modules = shop()
        modules["shop.py"]["fns"].append({**modules["shop.py"]["fns"][2], "a": 7, "b": 8})
        self.assertEqual([p["key"] for p in ready(modules)][3:], ["shop.py::total", "shop.py::total@2"])

    def test_a_file_without_functions_and_a_description_above_the_code_count_as_changes(self):
        def marks(key, source, *fns):
            return [p["mark"] for p in introduce.everyone(key, {"doc": "", "fns": list(fns)}, source)]
        self.assertNotEqual(marks("a.py", "LIMIT = 3\n"), marks("a.py", "LIMIT = 4\n"))
        old, new = ({"n": "go", "k": "function", "a": 2, "b": 2, "d": d} for d in ("Old.", "New."))
        code = "// a comment\nfunction go() {}\n"
        self.assertNotEqual(marks("a.js", code, old)[1], marks("a.js", code, new)[1])
        self.assertEqual(marks("a.py", code, old)[1], marks("a.py", code, new)[1])  # there it is among the lines

    def test_a_run_leaves_a_newer_build_and_the_lines_of_another_run_alone(self):
        with tempfile.TemporaryDirectory() as folder:
            home, modules = Path(folder), shop()
            (home / "src").mkdir()
            (home / "src/shop.py.txt").write_text(SOURCE)
            fresh = self.written(modules, {n: "I do one thing here." for n in range(1, 5)}, {})
            other = {"shop.py::total": {**fresh.pop("shop.py::total"), "line": "I came from another run."}, "gone.py": {"mark": "x", "line": "I left.", "from": "doc"}}
            introduce.save(home / "introductions.json", other)
            introduce.save(home / "world.json", {"modules": {"shop.py": {k: v for k, v in modules["shop.py"].items() if k != "source"}}, "built": "later"})
            introduce.put_in(home, fresh)
            world = json.loads((home / "world.json").read_text())
            self.assertEqual(world["built"], "later")
            self.assertEqual([f["says"][0] for f in world["modules"]["shop.py"]["fns"]], ["I do one thing here."] * 2 + ["I came from another run."])
            self.assertNotIn("gone.py", introduce.kept(home))

    def test_an_answer_that_makes_no_sense_is_trouble_and_does_not_end_the_run(self):
        for odd in ({"structured_output": None}, {"structured_output": {"lines": [{"n": 1, "line": None}]}}, {"structured_output": {}}, {}, {"is_error": True, "result": "limit"}):
            done = subprocess.CompletedProcess([], 0, json.dumps({"type": "result", **odd}), "")
            with unittest.mock.patch.object(introduce.subprocess, "run", return_value=done), self.assertRaises(introduce.Trouble):
                introduce.Writer("claude", "sonnet", {}).ask("?", ".")

    def test_a_model_on_this_computer_is_asked_there_and_signs_its_lines(self):
        words = {"content": '```json\n{"lines": [{"n": 1, "line": "I add  one."}]}\n```'}
        asked = []

        class Opener:
            def open(self, request, timeout):
                asked.append(request)
                return io.BytesIO(json.dumps({"message": words, "prompt_eval_count": 7, "eval_count": 3}).encode())
        with unittest.mock.patch.object(introduce.urllib.request, "build_opener", return_value=Opener()):
            local = introduce.Local("qwen3:8b")
            self.assertEqual(local.ask("?", "."), {1: "I add one."})
            words["content"] = "I would rather talk."
            with self.assertRaises(introduce.Trouble):
                local.ask("?", ".")
        self.assertEqual((asked[0].host, local.spent["input_tokens"]), ("127.0.0.1:11434", 14))
        modules, lines, answers = shop(), {}, iter([{n: "I do one thing here." for n in range(1, 5)}, {}])
        with contextlib.redirect_stdout(io.StringIO()):
            introduce.write(ready(modules), modules, lines, lambda text: next(answers), lambda: None, "qwen3:8b")
        introduce.apply(modules, lines)
        self.assertEqual(modules["shop.py"]["fns"][0]["says"], ["I do one thing here.", "code", "qwen3:8b"])
