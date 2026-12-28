"""python3 -m unittest extract_test: how a program that needs a parser is started again."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import extract


class Fetching(unittest.TestCase):
    def started(self, python_works: bool) -> list:
        with tempfile.TemporaryDirectory() as d:
            Path(d, "city.json").write_text(json.dumps({"language": ["python", "javascript"]}))
            runs = [SimpleNamespace(returncode=0 if python_works else 2), SimpleNamespace(returncode=0)]
            with mock.patch("extract.importlib.util.find_spec", return_value=None), mock.patch("extract.shutil.which", return_value="uv"), mock.patch.dict("os.environ"), mock.patch("extract.subprocess.run", side_effect=runs) as run:
                extract.os.environ.pop("CODE_WORLDS_FETCHED", None)
                with self.assertRaises(SystemExit) as stopped:
                    extract.fetch_parsers(Path(d))
            self.assertEqual(stopped.exception.code, 0)
            return run.call_args_list[1].args[0]

    def test_with_this_python(self):
        command = self.started(True)
        self.assertEqual(command[command.index("--python") + 1], sys.executable)
        self.assertIn("tree-sitter-javascript", command)

    def test_with_one_of_its_own_when_this_one_is_broken(self):
        command = self.started(False)
        self.assertEqual((command[command.index("--python") + 1], "--managed-python" in command), ("3.13", True))


if __name__ == "__main__":
    unittest.main()
