"""python3 -m unittest plan_test: draws plans over a small shop, and looks at what the code says about them."""

import json
import subprocess
import tempfile
import unittest
from pathlib import Path

import plan

SHOP = {
    "shop/pay.py": '"""Take money."""\nRATE = 2\n\n\ndef total(prices):\n    return sum(prices)\n\n\ndef refund(price):\n    return -price * RATE\n',
    "shop/order.py": "from shop.pay import total\n\n\ndef order(prices):\n    return total(prices)\n\n\ndef quote(prices):\n    return order(prices)\n",
    "shop/desk.py": "from shop.pay import refund\n\n\ndef back(price):\n    return refund(price)\n",
    "shop/post.py": "from shop.old import stamp\n\n\ndef send(what):\n    return stamp(what)\n",
    "shop/old.py": "def stamp(what):\n    return what\n",
    "readme.md": "One\n",
}


def file(path, change, *functions, why="Why.", **more):
    return {"path": path, "change": change, "why": why, "functions": [{"name": n, "change": c, "why": f"{n} why."} for n, c in functions], **more}


def route(a, b, change):
    return {"from": a, "to": b, "change": change, "why": "Way."}


class Planning(unittest.TestCase):
    def setUp(self):
        room = tempfile.TemporaryDirectory()
        self.addCleanup(room.cleanup)
        self.room = Path(room.name).resolve()
        self.repo, self.folder = self.room / "repo", self.room / "projects/shop"
        self.folder.mkdir(parents=True)
        for name, text in SHOP.items():
            (self.repo / name).parent.mkdir(parents=True, exist_ok=True)
            (self.repo / name).write_text(text)
        subprocess.run(["git", "init", "-q"], cwd=self.repo, check=True)
        (self.folder / "city.json").write_text(json.dumps({"title": "Shop", "repo": str(self.repo), "root": "shop"}))

    def draw(self, files=(), routes=()):
        made = {"title": "Tax", "summary": "Adds tax.", "files": list(files), "routes": list(routes), "questions": []}
        self.change = plan.draw(self.folder, {"id": "plan-1", "version": 2, "asks": [{"ask": "Add tax"}], "plan": made}, self.room / "data")
        self.world = json.loads((self.room / "data/shop/changes/plan-1/world.json").read_text())
        self.mended = self.change["plan"]["mended"]
        return self.change

    def ways(self):
        return {(r["from"], r["to"]): r["status"] for r in self.change["routes"]}

    def test_a_change_reaches_those_who_rely_on_it(self):
        change = self.draw([file("shop/pay.py", "changed", ("total", "changed"), ("rate_of", "new"))])
        self.assertEqual([(f["i"], f["status"]) for f in change["modules"]["pay.py"]["fns"]], [(0, "changed"), (2, "new")])
        self.assertEqual(self.world["modules"]["pay.py"]["fns"][2]["n"], "rate_of")
        self.assertEqual({t["fn"]: t["steps"] for t in change["touched"]["order.py"]}, {0: 1, 1: 2})
        self.assertNotIn("desk.py", change["touched"])  # it uses another function
        self.assertEqual((self.ways(), change["routes"][0]["answers"], change["routes"][0]["found"]), ({("order.py", "pay.py"): "changed"}, ["total"], True))
        self.assertEqual(self.mended, [])

    def test_a_maker_named_without_its_class_is_drawn(self):
        makers = [(name, "new") for name in ("constructor", "__init__", "__new__", "__post_init__")]
        for path, change in (("shop/kit.py", "new"), ("shop/pay.py", "changed")):
            with self.subTest(change):
                self.draw([file(path, change, *makers)])
                self.assertEqual([f["n"] for f in self.world["modules"][path[5:]]["fns"]][-4:], [name for name, _ in makers])

    def test_a_new_building_stands_beside_what_is_there_and_nothing_real_moves(self):
        city = plan.City(self.folder)
        city.build()
        (self.folder / "places.json").write_text(plots := json.dumps(city.places.saved()))  # as extract.py leaves it
        self.draw([file("shop/order.py", "changed", ("order", "changed"))])
        before = {k: (m["x"], m["z"], m["out"], m["in"]) for k, m in self.world["modules"].items()}
        self.draw([file("shop/tax.py", "new", ("Tax", "new"), ("Tax.of", "new"), lines=300), file("shop/order.py", "changed", ("order", "changed"))], [route("shop/order.py", "shop/tax.py", "new")])
        new = self.world["modules"]["tax.py"]
        self.assertEqual((new["lines"], new["doc"], [plan.name_of(f) for f in new["fns"]]), (300, "Why.", ["Tax", "Tax.of"]))
        self.assertEqual({k: (m["x"], m["z"], m["out"], m["in"]) for k, m in self.world["modules"].items() if k != "tax.py"}, before)  # what the code says stays as it is
        self.assertEqual((self.change["modules"]["tax.py"]["status"], self.ways()["order.py", "tax.py"], self.mended), ("new", "new", []))
        self.assertIn("is not there yet", (self.room / "data/shop/changes/plan-1/src/tax.py.txt").read_text())
        self.assertFalse((self.repo / "shop/tax.py").exists())
        self.assertEqual((self.folder / "places.json").read_text(), plots)

    def test_what_the_plan_forgets_is_found(self):
        change = self.draw([file("shop/old.py", "removed"), file("shop/pay.py", "changed", ("refund", "removed"))])
        self.assertEqual((change["touched"]["post.py"][0]["lost"], change["touched"]["desk.py"][0]["lost"]), ("stamp", "refund"))
        self.assertEqual(self.ways(), {("post.py", "old.py"): "gone", ("desk.py", "pay.py"): "changed"})
        self.assertEqual(len(plan.forgotten(change)), 2)
        self.assertIn("post.py uses stamp", plan.measured(change))
        change = self.draw([file("shop/old.py", "removed"), file("shop/post.py", "changed", ("send", "changed"))], [route("shop/post.py", "shop/old.py", "removed")])
        self.assertEqual((plan.forgotten(change), change["touched"]), ([], {}))

    def test_a_constant_reaches_those_who_use_it(self):
        change = self.draw([file("shop/pay.py", "changed", ("RATE", "changed"))])
        self.assertEqual((change["touched"]["pay.py"][0]["on"], self.mended), ("RATE", []))
        self.assertIn("desk.py", change["touched"])

    def test_the_code_wins_where_the_plan_is_wrong(self):
        change = self.draw([file("shop/pay.py", "new", ("total()", "new"), ("nobody", "changed")), file("shop/gone.py", "changed"), file("shop/gone2.py", "removed"), file("../out.py", "new"), file("shop/pay.py", "changed")],
                           [route("shop/order.py", "shop/pay.py", "new"), route("shop/desk.py", "shop/old.py", "removed"), route("shop/desk.py", "shop/order.py", "changed"), route("shop/desk.py", "requests", "new")])
        self.assertEqual(change["modules"]["pay.py"]["status"], "changed")
        self.assertEqual([f["status"] for f in change["modules"]["pay.py"]["fns"]], ["changed", "changed"])
        self.assertEqual((self.ways()["order.py", "pay.py"], self.ways()["desk.py", "order.py"]), ("changed", "new"))
        self.assertNotIn(("desk.py", "old.py"), self.ways())
        self.assertTrue(change["modules"]["desk.py"]["found"])  # a new route means it has to change
        self.assertEqual(len(self.mended), 12, self.mended)
        self.assertEqual(set(change["modules"]), {"pay.py", "desk.py"})

    def test_files_without_a_building_are_listed(self):
        change = self.draw([file("readme.md", "changed"), file("shop/page.html", "new"), file("web/app.js", "new"), file("shop/app.ts", "new"), file("shop/__init__.py", "new"), file("shop/tests/pay_test.py", "new")])
        self.assertEqual({f["path"]: f["why"] for f in change["elsewhere"]}, {"readme.md": "plain", "shop/page.html": "plain", "web/app.js": "outside", "shop/app.ts": "unknown", "shop/__init__.py": "passes", "shop/tests/pay_test.py": "skipped"})
        self.assertEqual(change["modules"], {})

    def test_unknown_files_in_a_specification_are_found(self):
        made = {"files": [file("shop/tax.py", "new")]}
        text = "`shop/pay.py:3` `tax.py` `pay.py` `shop/tax.py` `shop/nope.py` `total` `readme.md` `lost.py`"
        self.assertEqual(plan.strangers(text, self.repo, made), ["shop/nope.py", "lost.py"])


if __name__ == "__main__":
    unittest.main()
