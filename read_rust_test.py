"""Reads tiny crates and checks who uses whom and who calls on whom. Needs the parser:

uv run --no-project --with tree-sitter --with tree-sitter-rust python -m unittest read_rust_test
"""
import contextlib
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path

import compare
import timeline
from compare_test import Shop
from extract import City

PARSER = all(importlib.util.find_spec(name) for name in ("tree_sitter", "tree_sitter_rust"))
if PARSER:
    import read_rust

CARGO = '[package]\nname = "my-app"\n[dependencies]\nquote = "1"\nserde-json = "1"\n'


@unittest.skipUnless(PARSER, "needs tree-sitter and tree-sitter-rust: see the top of read_rust_test.py")
class Reading(unittest.TestCase):
    def read(self, files: dict) -> dict:
        """Files are named from src, or from the project folder if they start with a slash."""
        with tempfile.TemporaryDirectory() as d:
            for name, text in {"/Cargo.toml": CARGO, **files}.items():
                path = Path(d, name[1:] if name.startswith("/") else f"src/{name}")
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(text)
            self.said = io.StringIO()
            with contextlib.redirect_stdout(self.said):
                self.modules = read_rust.read(Path(d), None, "")
        return self.modules

    def entry(self, key, name, owner=""):
        return next(f for f in self.modules[key]["fns"] if f["n"] == name and f.get("o", "") == owner)

    def called(self, key, name, owner=""):
        found = [(module, self.modules[module]["fns"][at]) for module, at in self.entry(key, name, owner).get("uses", [])]
        return [f"{module}::{'.'.join(filter(None, (f.get('o'), f['n'])))}" for module, f in found]


class Contents(Reading):
    def test_what_is_in_a_file(self):
        self.read({"lib.rs": '''//! # Sells things.
//!
//! More about it.

/// One order.
#[derive(Debug)]
pub struct Order { id: u32 }

impl Order {
    /// What it costs.
    pub fn total(&self, mut tax: f32) -> f32 { tax }
}

pub trait Priced { fn price(&self) -> u32 { 1 } }
enum Kind { A }
fn go() {}
'''})
        shop = self.modules["src/lib.rs"]
        self.assertEqual((shop["doc"], shop["lines"]), ("Sells things.", 16))
        self.assertEqual([(f["n"], f["k"], f.get("w", f.get("o"))) for f in shop["fns"]], [
            ("Order", "class", "struct"), ("total", "method", "Order"), ("Priced", "class", "trait"), ("price", "method", "Priced"), ("Kind", "class", "enum"), ("go", "function", "")])
        order, total = self.entry("src/lib.rs", "Order"), self.entry("src/lib.rs", "total", "Order")
        self.assertEqual((order["a"], order["b"], order["d"]), (6, 7, "One order."))
        self.assertEqual((total["p"], total["r"], total["d"]), (["tax"], "f32", "What it costs."))

    def test_a_file_that_only_declares_gets_no_building(self):
        self.read({"lib.rs": "pub mod a;\npub use a::go;\n", "a.rs": "pub fn go() {}\n"})
        self.assertEqual(list(self.modules), ["src/a.rs"])
        self.assertTrue(self.modules["src/a.rs"]["exported"])

    def test_tests_are_counted_and_not_shown(self):
        self.read({"lib.rs": "mod a;\npub fn top() {}\n", "a.rs": "pub fn go() {}\n#[cfg(test)]\nmod tests { #[test] fn works() {} }\n#[cfg(all(test, not(windows)))]\nmod more {}\n#[cfg(not(test))]\nfn real() {}\n#[cfg_attr(test, inline)]\nfn also() {}\n",
                   "/tests/all.rs": "use my_app::top;\n"})
        self.assertEqual([f["n"] for f in self.modules["src/a.rs"]["fns"]], ["go", "real", "also"])
        self.assertEqual([self.modules[k]["tests"] for k in ("src/a.rs", "src/lib.rs")], [1, 1])

    def test_which_conditions_are_only_for_tests(self):
        for condition, shown in {
            "test": False, "all(test, unix)": False, "all(test, not(windows))": False, 'any(test, feature = "x")': False, "not(not(test))": False, "all(loom, any(test, test), not(x))": False,
            "not(test)": True, "not(all(test, loom))": True, "not(all(loom, test))": True, "not(any(test, loom))": True, "all(unix, not(test))": True, "any(test, not(unix))": True, 'feature = "test"': True,
        }.items():
            for item in ("fn go() {}", "mod inner { fn go() {} }", "impl Kind { fn go() {} }"):
                with self.subTest(condition, item=item):
                    self.read({"lib.rs": f"struct Kind;\n#[cfg({condition})]\n{item}\n"})
                    self.assertEqual("go" in [f["n"] for f in self.modules["src/lib.rs"]["fns"]], shown)

    def test_test_attributes(self):
        self.read({"lib.rs": "#[test]\nfn a() {}\n#[tokio::test(flavor = \"x\")]\nasync fn b() {}\n#[inline]\nfn c() {}\n"})
        self.assertEqual([f["n"] for f in self.modules["src/lib.rs"]["fns"]], ["c"])

    def test_a_file_that_cannot_be_parsed_is_named(self):
        self.read({"lib.rs": "fn go() {}\nfn ( {\n"})
        self.assertIn("src/lib.rs: parts of this file could not be parsed", self.said.getvalue())

    def test_a_folder_without_a_crate(self):
        with tempfile.TemporaryDirectory() as d, self.assertRaises(SystemExit):
            read_rust.read(Path(d), None, "")


class Using(Reading):
    def out(self, lib: str, user: str, **more):
        self.read({"lib.rs": lib, "user.rs": user, "deep/core.rs": "pub struct Thing;\npub fn make() {}\n", **{f"{k}.rs": v for k, v in more.items()}})
        return self.modules["src/user.rs"]["out"]

    def test_the_ways_to_write_a_path(self):
        lib = "mod user;\nmod deep;\n"
        for line in ("use crate::deep::core::Thing;", "use super::deep::core::Thing;", "use crate::deep::{core::{self, Thing as T}};", "use crate::deep::core::*;",
                     "fn f() { crate::deep::core::make() }", "fn f() { vec![crate::deep::core::make()]; }"):
            with self.subTest(line):
                self.assertEqual(self.out(lib, line + "\nfn g() {}\n", **{"deep/mod": "pub mod core;\n"}), ["src/deep/core.rs"])

    def test_names_passed_on_through_several_files(self):
        for passed in ("Thing", "*"):
            with self.subTest(passed):
                found = self.out(f"mod user;\nmod deep;\npub use deep::{passed};\n", "use crate::Thing;\nfn f() {}\n", **{"deep/mod": f"mod core;\npub use self::core::{passed};\n"})
                self.assertEqual(found, ["src/deep/core.rs"])

    def test_crates_from_elsewhere(self):
        self.out("mod user;\n", "use serde_json::Value;\nuse std::fmt;\nfn f() {}\n")
        self.assertEqual(self.modules["src/user.rs"]["libs"], ["serde_json"])

    def test_another_crate_of_the_workspace(self):
        two = '[package]\nname = "two"\n[dependencies]\nmy-app = { path = ".." }\n'
        self.read({"lib.rs": "pub fn go() {}\n", "/two/Cargo.toml": two, "/two/src/lib.rs": "fn f() { my_app::go() }\n"})
        self.assertEqual(self.called("two/src/lib.rs", "f"), ["src/lib.rs::go"])


class GoingRound(Reading):
    """Paths that lead back to themselves. Each of these once ended in a RecursionError on a published crate."""

    def test_a_name_that_is_also_its_crate(self):  # syn, quote, itertools
        self.read({"lib.rs": "use quote::quote;\nfn go() { quote::quote(); quote::spanned() }\n"})
        self.assertEqual((self.modules["src/lib.rs"]["out"], self.modules["src/lib.rs"]["libs"]), ([], ["quote"]))

    def test_a_glob_from_a_module_written_in_the_same_file(self):  # regex-automata
        self.read({"lib.rs": "mod a;\npub use self::inner::*;\nmod inner { pub fn go() {} }\n", "a.rs": "fn f() { crate::inner::go(); crate::nowhere::go() }\n"})
        self.assertEqual(self.called("src/a.rs", "f"), ["src/lib.rs::go"])

    def test_files_that_pass_everything_on_to_each_other(self):
        self.read({"lib.rs": "mod a;\nmod b;\nmod c;\n", "a.rs": "pub use crate::b::*;\nfn x() {}\n", "b.rs": "pub use crate::a::*;\npub fn go() {}\n", "c.rs": "fn f() { crate::a::go(); crate::a::missing::name() }\n"})
        self.assertEqual(self.called("src/c.rs", "f"), ["src/b.rs::go"])


class Calling(Reading):
    STORE = "pub struct Store { pub shelf: Option<Shelf> }\nimpl Store {\n    pub fn new() -> Self { Self { shelf: None } }\n    pub fn save(&self) { self.log() }\n    fn log(&self) {}\n}\npub struct Shelf;\nimpl Shelf { pub fn fill(&self) {} }\n"

    def calls(self, code: str, name="go", owner=""):
        self.read({"lib.rs": "mod store;\nmod main_part;\n", "store.rs": self.STORE, "main_part.rs": "use crate::store::{Shelf, Store};\n" + code})
        return [c.removeprefix("src/") for c in self.called("src/main_part.rs", name, owner)]

    def test_functions_and_values(self):
        for code, wanted in {
            "fn go() { Store::new(); }": ["store.rs::Store.new"],
            "fn go() { let s = Store::new(); s.save(); }": ["store.rs::Store.new", "store.rs::Store.save"],
            "fn go(s: &Store) { s.save() }": ["store.rs::Store.save"],
            "fn go(s: Arc<Mutex<Store>>) { s.shelf.fill() }": ["store.rs::Shelf.fill"],
            "fn go() { Store { shelf: None }; }": ["store.rs::Store"],
            "fn go() { run(Store::new) }": ["store.rs::Store.new"],
            "enum Any { S(Store) }\nfn go(a: Any) { match a { Any::S(s) => s.save() } }": ["store.rs::Store.save"],
        }.items():
            with self.subTest(code):
                self.assertEqual(self.calls(code + "\n"), wanted)

    def test_self(self):
        self.calls("fn go() {}\n")
        self.assertEqual(self.called("src/store.rs", "save", "Store"), ["src/store.rs::Store.log"])
        self.assertEqual(self.called("src/store.rs", "new", "Store"), ["src/store.rs::Store"])

    def test_self_in_another_file_than_the_type(self):  # tokio, axum, rustls: once a KeyError
        self.assertEqual(self.calls("impl Store { fn go() -> Self { Self { shelf: None } } }\n", owner="Store"), ["store.rs::Store"])
        self.assertEqual(self.calls("impl Shelf { fn go(&self) { let s = Self(1); s.fill(); } }\n", owner="Shelf"), ["store.rs::Shelf"])

    def test_self_of_a_type_that_is_not_ours(self):
        self.assertEqual(self.calls("impl Elsewhere { fn go() -> Self { Self { a: 1 } } }\n", owner="Elsewhere"), [])

    def test_what_is_not_certain_is_left_out(self):
        self.assertEqual(self.calls("fn go(s: impl Fn(), x: Unknown) { s(); x.save() }\n"), [])


@unittest.skipUnless(PARSER, "needs tree-sitter and tree-sitter-rust: see the top of read_rust_test.py")
class Before(Shop):
    def setUp(self):
        super().setUp()
        (self.folder / "city.json").write_text(json.dumps({"title": "Shop", "repo": str(self.repo), "root": ".", "language": "rust"}))

    def test_the_timeline_starts_before_there_was_a_crate(self):
        self.commit({"Cargo.toml": "not finished ["})
        self.commit({"Cargo.toml": CARGO, "src/lib.rs": "pub fn one() -> u8 { 1 }\n"})
        self.commit({"README.md": "Moved away.\n"})
        self.commit({"Cargo.toml": CARGO, "src/lib.rs": "pub fn one() -> u8 { 1 }\n"})
        _, world = timeline.make(self.folder, 100, self.room / "data")
        self.assertEqual([s["buildings"] for s in world["timeline"]["steps"]], [0, 0, 1, 0, 1])

    def test_a_pull_request_can_bring_the_first_crate(self):
        head = self.commit({"Cargo.toml": CARGO, "src/lib.rs": "pub fn one() -> u8 { 1 }\n"})
        out = compare.build(self.folder, {"id": "x", "title": "X", "state": "open", "body": ""}, self.first, head, self.room / "data")
        self.assertEqual({m["status"] for m in json.loads((out / "world.json").read_text())["change"]["modules"].values()}, {"new"})

    def test_a_city_without_a_crate_still_says_so(self):
        with self.assertRaisesRegex(SystemExit, "no crate"):
            City(self.folder)


if __name__ == "__main__":
    unittest.main()
