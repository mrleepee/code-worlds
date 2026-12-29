"""python3 -m unittest compare_test: makes a small shop, changes it, and looks at what is said to be different."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import compare

BEFORE = {
    "shop/pay.py": '"""Take money."""\nRATE = 2\n\n\ndef total(prices):\n    """Add up."""\n    return sum(prices)\n\n\ndef refund(price):\n    return -price\n',
    "shop/order.py": "from shop.pay import total\n\n\ndef order(prices):\n    return total(prices)\n\n\ndef quote(prices):\n    return order(prices)\n",
    "shop/desk.py": "from shop.pay import refund\n\n\ndef back(price):\n    return refund(price)\n",
    "shop/post.py": "from shop.old import stamp\n\n\ndef send(what):\n    return stamp(what)\n",
    "shop/old.py": "def stamp(what):\n    return what\n",
    "shop/words.py": 'def hello():\n    """Say hello."""\n    return 1\n',
    "shop/kept.py": "def alone():\n    return 1\n",
    "readme.md": "One\n",
}
AFTER = {
    **BEFORE,
    "shop/pay.py": '"""Take money."""\nRATE = 2\n\n\ndef total(prices, tax=0):\n    """Add up."""\n    return sum(prices) + tax\n',
    "shop/post.py": "from shop.label import Label\n\n\ndef send(what):\n    return Label(what)\n",
    "shop/label.py": "class Label:\n    def __init__(self, what):\n        self.what = what\n",
    "shop/words.py": 'def hello():\n    """Greet somebody."""\n    return 1  # one\n',
    "readme.md": "Two\n",
}
del AFTER["shop/old.py"]


class Shop(unittest.TestCase):
    def setUp(self):
        room = tempfile.TemporaryDirectory()
        self.addCleanup(room.cleanup)
        self.room = Path(room.name).resolve()
        self.repo, self.folder = self.room / "repo", self.room / "projects/shop"
        self.repo.mkdir()
        self.folder.mkdir(parents=True)
        self.git("init", "-q", "-b", "main")
        (self.folder / "city.json").write_text(json.dumps({"title": "Shop", "repo": str(self.repo), "root": "shop"}))
        self.first = self.commit(BEFORE)

    def git(self, *args):
        return subprocess.run(["git", "-c", "user.name=T", "-c", "user.email=t@example.com", *args], cwd=self.repo, check=True, capture_output=True, text=True).stdout.strip()

    def commit(self, files):
        for path in self.repo.rglob("*"):
            if path.is_file() and ".git" not in path.parts:
                path.unlink()
        for name, text in files.items():
            (self.repo / name).parent.mkdir(parents=True, exist_ok=True)
            (self.repo / name).write_text(text)
        self.git("add", "-A")
        self.git("commit", "-qm", "work")
        return self.git("rev-parse", "HEAD")


class Comparing(Shop):
    def compared(self, files, change=None):
        head = self.commit(files)
        self.out = compare.build(self.folder, change or {"id": "x", "title": "X", "state": "open", "body": ""}, self.first, head, self.room / "data")
        self.world = json.loads((self.out / "world.json").read_text())
        return self.world["change"]

    def names(self, module, entries):
        return {self.world["modules"][module]["fns"][e["fn"]]["n"]: e for e in entries}

    def test_buildings(self):
        found = self.compared(AFTER)["modules"]
        self.assertEqual({k: m["status"] for k, m in found.items()}, {"pay.py": "changed", "post.py": "changed", "label.py": "new", "old.py": "gone", "words.py": "words"})
        total, refund = found["pay.py"]["fns"]
        self.assertEqual((total["status"], total["took"]), ("changed", ["prices"]))
        self.assertEqual((refund["name"], refund["status"]), ("refund", "gone"))
        self.assertEqual(found["post.py"]["fns"][0]["starts"], ["Label"])
        self.assertEqual(found["post.py"]["fns"][0]["stops"], ["stamp"])

    def test_routes(self):
        routes = {(r["from"], r["to"]): r for r in self.compared(AFTER)["routes"]}
        self.assertEqual({k: r["status"] for k, r in routes.items()}, {("order.py", "pay.py"): "changed", ("desk.py", "pay.py"): "changed", ("post.py", "label.py"): "new", ("post.py", "old.py"): "gone"})
        self.assertEqual(routes["desk.py", "pay.py"]["gone"], [["back", "refund"]])  # it still imports what isn't there
        self.assertEqual(routes["order.py", "pay.py"]["answers"], ["total"])
        self.assertEqual(routes["post.py", "old.py"]["gone"], [["send", "stamp"]])

    def test_a_call_that_is_made_differently_changes_the_route(self):
        found = self.compared({**BEFORE, "shop/order.py": BEFORE["shop/order.py"].replace("total(prices)", "total(prices[1:])")})
        self.assertEqual([(r["from"], r["status"], r["asked"]) for r in found["routes"]], [("order.py", "changed", [["order", "total"]])])

    def test_who_relies_on_a_change(self):
        touched = self.compared(AFTER)["touched"]
        order = self.names("order.py", touched["order.py"])
        self.assertEqual((order["order"]["steps"], order["quote"]["steps"]), (1, 2))
        self.assertEqual(order["quote"]["end"][0], "pay.py")
        self.assertEqual(self.names("desk.py", touched["desk.py"])["back"]["lost"], "refund")
        self.assertNotIn("words.py", touched)
        self.assertNotIn("kept.py", touched)

    def test_using_a_name_that_is_set_to_something_else(self):
        first = {**BEFORE, "shop/pay.py": BEFORE["shop/pay.py"].replace("return sum(prices)", "return sum(prices) * RATE"), "shop/kept.py": "from shop.pay import RATE\n\n\ndef alone():\n    return RATE\n"}
        self.first = self.commit(first)
        found = self.compared({**first, "shop/pay.py": first["shop/pay.py"].replace("RATE = 2", "RATE = 3")})
        total = self.names("pay.py", found["touched"]["pay.py"])
        self.assertEqual((list(total), total["total"]["on"]), (["total"], "RATE"))
        self.assertEqual(found["modules"]["pay.py"]["sets"], ["RATE"])
        self.assertEqual(self.names("order.py", found["touched"]["order.py"])["quote"]["steps"], 3)
        self.assertEqual(self.names("kept.py", found["touched"]["kept.py"])["alone"]["on"], "RATE")
        self.assertEqual({r["from"]: r["answers"] for r in found["routes"]}, {"kept.py": ["RATE"]})

    def test_making_an_object_relies_on_its_init(self):
        self.first = self.commit(AFTER)
        found = self.compared({**AFTER, "shop/label.py": AFTER["shop/label.py"].replace("= what", "= [what]")})
        self.assertIn("send", self.names("post.py", found["touched"]["post.py"]))

    def test_what_is_gone_still_stands_and_the_city_does_not_move(self):
        (self.folder / "places.json").write_text("{}")
        self.compared(AFTER)
        self.assertEqual((self.folder / "places.json").read_text(), "{}")
        old = self.world["modules"]["old.py"]
        self.assertEqual((old["in"], old["out"]), ([], []))
        spots = [(m["x"], m["z"]) for m in self.world["modules"].values()]
        self.assertEqual(len(spots), len(set(spots)))
        self.assertIn("def stamp", (self.out / "src/old.py.txt").read_text())

    def test_a_file_that_moved(self):
        files = {("shop/till.py" if k == "shop/pay.py" else k): v.replace("shop.pay", "shop.till") for k, v in BEFORE.items()}
        found = self.compared(files)
        self.assertEqual((found["modules"]["till.py"]["was"], found["modules"]["pay.py"]["now"]), ("pay.py", "till.py"))
        self.assertEqual(found["modules"]["till.py"]["fns"], [])
        self.assertEqual(found["touched"], {})

    def test_files_that_are_not_drawn_and_their_lines(self):
        found = self.compared(AFTER)
        self.assertEqual([(f["path"], f["status"], f["is"], f["why"]) for f in found["elsewhere"]], [("readme.md", "changed", "document", "plain")])
        rows = json.loads((self.out / "diff" / found["elsewhere"][0]["diff"]).read_text())["rows"]
        self.assertEqual(rows, [["@", 1, 1, ""], ["-", 1, None, "One"], ["+", None, 1, "Two"]])

    def test_words_that_are_no_longer_true(self):
        (self.folder / "jobs.json").write_text(json.dumps({"old.py": ["Stamping", "old.py::stamp"], "never.py": ["Nothing", "never.py::x"]}))
        self.assertEqual(self.compared(AFTER)["stale"], ["jobs.json: no module old.py", "old.py::stamp: no such file"])

    def test_people_whose_building_is_in_neither_version(self):
        city = json.loads((self.folder / "city.json").read_text())
        person = lambda who, at, others: {"id": who, "name": who.capitalize(), "of": "work", "at": at, "with": [[other, "We talk.", None] for other in others]}
        (self.folder / "city.json").write_text(json.dumps({**city, "people": [person("cashier", "pay.py", ["driver", "keeper"]), person("driver", "later.py", ["cashier"]), person("keeper", "kept.py", ["cashier"])]}))
        self.compared(AFTER)
        people = {c["id"]: [w["id"] for w in c["with"]] for c in self.world["cast"]}
        self.assertNotIn("driver", people)
        self.assertEqual(people["cashier"], ["keeper"])
        # What everyone says can be recorded.
        lines = subprocess.run(["node", compare.HERE / "lines.mjs", self.out / "world.json"], check=True, capture_output=True, text=True).stdout
        self.assertGreater(len(json.loads(lines)), 10)

    def test_new_code_in_no_borough(self):
        city = json.loads((self.folder / "city.json").read_text())
        (self.folder / "city.json").write_text(json.dumps({**city, "boroughs": [{"id": "all", "name": "All", "districts": ["(root)"]}]}))
        self.assertEqual(self.compared({**BEFORE, "shop/van/drive.py": "def go():\n    return 1\n"})["stale"], ["district van is in no borough"])
        world = json.loads((self.out / "world.json").read_text())
        boroughs = {b["id"]: b for b in world["boroughs"]}
        for district in world["districts"]:  # the page needs a borough, colours and a roof for every building
            self.assertIn(district["id"], boroughs[district["borough"]]["districts"])
            self.assertTrue(district["color"] and district["wall"] and district["shape"])
        self.assertEqual(boroughs["district van"]["name"], "Van")

    def test_lines_have_the_numbers_of_their_file(self):
        self.compared(AFTER)
        kept = self.out / ".code-worlds/after/.code-worlds"
        for name, files, sign in (("changes/shop/pay.py", AFTER, "+"), ("changes/shop/label.py", AFTER, "+"), ("removed/shop/old.py", BEFORE, "-")):
            lines, found = files[name.split("/", 1)[1]].split("\n"), 0
            for line in (kept / name).read_text().split("\n"):
                if line[:6].strip().isdigit():
                    self.assertEqual(line[8:], lines[int(line[:6]) - 1])
                    found += line[7] == sign
            self.assertTrue(found, name)
        self.assertIn("       -def refund(price):", (kept / "changes/shop/pay.py").read_text())

    def test_links_are_not_copied(self):
        (self.repo / "shop/link.py").symlink_to("/etc/passwd")
        self.git("add", "-A")
        self.git("commit", "-qm", "link")
        compare.copy_out(self.repo, "HEAD", self.room / "copy")
        self.assertTrue((self.room / "copy/shop/pay.py").exists())
        self.assertFalse(os.path.lexists(self.room / "copy/shop/link.py"))

    def test_paths_that_would_leave_the_folder(self):
        for path in ("/tmp/x", "../x", "a/../../x", ".git/config", "a/.GIT/hooks/x", ".code-worlds", ".Code-Worlds/about.md"):
            self.assertFalse(compare.safe(path), path)
        self.assertFalse(compare.safe("//etc/passwd"))
        self.assertTrue(compare.safe("shop/.env"))
        self.compared({**AFTER, ".code-worlds": "mine\n"})  # a file by the name of our own folder
        self.assertTrue((self.out / ".code-worlds/after/.code-worlds/about.md").is_file())

    def test_changes_are_kept_under_the_name_of_their_file(self):
        self.compared({**{k: v for k, v in BEFORE.items() if k != "shop/old.py"}, "shop/new/old.py": BEFORE["shop/old.py"], ".env": "KEY=1\n"})
        kept = self.out / ".code-worlds/after/.code-worlds"
        self.assertEqual({p.relative_to(kept).as_posix() for p in kept.rglob("*") if p.is_file()}, {"about.md", "changes/.env", "changes/shop/new/old.py", "removed/shop/old.py"})
        self.assertNotIn("KEY", (kept / "about.md").read_text())
        self.assertNotIn("-def stamp", (kept / "changes/shop/new/old.py").read_text())  # what was in the old place stays under its name

    def test_a_version_that_cannot_be_read(self):
        broken = {**BEFORE, "shop/pay.py": "def total(:\n"}
        with mock.patch("builtins.print"):
            found = self.compared(broken)
            self.assertEqual({k: m["status"] for k, m in found["modules"].items()}, {"pay.py": "unread"})
            self.assertEqual((found["routes"], found["touched"]), ([], {}))
            self.assertEqual(found["unsure"], {"order.py": ["pay.py"], "desk.py": ["pay.py"]})
            self.first = self.git("rev-parse", "HEAD")
            found = self.compared(BEFORE)
        self.assertEqual((found["modules"]["pay.py"]["status"], found["modules"]["pay.py"]["unread"]), ("changed", True))
        self.assertEqual((found["routes"], found["touched"]), ([], {}))

    def test_an_init_that_relies_on_a_change(self):
        first = {**AFTER, "shop/label.py": "SIZE = 1\n\n\nclass Label:\n    def __init__(self, what):\n        self.what = what * SIZE\n"}
        self.first = self.commit(first)
        touched = self.compared({**first, "shop/label.py": first["shop/label.py"].replace("SIZE = 1", "SIZE = 2")})["touched"]
        self.assertEqual(set(self.names("label.py", touched["label.py"])), {"Label", "__init__"})
        self.assertEqual(self.names("post.py", touched["post.py"])["send"]["steps"], 3)

    def test_a_copy_is_not_read_as_part_of_a_city(self):
        self.compared(AFTER)
        from read_python import read
        self.assertEqual(read(self.room / "data", None, ""), {})


GH = """#!PYTHON
import json, sys
one = {"number": 7, "title": "Tax", "user": {"login": "ann"}, "state": "closed", "merged_at": "2026-01-02T00:00:00Z", "updated_at": "2026-01-03T00:00:00Z", "html_url": "u", "body": "Adds tax.", "base": {"sha": "BASE"}, "head": {"sha": "HEAD"}}
asked = sys.argv[2]
if "state=open" in asked: print(json.dumps([{**one, "number": 9, "state": "open", "merged_at": None, "draft": True}]))
elif "state=closed" in asked: print(json.dumps([one, {**one, "number": 6, "merged_at": None}]))
elif asked == "repos/ann/shop/pulls/7": print(json.dumps(one))
else: sys.exit("gh: Not Found (HTTP 404)")
"""


class PullRequests(Shop):
    def setUp(self):
        super().setUp()
        self.git("branch", "work")
        self.base = self.commit({**BEFORE, "shop/kept.py": "def alone():\n    return 2\n"})  # main went on after the work began
        self.git("checkout", "-q", "work")
        self.head = self.commit(AFTER)
        self.git("remote", "add", "origin", "git@github.com:ann/shop.git")
        tools = self.room / "tools"
        tools.mkdir()
        (tools / "gh").write_text(GH.replace("PYTHON", sys.executable).replace("BASE", self.base).replace("HEAD", self.head))
        (tools / "gh").chmod(0o755)
        path = mock.patch.dict(os.environ, {"PATH": f"{tools}{os.pathsep}{os.environ['PATH']}"})
        path.start()
        self.addCleanup(path.stop)

    def test_the_list(self):
        self.assertEqual([(p["number"], p["state"]) for p in compare.pulls(self.repo)], [(9, "open"), (7, "merged")])

    def test_it_starts_where_the_work_began(self):
        out, change = compare.make(self.folder, ["7"], self.room / "data")
        self.assertEqual((change["id"], change["author"], change["state"]), ("pr-7", "ann", "merged"))
        found = json.loads((out / "world.json").read_text())["change"]
        self.assertNotIn("kept.py", found["modules"])
        about = json.loads((out / "repo.json").read_text())
        self.assertEqual(about["of"], str(self.repo))
        self.assertIn("Adds tax.", (Path(about["path"]) / ".code-worlds/about.md").read_text())
        self.assertIn("+def total(prices, tax=0)", (Path(about["path"]) / ".code-worlds/changes/shop/pay.py").read_text())

    def test_one_that_is_not_there(self):
        with self.assertRaisesRegex(compare.Trouble, "Not Found"):
            compare.make(self.folder, ["8"], self.room / "data")

    def test_a_repository_that_is_not_on_github(self):
        self.git("remote", "set-url", "origin", "https://example.com/ann/shop")
        with self.assertRaisesRegex(compare.Trouble, "doesn't come from GitHub"):
            compare.pulls(self.repo)


if __name__ == "__main__":
    unittest.main()
