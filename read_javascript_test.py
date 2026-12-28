"""python -m unittest read_javascript_test (README.md says how to start it with the parser): reads tiny programs and checks who imports whom and who calls on whom."""
import contextlib
import io
import subprocess
import tempfile
import unittest
from pathlib import Path

import read_javascript
from read_javascript import meaning, values


class Reading(unittest.TestCase):
    def read(self, files: dict, tests=False) -> dict:
        with tempfile.TemporaryDirectory() as d:
            for name, text in files.items():
                path = Path(d, name)
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(text, encoding="utf-8")
            self.said = io.StringIO()
            with contextlib.redirect_stdout(self.said):
                self.modules = read_javascript.read(Path(d, "src"), Path(d, "tests") if tests else None, "")
        return self.modules

    def entry(self, key, name, owner=""):
        return next(f for f in self.modules[key]["fns"] if f["n"] == name and f.get("o", "") == owner)

    def told(self, uses):
        found = [(module, self.modules[module]["fns"][at]) for module, at in uses]
        return [f"{module}::{'.'.join(filter(None, (f.get('o'), f['n'])))}" for module, f in found]

    def called(self, key, name, owner=""):
        return self.told(self.entry(key, name, owner).get("uses", []))


class Contents(Reading):
    def test_what_is_in_a_module(self):
        source = """// Sells things.
//
// More about it.
import { tax } from './tax.js';

/**
 * One order.
 * @param {number} id
 */
export class Order extends Base {
  /** Add up. */
  total(prices, { rounded = false, ...rest } = {}) { return 1; }
  static of(...all) {}
  #hidden = (a) => a;
  size = 3;
}
const small = (x) => x, big = async function (y) { return y; };
export default function (z) {}
export const Card = memo(({ title }) => <div>{title}</div>);
const list = [1].map((n) => n);
"""
        shop = self.read({"src/shop.js": source})["shop.js"]
        self.assertEqual((shop["doc"], shop["lines"]), ("Sells things.", 20))
        self.assertEqual([(f["n"], f["k"], f.get("p", [])) for f in shop["fns"]],
                         [("Order", "class", []), ("total", "method", ["prices", "rounded", "rest"]), ("of", "method", ["all"]), ("#hidden", "method", ["a"]),
                          ("small", "function", ["x"]), ("big", "function", ["y"]), ("default", "function", ["z"]), ("Card", "function", ["title"])])
        order = self.entry("shop.js", "Order")
        self.assertEqual((order["d"], order["a"], order["b"], self.entry("shop.js", "total", "Order")["d"]), ("One order.", 10, 16, "Add up."))
        begin, end = self.entry("shop.js", "small")["at"]
        self.assertEqual(source[begin:end], "small = (x) => x")

    def test_places_are_counted_in_characters(self):
        source = "const a = 'é — 🙂';\nexport function b() {}\n"
        self.read({"src/a.js": source})
        begin, end = self.entry("a.js", "b")["at"]
        self.assertEqual(source[begin:end], "export function b() {}")

    def test_a_comment_belongs_to_what_it_stands_above(self):
        self.read({"src/a.js": "/** Do it. */\nexport function a() {}\nconst x = 1; // not about b\nfunction b() {}\n// ---- parts ----\nfunction c() {}\n// eslint-disable-next-line\nfunction d() {}\n"})
        self.assertEqual((self.modules["a.js"]["doc"], [f["d"] for f in self.modules["a.js"]["fns"]]), ("", ["Do it.", "", "", ""]))

    def test_what_is_left_out(self):
        self.read({"src/a.js": "", "src/node_modules/x/b.js": "", "src/.next/c.js": "", "src/tests/d.js": "", "src/dist/e.js": "", "src/f.min.js": "", "src/g.ts": "", "src/bad.js": "ok();\nfunction (\n"})
        self.assertEqual(list(self.modules), ["a.js"])
        self.assertIn("left out bad.js: it can't be parsed as JavaScript (near line 2)", self.said.getvalue())

    def test_what_git_ignores_is_left_out(self):
        with tempfile.TemporaryDirectory() as d:
            for name in ("a.js", "mine/b.js", "part/c.js", "part/d.js"):
                Path(d, name).parent.mkdir(exist_ok=True)
                Path(d, name).write_text("")
            Path(d, ".gitignore").write_text("mine/\nd.js\n")
            everything = ["a.js", "mine/b.js", "part/c.js", "part/d.js"]
            self.assertEqual(list(read_javascript.read(Path(d), None, "")), everything)  # not a repository
            subprocess.run(["git", "init", "-q", d], check=True)
            self.assertEqual(list(read_javascript.read(Path(d), None, "")), ["a.js", "part/c.js"])
            self.assertEqual(list(read_javascript.read(Path(d, "mine"), None, "")), ["b.js"])  # a city of an ignored folder, such as a copy

    def test_deep_code_can_be_read(self):
        self.read({"src/a.js": f"export function a() {{ return {' + '.join(['x'] * 5000)}; }}\nconst b = q{'.then(a)' * 3000};\n"})
        self.assertEqual(len(self.modules["a.js"]["fns"]), 1)


class Importing(Reading):
    THING = "export function thing() {}\n"

    def test_the_ways_to_write_an_import(self):
        for line, call in {"import { thing } from './b.js';": "thing()", "import { thing as t } from './b';": "t()", "import * as b from './b.js';": "b.thing()", "const { thing } = require('./b');": "thing()",
                           "const { thing: t } = require('./b');": "t()", "const b = require('./b');": "b.thing()", "const b = await import('./b.js');": "b.thing()"}.items():
            self.read({"src/a.js": f"{line}\nfunction go() {{ return {call}; }}\n", "src/b.js": self.THING})
            self.assertEqual((self.modules["a.js"]["out"], self.modules["b.js"]["in"], self.called("a.js", "go")), (["b.js"], ["a.js"], ["b.js::thing"]), line)

    def test_what_a_file_gives_by_default(self):
        for text, name in {"export default function make() {}": "make", "export default () => 1;": "default", "function make() {}\nexport default make;": "make", "function make() {}\nexport { make as default };": "make",
                           "module.exports = function make() {};": "make", "function make() {}\nmodule.exports = make;": "make"}.items():
            first = "const f = require('./b');" if "module" in text else "import f from './b.js';"
            self.read({"src/a.js": f"{first}\nfunction go() {{ f(); }}\n", "src/b.js": text + "\n"})
            self.assertEqual(self.called("a.js", "go"), [f"b.js::{name}"], text)

    def test_the_older_way_to_pass_things_on(self):
        self.read({"src/a.js": "const b = require('./b');\nfunction go() { b.one(); b.two(); }\n", "src/b.js": "exports.one = function () {};\nconst two = () => 1;\nexports.two = two;\n",
                   "src/c.js": "const { one } = require('./d');\nfunction go() { one(); }\n", "src/d.js": "function one() {}\nmodule.exports = { one };\n"})
        self.assertEqual((self.called("a.js", "go"), self.called("c.js", "go")), (["b.js::one", "b.js::two"], ["d.js::one"]))

    def test_names_that_are_passed_on(self):
        self.read({"src/a.js": "import { thing, other } from './shop';\nfunction go() { thing(); other(); }\n", "src/shop/index.js": "export * from './b.js';\nexport { thing as other } from './c.js';\n", "src/shop/b.js": self.THING, "src/shop/c.js": self.THING})
        self.assertEqual(list(self.modules), ["a.js", "shop/b.js", "shop/c.js"])
        self.assertEqual((self.modules["a.js"]["out"], self.called("a.js", "go")), (["shop/b.js", "shop/c.js"], ["shop/b.js::thing", "shop/c.js::thing"]))
        self.assertTrue(self.modules["shop/b.js"]["exported"])

    def test_going_round_in_a_circle(self):
        self.read({"src/a.js": "export * from './b.js';\nexport function a() { lost(); }\nimport { lost } from './b.js';\n", "src/b.js": "export * from './a.js';\n", "src/c.js": "const x = y, y = x;\nfunction go() { x(); }\nclass A extends A {}\nfunction h() { new A().no(); }\n"})
        self.assertEqual((self.called("a.js", "a"), self.called("c.js", "go")), ([], []))

    def test_packages_from_outside(self):
        self.read({"src/a.js": "import * as T from 'three/addons/x.js';\nimport { a } from '@me/kit/b';\nimport fs from 'node:fs';\nconst p = require('path');\nimport q from '@/shop';\nimport './look.css';\n"})
        self.assertEqual((self.modules["a.js"]["libs"], self.modules["a.js"]["out"]), (["@me/kit", "three"], []))

    def test_tests_are_counted(self):
        self.read({"src/b.js": self.THING, "src/b.test.js": "import { thing } from './b.js';\n", "src/__tests__/c.js": "import { thing } from '../b.js';\n", "tests/d.mjs": "import { thing } from '../src/b.js';\n"}, tests=True)
        self.assertEqual((list(self.modules), self.modules["b.js"]["tests"]), (["b.js", "b.test.js"], 3))


class Calling(Reading):
    DESK = "export class Base { greet() {} }\nexport class Desk extends Base {\n  constructor(name) { super(); this.pen = new Pen(); this.name = name; }\n  serve() { this.greet(); this.pen.write(); this.name.write(); }\n  static open() { return this.shut(); }\n  static shut() {}\n  later() { setTimeout(() => this.serve()); [1].map(function () { this.serve(); }); }\n}\nclass Pen { write() {} }\n"

    def test_objects_and_classes(self):
        self.read({"src/desk.js": self.DESK, "src/a.js": "import { Desk } from './desk.js';\nconst desk = new Desk('x');\nlet late = null;\nlate = new Desk();\nlet either = new Desk();\neither = other();\nfunction go() { desk.serve(); late.greet(); either.serve(); }\n"})
        self.assertEqual(self.called("desk.js", "serve", "Desk"), ["desk.js::Base.greet", "desk.js::Pen.write"])
        self.assertEqual((self.called("desk.js", "open", "Desk"), self.called("desk.js", "later", "Desk")), (["desk.js::Desk.shut"], ["desk.js::Desk.serve"]))
        self.assertEqual(self.called("a.js", "go"), ["desk.js::Desk.serve", "desk.js::Base.greet"])
        self.assertEqual(self.told(self.modules["a.js"]["uses"]), ["desk.js::Desk"])

    def test_a_name_that_hides_another(self):
        self.read({"src/a.js": "function f() {}\nfunction one(f) { f(); }\nfunction two() { const f = 1; f(); }\nfunction three() { { const f = 1; } f(); }\nfunction four() { [1].map((f) => f()); f(); }\nfunction five() { try {} catch (f) { f(); } }\nfunction six() { if (1) { var f = 2; } f(); }\nfunction seven() { for (const f of []) f(); }\n"})
        self.assertEqual({n: self.called("a.js", n) for n in ("one", "two", "three", "four", "five", "six", "seven")}, {"one": [], "two": [], "three": ["a.js::f"], "four": ["a.js::f"], "five": [], "six": [], "seven": []})

    def test_a_name_that_is_set_again(self):
        self.read({"src/a.js": "function f() {}\nf = other;\nfunction go() { f(); }\nfunction g() {}\nfunction own() { let g; g = 1; }\nfunction on() { g(); }\nvar h = () => 1;\nvar h = other;\nfunction twice() { h(); }\nexport function k() {}\nk = other;\n",
                   "src/b.js": "import { k } from './a.js';\nfunction go() { k(); }\n"})
        self.assertEqual([self.called("a.js", n) for n in ("go", "on", "twice")] + [self.called("b.js", "go")], [[], ["a.js::g"], [], []])

    def test_a_name_that_a_loop_sets(self):
        self.read({"src/a.js": "class Desk { serve() {} }\nfunction f() {}\nfunction one(others) { let d = new Desk(); for (d of others) d.serve(); }\nfunction two(xs) { for (var f of xs) {} f(); }\nfunction three(xs) { for (const f of xs) {} f(); }\n"})
        self.assertEqual((self.called("a.js", "one"), self.called("a.js", "two"), self.called("a.js", "three")), (["a.js::Desk"], [], ["a.js::f"]))

    def test_a_method_of_the_class_and_one_of_its_objects(self):
        for body in ("static make() {} make() {}", "make() {} static make() {}"):
            self.read({"src/a.js": f"class A {{ {body}\n  one() {{ this.make(); }}\n  static two() {{ this.make(); }}\n}}\nfunction three() {{ new A().make(); }}\nfunction four() {{ A.make(); }}\nclass B {{ static only() {{}} go() {{ this.only(); }} }}\n"})
            fns = self.modules["a.js"]["fns"]
            static, plain = sorted((i for i, f in enumerate(fns) if f["n"] == "make"), reverse=not body.startswith("static"))
            uses = lambda n, o="": [at for _, at in self.entry("a.js", n, o).get("uses", []) if fns[at]["k"] != "class"]  # noqa: E731
            self.assertEqual((uses("one", "A"), uses("two", "A"), uses("three"), uses("four"), uses("go", "B")), ([plain], [static], [plain], [static], []))

    def test_a_field_comes_before_a_method(self):
        self.read({"src/a.js": "class A {\n  constructor() { this.m = other(); this.n = this.n.bind(this); this.o = f; }\n  m() {}\n  n() {}\n  p = () => 1;\n  go() { this.m(); this.n(); this.o(); this.p(); }\n}\nclass B extends A { m() {} go() { this.m(); super.m(); } }\nfunction f() {}\n"})
        self.assertEqual((self.called("a.js", "go", "A"), self.called("a.js", "go", "B")), (["a.js::A.n", "a.js::f", "a.js::A.p"], ["a.js::A.m"]))

    def test_an_export_that_is_set_again(self):
        self.read({"src/a.js": "exports.one = function () {};\nexports.one = other;\nexports.two = void 0;\nexports.two = function () {};\nexports.three = () => 1;\nif (x) exports.three = other;\nfunction own() { two(); }\n",
                   "src/b.js": "const a = require('./a');\nfunction go() { a.one(); a.two(); a.three(); }\n"})
        self.assertEqual((self.called("b.js", "go"), self.called("a.js", "own")), (["a.js::two"], []))

    def test_what_the_file_does_as_it_is_loaded(self):
        self.read({"src/a.js": "function f() { g(); }\nconst g = () => 1;\nconst x = f();\nexport { g };\n"})
        self.assertEqual(self.told(self.modules["a.js"]["uses"]), ["a.js::f"])

    def test_parts_of_a_page(self):
        self.read({"src/a.jsx": "import Card from './card.jsx';\nfunction div() {}\nexport const Page = () => <div><Card title={name()} /></div>;\nfunction name() {}\n", "src/card.jsx": "export default function Card() {}\n"})
        self.assertEqual(self.called("a.jsx", "Page"), ["card.jsx::Card", "a.jsx::name"])


class Meaning(unittest.TestCase):
    def test_words_and_layout(self):
        self.assertEqual(meaning("function a(x) { return x + 1; } // one"), meaning("/* two */ function a(x) {\n  return x + 1\n}"))
        self.assertEqual(meaning("go(a) { return 'b'; }"), meaning('go(a) {\n  // why\n  return "b";\n}'))
        for one, other in (("a = `x  y`", "a = `x y`"), ("a = 'x  y'", "a = 'x y'"), ("function a() { return x }", "function a() { return\nx }"), ("a = /x y/", "a = /x  y/"), ("a = <b>x</b>", "a = <b>y</b>"), ("a + b", "a - b")):
            self.assertNotEqual(meaning(one), meaning(other), one)

    def test_names_that_are_set(self):
        self.assertEqual(set(values("const A = 1, f = () => 1;\nexport let { b, c: d } = x;\nclass E {}\n")), {"A", "b", "d"})
        self.assertEqual(values("const A = 1; // x"), values("const  A = 1"))


if __name__ == "__main__":
    unittest.main()
