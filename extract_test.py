"""python3 -m unittest extract_test: how a program that needs a parser is started again."""
import contextlib
import io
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


class Finishing(unittest.TestCase):
    """What a build does last."""

    def ran(self, *codes, lacking=(), **which):
        done = [SimpleNamespace(returncode=code) for code in codes]
        with mock.patch("extract.shutil.which", side_effect=lambda name: None if name in lacking else name), mock.patch("extract.subprocess.run", side_effect=done) as run, contextlib.redirect_stdout(io.StringIO()) as self.said:
            extract.give_words("shop", **{"lines": True, "voices": True, **which})
        return [Path(call.args[0][2 if call.args[0][0] == "uv" else 1]).name for call in run.call_args_list]

    def test_it_has_the_lines_written_and_then_recorded(self):
        self.assertEqual(self.ran(0, 0, 0), ["introduce.py", "speak.py", "elder.py"])

    def test_each_can_be_left_out(self):
        self.assertEqual((self.ran(0, 0, voices=False), self.ran(0, lines=False)), (["introduce.py", "elder.py"], ["speak.py"]))

    def test_nothing_that_goes_wrong_there_stops_a_build(self):
        self.assertEqual(self.ran(1, 1, 1), ["introduce.py", "speak.py", "elder.py"])
        self.assertIn("The city is ready", self.said.getvalue())
        self.assertEqual(self.ran(0, 0, lacking=["ffmpeg"]), ["introduce.py", "elder.py"])
        self.assertIn("ffmpeg can't be found", self.said.getvalue())


if __name__ == "__main__":
    unittest.main()
