"""python3 -m unittest read_python_test: reads tiny packages and checks who imports whom and who calls on whom."""
import contextlib
import io
import tempfile
import unittest
from pathlib import Path

import read_python


class Reading(unittest.TestCase):
    def read(self, files: dict, package="app", tests=None) -> dict:
        with tempfile.TemporaryDirectory() as d:
            for name, text in [*files.items(), *((f"tests/{n}", t) for n, t in (tests or {}).items())]:
                path = Path(d, package or "app", name) if name in files else Path(d, name)
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(text)
            self.said = io.StringIO()
            with contextlib.redirect_stdout(self.said):
                self.modules = read_python.read(Path(d, package or "app"), Path(d, "tests") if tests else None, package)
        return self.modules

    def entry(self, key, name, owner=""):
        return next(f for f in self.modules[key]["fns"] if f["n"] == name and f.get("o", "") == owner)

    def called(self, key, name, owner=""):
        found = [(module, self.modules[module]["fns"][at]) for module, at in self.entry(key, name, owner).get("uses", [])]
        return [f"{module}::{'.'.join(filter(None, (f.get('o'), f['n'])))}" for module, f in found]


class Contents(Reading):
    def test_what_is_in_a_module(self):
        self.read({"shop.py": '''"""Sells things.

More about it."""
from dataclasses import dataclass

@dataclass
class Order:
    """One order."""
    def total(self, tax: float, *, rounded=False) -> float:
        return 1.0

@router.post("/orders")
async def create(order) -> None:
    """Take an order."""
'''})
        shop = self.modules["shop.py"]
        self.assertEqual((shop["doc"], shop["lines"]), ("Sells things.", 14))
        self.assertEqual([(f["n"], f["k"]) for f in shop["fns"]], [("Order", "class"), ("total", "method"), ("create", "function")])
        total, create = self.entry("shop.py", "total", "Order"), self.entry("shop.py", "create")
        self.assertEqual((total["p"], total["r"]), (["tax", "rounded"], "float"))
        self.assertEqual((create["via"], create["a"], create["b"], create["d"]), ("@router.post('/orders')", 12, 14, "Take an order."))
        self.assertNotIn("r", create)

    def test_tests_and_environments_are_left_out(self):
        self.assertEqual(list(self.read({"a.py": "", "tests/b.py": "", ".venv/c.py": "", "__init__.py": ""})), ["a.py"])

    def test_a_file_that_cannot_be_parsed_is_named_and_left_out(self):
        self.read({"good.py": "from app.old import x\n", "bad.py": "print 'x'\n", "old/__init__.py": "print 'x'\n"})
        self.assertEqual(list(self.modules), ["good.py"])
        self.assertIn("left out bad.py", self.said.getvalue())
        self.assertIn("left out old/__init__.py", self.said.getvalue())


class Importing(Reading):
    THING = "class Thing:\n    pass\n"
    USER = "from {} import Thing\ndef go():\n    return Thing()\n"

    def test_the_ways_to_write_an_import(self):
        for line in ("from app.sub.core import Thing", "from .sub.core import Thing", "from .sub import core", "import app.sub.core", "from src.app.sub.core import Thing",
                     "def late():\n    from app.sub.core import Thing"):
            with self.subTest(line):
                self.read({"sub/core.py": self.THING, "main.py": line + "\n"})
                self.assertEqual(self.modules["main.py"]["out"], ["sub/core.py"])
                self.assertEqual(self.modules["sub/core.py"]["in"], ["main.py"])

    def test_a_parent_folder(self):
        self.read({"core.py": self.THING, "sub/main.py": "from ..core import Thing\n"})
        self.assertEqual(self.modules["sub/main.py"]["out"], ["core.py"])

    def test_a_root_that_is_imported_from_directly(self):
        self.read({"core.py": self.THING, "main.py": "import core, yaml\n"}, package="")
        self.assertEqual((self.modules["main.py"]["out"], self.modules["main.py"]["libs"]), (["core.py"], ["yaml"]))

    def test_libraries_are_neither_ours_nor_pythons_own(self):
        self.read({"core.py": "", "main.py": "import os, numpy.linalg\nfrom httpx import get\nfrom app import core\nfrom . import core\n"})
        self.assertEqual(self.modules["main.py"]["libs"], ["httpx", "numpy"])

    def passed(self, fronts: dict, start: str):
        """Whoever imports Thing from ``start`` is led to the module that defines it."""
        self.read({"deep/er/core.py": self.THING, "main.py": self.USER.format(start), **fronts}, tests={"test_it.py": self.USER.format(start)})
        core = self.modules["deep/er/core.py"]
        self.assertEqual(self.modules["main.py"]["out"], ["deep/er/core.py"])
        self.assertEqual(self.called("main.py", "go"), ["deep/er/core.py::Thing"])
        self.assertEqual((core["in"], core["tests"], core["exported"]), (["main.py"], 1, True))

    def test_a_name_passed_on_by_nested_packages(self):
        self.passed({"deep/er/__init__.py": "from .core import Thing\n", "deep/__init__.py": "from .er import Thing\n", "__init__.py": "from .deep import Thing\n"}, "app")

    def test_a_name_passed_on_between_packages_side_by_side(self):
        self.passed({"deep/er/__init__.py": "from .core import Thing\n", "a/__init__.py": "from app.b import Thing\n", "b/__init__.py": "from app.deep.er import Thing\n"}, "app.a")

    def test_a_name_passed_on_from_above(self):
        self.passed({"__init__.py": "from .deep.er.core import Thing\n", "deep/a/__init__.py": "from app import Thing\n"}, "app.deep.a")

    def test_a_name_passed_on_under_another_name(self):
        self.read({"core.py": self.THING, "__init__.py": "from .core import Thing as Public\n", "main.py": "from app import Public as P\ndef go():\n    P()\n"})
        self.assertEqual(self.called("main.py", "go"), ["core.py::Thing"])

    def test_packages_that_pass_a_name_round_in_a_circle(self):
        self.read({"a/__init__.py": "from app.b import Thing\n", "b/__init__.py": "from app.a import Thing\n", "main.py": self.USER.format("app.a")})
        self.assertEqual(self.modules["main.py"]["out"], [])


class Calling(Reading):
    STORE = "class Base:\n    def close(self): ...\nclass Store(Base):\n    def save(self): ...\ndef open_store() -> Store: ...\n"

    def calls(self, code: str, name="go", owner=""):
        self.read({"store.py": self.STORE, "main.py": "from app.store import Store, open_store\nfrom app import store\n" + code})
        return self.called("main.py", name, owner)

    def test_functions_and_objects(self):
        for body, wanted in {
            "open_store()": ["store.py::open_store"],
            "store.open_store()": ["store.py::open_store"],
            "Store().save()": ["store.py::Store", "store.py::Store.save"],
            "s = open_store(); s.save()": ["store.py::open_store", "store.py::Store.save"],
            "Store().close()": ["store.py::Store", "store.py::Base.close"],
        }.items():
            with self.subTest(body):
                self.assertEqual(self.calls(f"def go():\n    {body}\n"), wanted)

    def test_annotated_arguments(self):
        for note in ("Store", "'Store'", "Store | None", "Optional[Store]"):
            with self.subTest(note):
                self.assertEqual(self.calls(f"def go(s: {note}):\n    s.save()\n"), ["store.py::Store.save"])

    def test_an_object_kept_on_self(self):
        self.assertEqual(self.calls("class Desk:\n    def __init__(self, s: Store):\n        self.s = s\n    def go(self):\n        self.s.save()\n", owner="Desk"), ["store.py::Store.save"])

    def test_super(self):
        self.assertEqual(self.calls("class Mine(Store):\n    def close(self):\n        super().close()\n", "close", "Mine"), ["store.py::Base.close"])

    def test_what_is_not_certain_is_left_out(self):
        self.assertEqual(self.calls("def go(s, open_store):\n    s.save()\n    open_store()\n"), [])


if __name__ == "__main__":
    unittest.main()
