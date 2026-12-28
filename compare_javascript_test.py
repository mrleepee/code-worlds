"""python -m unittest compare_javascript_test (README.md says how to start it with the parser): changes a shop with a page in JavaScript, and looks at what is said to be different."""
import contextlib
import io
import json

import compare
from compare_test import BEFORE, Shop

PAGE = {
    "shop/pay.js": "// Takes money.\nexport const RATE = 2, twice = (x) => x * 2, half = (x) => x / 2;\nexport function total(prices) {\n  return prices.length;\n}\nexport function taxed(price) { return price * RATE; }\n",
    "shop/till.js": "import { half, total, twice } from './pay.js';\nexport class Till {\n  constructor() { this.sum = 0; }\n  ring(prices) { return total(prices); }\n  split(price) { return half(price); }\n  both(price) { return twice(price); }\n}\n",
    "shop/index.js": "export * from './pay.js';\n",
}


class ComparingJavaScript(Shop):
    def setUp(self):
        super().setUp()
        (self.folder / "city.json").write_text(json.dumps({"title": "Shop", "repo": str(self.repo), "root": "shop", "language": ["python", "javascript"]}))
        self.first = self.commit({**BEFORE, **PAGE})

    def compared(self, **files):
        head = self.commit({**BEFORE, **PAGE, **files})
        with contextlib.redirect_stdout(io.StringIO()):
            out = compare.build(self.folder, {"id": "x", "title": "X", "state": "open", "body": ""}, self.first, head, self.room / "data")
        self.world = json.loads((out / "world.json").read_text())
        return self.world["change"]

    def swapped(self, name, old, new):
        self.assertIn(old, PAGE[name])
        return self.compared(**{name: PAGE[name].replace(old, new)})

    def names(self, found, module):
        return [(self.world["modules"][module]["fns"][f["i"]]["n"], f["status"]) for f in found["modules"][module]["fns"]]

    def test_only_the_function_that_changes_on_a_shared_line(self):
        found = self.swapped("shop/pay.js", "x * 2", "x + x")
        self.assertEqual((self.names(found, "pay.js"), found["modules"]["pay.js"]["top"]), ([("twice", "changed")], "same"))
        self.assertEqual([self.world["modules"]["till.js"]["fns"][t["fn"]]["n"] for t in found["touched"]["till.js"]], ["both"])
        self.assertEqual([(r["from"], r["to"], r["status"], r["answers"]) for r in found["routes"]], [("till.js", "pay.js", "changed", ["twice"])])

    def test_a_function_that_is_put_in_or_taken_out_leaves_the_rest_alone(self):
        found = self.swapped("shop/pay.js", ", half = (x) => x / 2", "")
        self.assertEqual((found["modules"]["pay.js"]["top"], [f["name"] for f in found["modules"]["pay.js"]["fns"]]), ("same", ["half"]))
        found = self.swapped("shop/till.js", "  split(", "  more() {}\n  split(")
        self.assertEqual((found["modules"]["till.js"]["top"], self.names(found, "till.js")), ("same", [("more", "new")]))

    def test_a_const_that_gets_a_second_part(self):
        for before, after, fns in (("const one = () => 1;", "const one = () => 1, two = () => 2;", [("two", "new")]), ("const one = () => 1, two = () => 2;", "const one = () => 1;", [("two", "gone")]), ("let one = () => 1;", "export let one = () => 1;", [("one", "changed")])):
            self.first = self.commit({**BEFORE, **PAGE, "case.txt": before + after, "shop/one.js": f"{before}\nfunction go() {{ one(); }}\n"})
            found = self.compared(**{"shop/one.js": f"{after}\nfunction go() {{ one(); }}\n"})["modules"]["one.js"]
            self.assertEqual(([(f.get("name") or self.world["modules"]["one.js"]["fns"][f["i"]]["n"], f["status"]) for f in found["fns"]], found["top"]), (fns, "same"))

    def test_names_with_a_dollar(self):
        first = {"shop/one.js": "export const $make = (x) => x, make$ = (x) => x, LIST$ = [1];\n", "shop/two.js": "import { $make, make$, LIST$ } from './one.js';\nfunction a() { $make(1); make$(1); }\nfunction b() { return [...LIST$]; }\n"}
        self.first = self.commit({**BEFORE, **PAGE, **first})
        found = self.compared(**{**first, "shop/two.js": first["shop/two.js"].replace("(1)", "(2)")})
        self.assertEqual(found["routes"][0]["asked"], [["a", "$make"], ["a", "make$"]])
        found = self.compared(**{**first, "shop/one.js": first["shop/one.js"].replace("[1]", "[2]")})
        self.assertEqual([t.get("on") for t in found["touched"]["two.js"]], ["LIST$"])

    def test_a_change_of_words(self):
        self.assertEqual(self.swapped("shop/pay.js", "  return prices.length;", "  // How many.\n  return prices.length")["modules"]["pay.js"]["status"], "words")
        self.assertEqual(self.swapped("shop/pay.js", "// Takes money.", "// Takes all your money.")["modules"]["pay.js"]["status"], "words")

    def test_a_name_that_is_set_to_something_else(self):
        found = self.swapped("shop/pay.js", "RATE = 2", "RATE = 3")
        self.assertEqual((found["modules"]["pay.js"]["sets"], [t["on"] for t in found["touched"]["pay.js"]]), (["RATE"], ["RATE"]))

    def test_making_an_object_relies_on_its_constructor(self):
        desk = {"shop/desk.js": "import { Till } from './till.js';\nfunction open() { return new Till(); }\n"}
        self.first = self.commit({**BEFORE, **PAGE, **desk})
        found = self.compared(**desk, **{"shop/till.js": PAGE["shop/till.js"].replace("this.sum = 0", "this.sum = 1")})
        self.assertEqual(len(found["touched"]["desk.js"]), 1)

    def test_why_a_file_has_no_building(self):
        found = self.compared(**{"readme.md": "Two\n", "shop/index.js": "export * from './till.js';\n", "shop/a.ts": "x", "shop/b.rs": "x", "shop/dist/c.js": "x", "d.js": "x", "shop/bad.js": "function (\n", "shop/bad.py": "def (\n", "shop/look.css": "a{}", "LICENSE": "x"})
        self.assertEqual({f["path"]: (f["is"], f["why"]) for f in found["elsewhere"]}, {
            "readme.md": ("document", "plain"), "shop/look.css": ("style sheet", "plain"), "LICENSE": ("other file", "plain"), "shop/index.js": ("JavaScript", "passes"), "shop/a.ts": ("TypeScript", "unknown"),
            "shop/b.rs": ("Rust", "unset"), "shop/dist/c.js": ("JavaScript", "skipped"), "d.js": ("JavaScript", "outside"), "shop/bad.js": ("JavaScript", "broken"), "shop/bad.py": ("Python", "broken")})

    def test_a_version_that_cannot_be_read(self):
        found = self.compared(**{"shop/pay.js": "export function total( {\n"})
        self.assertEqual((found["modules"]["pay.js"]["status"], found["routes"]), ("unread", []))

    def test_two_files_that_differ_only_in_their_ending(self):
        self.swapped("shop/pay.js", "RATE = 2", "RATE = 3")
        self.assertEqual((self.world["modules"]["pay.py"]["name"], self.world["modules"]["pay.js"]["name"], self.world["modules"]["till.js"].get("name")), ("pay.py", "pay.js", None))
