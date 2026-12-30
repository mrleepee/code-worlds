"""python3 -m unittest introduce_test: gives a small shop its first lines from a made-up Claude, and changes the code."""
import contextlib
import copy
import io
import json
import re
import subprocess
import tempfile
import unittest
import unittest.mock
from pathlib import Path

import compare_test
import extract
import introduce
import serve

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
        """What everyone gets when a made-up Claude answers with these, by number. It gives each the name that stands beside that number in the question."""
        lines, answers = {}, iter(answers)

        def ask(text):
            names = dict(re.findall(r"^--- (\d+): (.+) \(.+\)$", text, re.M))
            return [(n, names[str(n)], line) for n, line in next(answers).items()]
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            self.missed = introduce.write(ready(modules), modules, lines, ask, lambda: None)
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

    def asked_twice(self, *answers):
        """What someone with a comment gets when Claude answers these, line by line. None corrects nothing, and Trouble is raised. Returns the line, what is missing and the questions."""
        modules, asked, lines, answers = {"till.py": {"doc": "", "source": "def total(p):\n    return sum(p)\n", "fns": [{"n": "total", "k": "function", "o": "", "a": 1, "b": 2, "d": "Return the sum of all the prices that are in the till."}]}}, [], {}, iter(answers)

        def ask(text):
            asked.append(text)
            line = next(answers)
            if isinstance(line, Exception):
                raise line
            return [(1, "total", line)] if line else []
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            missed = introduce.write(ready(modules)[1:], modules, lines, ask, lambda: None)
        return lines.get("till.py::total", {}).get("line"), missed, asked

    CLOSE, OWN = "I return the sum of all the prices that are in the till.", "I add up what is in the till."

    def test_a_line_that_repeats_the_comment_is_asked_for_again_with_the_reason(self):
        line, missed, asked = self.asked_twice(self.CLOSE, None, self.OWN, None)
        self.assertEqual((line, missed), (self.OWN, []))
        self.assertNotIn("were refused", asked[0])
        self.assertIn("1: repeats the comment", asked[2])

    def test_a_close_line_is_kept_if_nothing_better_comes(self):
        for second in ([self.CLOSE, None], ["I add " + "more " * 80, None], ["Nothing", None], [introduce.Trouble("limit")]):
            self.assertEqual(self.asked_twice(self.CLOSE, None, *second)[:2], (self.CLOSE, []), second)
        self.assertEqual(self.asked_twice(self.CLOSE, "I take the prices of all.", None)[0], "I take the prices of all.")  # it is checked too

    def test_only_lines_that_were_refused_are_said_to_be(self):
        line, _, asked = self.asked_twice(introduce.Trouble("connection reset by peer"), self.OWN, None)
        self.assertEqual(line, self.OWN)
        self.assertNotIn("refused", asked[1] + asked[2])
        self.assertNotIn("refused", self.asked_twice(None, self.OWN, None)[2][1])  # there was no line at all

    def test_only_someone_whose_code_is_about_claude_may_name_it(self):
        one = {"key": "a.py::ask", "doc": "", "code": "run('claude')"}
        self.assertEqual((introduce.wrong("I pass a question to Claude.", one), introduce.wrong("I pass a question to Claude.", {**one, "code": "x"})), ("", "names Claude"))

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
        self.assertIn("No comment describes it.", text)
        self.assertIn("Comment in the code: The sum.", text)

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

    def test_lines_that_have_slipped_to_a_neighbour_are_asked_for_again(self):
        modules, lines, asked = shop(), {}, []
        names, says = ["shop.py", "Till", "Till.add", "total"], ["I sell what is in the shop.", "I hold the size of the till.", "I add one to a number.", "I add up the prices."]

        def ask(text):
            asked.append(text)
            if len(asked) == 1:  # it left out the second, and everyone after it got the line of the next
                return [(1, names[0], says[0]), (2, names[2], says[2]), (3, names[3], says[3])]
            return [(n, name, line) for n, (name, line) in enumerate(zip(names[1:], says[1:]), 1)] if "Write the 3 lines" in text else []
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(introduce.write(ready(modules), modules, lines, ask, lambda: None), [])
        self.assertEqual([lines[k]["line"] for k in ("shop.py", "shop.py::Till", "shop.py::Till.add", "shop.py::total")], says)

    def test_a_correction_under_the_wrong_name_puts_both_people_in_doubt(self):
        modules, lines, asked, names = shop(), {}, [], ["shop.py", "Till", "Till.add", "total"]

        def ask(text):
            asked.append(text)
            if len(asked) == 1:
                return [(n, name, "I do the first thing.") for n, name in enumerate(names, 1)]
            if len(asked) == 2:  # it means the third
                return [(2, "Till.add", "I do the right thing.")]
            return [(1, "Till", "I do another thing."), (2, "Till.add", "I do another thing.")] if len(asked) == 3 else []
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(introduce.write(ready(modules), modules, lines, ask, lambda: None), [])
        self.assertEqual([lines[k]["line"] for k in ("shop.py", "shop.py::Till", "shop.py::Till.add", "shop.py::total")], ["I do the first thing.", "I do another thing.", "I do another thing.", "I do the first thing."])

    def test_names_are_compared_without_what_is_put_around_them_and_twins_are_told_apart(self):
        modules = shop()
        fns = modules["shop.py"]["fns"]
        fns += [{**fns[2], "a": 7, "b": 8}, {**fns[1], "n": "'use it'"}]
        batch = ready(modules)
        said = [(1, "shop.py (the module as a whole)", "A"), (3, "`Till.add`", "B"), (4, "total (a function)", "C"), (5, "total", "D"), (6, "Till.'use it'", "E")]
        self.assertEqual(introduce.sorted_out(batch, said), ({1: "A", 3: "B", 4: "C", 6: "E"}, {4, 5}))
        self.assertIn("--- 5: total@2 (a function)", introduce.question(batch, modules))


class Changing(compare_test.Shop):
    """The city of a small shop, and a pull request in it, with a made-up Claude."""

    def setUp(self):
        super().setUp()
        self.city, self.asked, self.count = self.room / "data/shop", [], 0
        for patch in (unittest.mock.patch.object(introduce, "HERE", self.room), unittest.mock.patch.object(extract, "HERE", self.room), unittest.mock.patch.object(introduce.Writer, "ask", lambda _, text, room: self.answer(text)),
                      unittest.mock.patch.object(serve, "find_claude", lambda: ("claude", "")), unittest.mock.patch.object(serve, "surroundings", lambda _: {}), unittest.mock.patch.dict("os.environ", {"CLAUDE_CONFIG_DIR": str(self.room / "own")})):
            patch.start()
            self.addCleanup(patch.stop)

    def answer(self, text):
        if "A colleague wrote" in text:
            return []
        people = re.findall(r"^--- (\d+): (.+) \(.+\)$", text, re.M)
        self.count += 1
        self.asked += [name for _, name in people]
        return [(int(n), name, f"I speak line {n} of question {self.count}.") for n, name in people]

    def build(self):
        """As extract.py does."""
        city = extract.City(self.folder)
        (self.city / "src").mkdir(parents=True, exist_ok=True)
        (self.city / "world.json").write_text(json.dumps(city.build()))
        (self.city / "repo.json").write_text(json.dumps({"path": str(self.repo), "project": str(self.folder)}))
        for key, module in city.modules.items():
            (self.city / "src" / (key.replace("/", "__") + ".txt")).write_text(module["source"])

    def run_it(self, *args):
        """Who was asked about."""
        self.asked, out = [], io.StringIO()
        with unittest.mock.patch("sys.argv", ["introduce.py", "shop", *args]), contextlib.redirect_stdout(out):
            introduce.main()
        self.said = out.getvalue()
        return sorted(self.asked)

    def says(self, at):
        world = json.loads((at / "world.json").read_text())
        return {key: m.get("says", [None])[0] for key, m in world["modules"].items()} | {f"{key} {f['n']}": f.get("says", [None])[0] for key, m in world["modules"].items() for f in m["fns"]}

    def test_a_pull_request_has_lines_written_only_for_what_it_changes_and_a_merge_keeps_them(self):
        self.build()
        self.assertEqual(len(self.run_it()), len(self.says(self.city)))
        self.assertEqual(self.run_it(), [])  # nothing has changed
        before, first = self.says(self.city), introduce.kept(self.city)
        head = self.commit(compare_test.AFTER)
        change = compare_test.compare.build(self.folder, {"id": "pr-7", "title": "Work", "state": "open", "body": ""}, self.first, head, self.room / "data")
        self.assertIsNone(self.says(change)["pay.py total"])
        self.run_it("pr-7")
        self.assertLessEqual({"Label", "Label.__init__", "label.py", "send", "total"}, set(self.asked))
        self.assertFalse({"kept.py", "alone", "order", "quote", "stamp", "hello"} & set(self.asked))
        there = self.says(change)
        self.assertEqual((there["kept.py alone"], there["pay.py total"] != before["pay.py total"]), (before["kept.py alone"], True))
        self.assertEqual({k: v for k, v in introduce.kept(self.city).items() if "|" not in k}, first)  # the city's own are as they were
        self.assertEqual(self.says(self.city), before)
        self.assertEqual(self.run_it("pr-7"), [])
        self.build()  # it is merged
        self.assertEqual(self.says(self.city)["pay.py total"], there["pay.py total"])
        self.assertEqual(self.run_it(), ["hello"])  # only its words changed there, which doesn't count in a pull request
        self.assertEqual((self.says(self.city)["pay.py total"], [k for k in introduce.kept(self.city) if "|" in k]), (there["pay.py total"], []))

    def test_private_files_are_not_sent(self):
        self.build()
        (self.repo / ".claude").mkdir()
        (self.repo / ".claude/settings.json").write_text(json.dumps({"permissions": {"deny": ["Read(./shop/pay.py)", "Read(old.py)", "Read(//elsewhere/**)", "Bash(ls)"]}}))
        self.assertFalse({"pay.py", "total", "refund", "old.py", "stamp"} & set(self.run_it()))
        self.assertIn("2 files are not sent", self.said)
        self.assertIsNone(self.says(self.city)["pay.py total"])
        self.assertIn("order", self.asked)

    def test_nothing_is_sent_if_reading_is_denied_altogether(self):
        self.build()
        (self.repo / ".claude").mkdir()
        for rule in ("Read", "Read()", "Read(*)", "Read(**)", "*", f"Read(/{self.repo}/**)"):
            (self.repo / ".claude/settings.json").write_text(json.dumps({"permissions": {"deny": [rule]}}))
            self.assertEqual(self.run_it(), [], rule)


if __name__ == "__main__":
    unittest.main()
