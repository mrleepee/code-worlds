"""python3 -m unittest replay_test: a tiny recording, and the claims it should and should not allow."""
import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

import replay

CONF = {"destinations": {"api.example.org": {"name": "Example", "ship": "Example"}, "database": {"name": "Store", "at": "@archive"}},
        "progress": {"stage": "stage", "progress": "percent"}, "lanes": {"a.py::look": "Item"}, "parcel": [{"title": "Item", "facts": [["Name", "name"]]}]}


def span(id, module, name, start, end, parent=None):
    return {"pid": 1, "kind": "span", "id": id, "parent": parent, "module": module, "name": name, "line": 1, "start": start, "end": end}


def run(changes=None, extra=()):
    story = {"id": "s", "stops": [{"title": "First", "stage": "one", "progress": 10, "seen": ["a.py::first"]},
                                  {"title": "Second", "stage": "two", "progress": 20, "seen": ["a.py::second"], "out": ["Example"]}]}
    for at, change in (changes or {}).items():
        story["stops"][at].update(change)
    lines = [span(1, "a.py", "first", 100, 101), span(2, "a.py", "second", 101, 103), span(3, "a.py", "look", 101.2, 102, 2),
             {"pid": 1, "kind": "edge", "parent": 1, "to": "database", "what": "MERGE (n)", "start": 100.1, "end": 100.2},
             {"pid": 1, "kind": "edge", "parent": 3, "to": "api.example.org", "what": "GET /x?secret=1", "start": 101.3, "end": 101.9, "status": 503}, *extra]
    looks = [{"at": 100.25, "kind": "records", "main": {"stage": "one", "percent": 10, "name": "x"}, "around": []},
             {"at": 101.05, "kind": "records", "main": {"stage": "two", "percent": 20, "name": "y"}, "around": []}]
    with tempfile.TemporaryDirectory() as d, contextlib.redirect_stdout(io.StringIO()):
        folder = Path(d)
        (folder / "about.json").write_text(json.dumps({"began": 100, "commit": "HEAD", "on": "2026-01-01"}))
        (folder / "run-1.jsonl").write_text("\n".join(map(json.dumps, lines)))
        (folder / "records.jsonl").write_text("\n".join(map(json.dumps, looks)))
        return replay.build(folder, CONF, story, {"Example", "Other"}, Path(__file__).parent, ".")


class Claims(unittest.TestCase):
    def test_a_story_that_matches(self):
        found, problems = run()
        self.assertEqual(problems, [])
        self.assertEqual([(s["start"], s["end"]) for s in found["stops"]], [(0, 1), (1, 3)])
        call = found["calls"][1]
        self.assertEqual((call["to"], call["what"], call["lane"], call["failed"]), ("Example", "GET /x", 0, 503))
        self.assertEqual(found["states"][0]["at"], 0.2)    # when it was written, not when it was looked at

    def says(self, words, **kw):
        problems = run(**kw)[1]
        self.assertTrue(any(words in p for p in problems), problems)

    def test_a_call_that_never_happened(self):
        self.says("says it calls Other", changes={0: {"out": ["Other"]}})

    def test_a_call_left_out(self):
        self.says("the story does not say so", changes={1: {"out": []}})

    def test_the_wrong_progress(self):
        self.says("never shows two, 25%", changes={1: {"progress": 25}})

    def test_code_that_did_not_run(self):
        self.says("a.py::missing is not in the recording", changes={0: {"seen": ["a.py::missing"]}})

    def test_a_service_nobody_described(self):
        self.says("which recording.json does not describe", extra=[{"pid": 1, "kind": "edge", "parent": 1, "to": "new.example.org", "what": "GET /", "start": 100.3, "end": 100.4}])


if __name__ == "__main__":
    unittest.main()
