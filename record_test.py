"""python3 -m unittest record_test: records a tiny program, started from inside the package and from outside it."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

RECORDER = Path(__file__).parent / "record_python.py"
WORK = "import time\ndef work():\n    time.sleep(0.003)\n"
START = "from app.work import work\ndef main():\n    work()\nif __name__ == '__main__':\n    main()\n"


class Starting(unittest.TestCase):
    def names(self, module):
        with tempfile.TemporaryDirectory() as d:
            here = Path(d)
            (here / "app").mkdir()
            for name, text in {"app/__init__.py": "", "app/work.py": WORK, "app/__main__.py": START, "app/cli.py": START, "outside.py": START}.items():
                (here / name).write_text(text)
            done = subprocess.run([sys.executable, RECORDER, "--package", "app", "--out", "out", "--", module], cwd=here, capture_output=True, text=True)
            self.assertEqual(done.returncode, 0, done.stderr)
            lines = [json.loads(line) for path in (here / "out").glob("run-*.jsonl") for line in path.read_text().splitlines()]
            return {f"{r['module']}::{r['name']}" for r in lines if r["kind"] == "span"}

    def test_a_module_of_the_package(self):
        self.assertEqual(self.names("app.cli"), {"cli.py::main", "work.py::work"})

    def test_the_package_itself(self):
        self.assertEqual(self.names("app"), {"__main__.py::main", "work.py::work"})

    def test_a_module_outside_it(self):
        self.assertEqual(self.names("outside"), {"work.py::work"})


if __name__ == "__main__":
    unittest.main()
