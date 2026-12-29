import contextlib
import io
import json
import re
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import speak
from speak import PACE, VOICES, add, aloud, cut, keep, kept, mouth, only_there, packed, retimed, sift


class Aloud(unittest.TestCase):
    def test_names_are_read_as_words(self):
        self.assertEqual(aloud("`_fetch_orders` calls OrderQAService.close()."), "fetch orders calls Order QA Service dot close.")
        self.assertEqual(aloud("author_ids and doi"), "author IDs and DOI")

    def test_routes_and_commands(self):
        self.assertEqual(aloud("by @router.get('/{org_id}/trust-data') and @app.task."), "by get org ID slash trust data and app task.")
        self.assertEqual(aloud("@router.post('')"), "post at the root")
        self.assertEqual(aloud("@cli.command('link-snapshot')"), "the command link snapshot")

    def test_types(self):
        self.assertEqual(aloud("give back dict[str, Any]."), "give back dictionary of string, Any.")
        self.assertEqual(aloud("give back Option<u32>."), "give back optional u32.")

    def test_signs(self):
        self.assertEqual(aloud("record_python.py makes 3-5 files → JSON"), "record python dot pie makes 3 to 5 files to jason")
        self.assertEqual(aloud("Pass --buffer-size to nginx."), "Pass dash dash buffer-size to engine X.")
        self.assertEqual(aloud("See https://example.org/a?b=1."), "See a page on example dot org.")

    def test_a_city_can_say_its_own_names_its_own_way(self):
        self.assertEqual(aloud("Ask ACME.", {"ACME": "ack me"}), "Ask ack me.")


class Mouth(unittest.TestCase):
    def test_one_shape_for_each_moment(self):
        track = mouth("mˈɑː p", [2, 3, 1, 4, 2, 1, 2, 1])
        self.assertEqual(track, "--mmmaaaaaaa-mm-")
        self.assertEqual(packed(track), "-2m3a7-m2-")


class Cut(unittest.TestCase):
    def test_a_part_ends_just_after_its_last_sound(self):
        frames = [3, 2, 2, 4, 5, 9]  # a pause, m, a, a full stop, the closing sign and the closing silence
        self.assertEqual(cut("mɑ.", frames, True), ("---mmaa-", 0))
        self.assertEqual(cut("mɑ.", frames, False), ("mmaa-", 3))

    def test_the_mouth_keeps_up_with_a_voice_made_higher_or_lower(self):
        self.assertEqual(retimed("mmaa", 1), "mmaa")
        self.assertEqual(retimed("m" * 50 + "a" * 50, 1.25), "m" * 40 + "a" * 40)
        self.assertEqual(len(retimed("a" * 95, 0.95)), 100)

    def test_everyone_in_the_city_has_a_voice(self):
        looks = (Path(__file__).parent / "looks.js").read_text()
        self.assertEqual(set(re.findall(r"'([ab][fm]_\w+)'", looks)), set(VOICES))
        self.assertLessEqual({pitch for _, pitch in VOICES.values()}, set(PACE))


class Run(unittest.TestCase):
    def run_with(self, trouble):
        """A run over 30 lines of which the seventh goes wrong. Gives what stopped it and the keys on the list."""
        lines = [{"key": f"k{n}", "voice": "bf_emma", "text": f"line {n}"} for n in range(30)]

        class Reader:
            def read(self, text, voice):
                if text == "line 7":
                    raise trouble
                return "sound", "--mmaa-"

        with tempfile.TemporaryDirectory() as home:
            city = Path(home) / "data" / "town"
            city.mkdir(parents=True)
            (city / "world.json").write_text("{}")
            with mock.patch.multiple(speak, HERE=Path(home), Reader=Reader, spoken_in=lambda *_: lines, write=lambda sound, pitch, file: file.write_text(sound)), mock.patch("sys.argv", ["speak.py", "town"]), \
                    contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()), self.assertRaises(BaseException) as stopped:
                speak.main()
            return stopped.exception, set(kept(city / "voices")[0])

    def test_one_line_that_fails_does_not_cost_the_others_their_voices(self):
        stopped, listed = self.run_with(AssertionError())
        self.assertIsInstance(stopped, SystemExit)
        self.assertIn("1 of 30", str(stopped.code))
        self.assertEqual(listed, {f"k{n}" for n in range(30)} - {"k7"})

    def test_a_full_disk_stops_the_run_but_what_is_ready_is_listed(self):
        stopped, listed = self.run_with(OSError("no room"))
        self.assertIsInstance(stopped, OSError)
        self.assertEqual(listed, {f"k{n}" for n in range(7)})


class Kept(unittest.TestCase):
    def test_two_runs_do_not_lose_each_others_recordings(self):
        with tempfile.TemporaryDirectory() as room:
            out = Path(room)
            add(out, {"a": "-2"}, {"a": "One.", "z": "Not yet."})
            self.assertEqual(add(out, {"b": "m3"}, {"b": "Two."}), {"a": "One.", "b": "Two."})
            self.assertEqual(kept(out), ({"a": "-2", "b": "m3"}, {"a": "One.", "b": "Two."}))
            self.assertEqual(json.loads((out / "index.json").read_text()), {"a": "-2", "b": "m3"})

    def test_a_line_that_never_reached_the_list_is_recorded_again(self):
        with tempfile.TemporaryDirectory() as room:
            keep(Path(room), {"a": "-2"}, {"a": "One.", "lost": "Stopped before it was listed."})
            self.assertEqual(add(Path(room), {}, {}), {"a": "One."})

    def test_a_recording_made_an_older_way_is_made_again_and_used_until_then(self):
        index, said = {"old": "a", "older": "a", "new": "a", "gone": "a"}, {"old": ["One.", 2], "older": ["Two.", 2], "new": ["Three.", 2], "never": ["Four.", 2]}
        before = {"old": ["One.", 1], "older": "Two.", "new": ["Three.", 2], "gone": ["Five.", 2]}
        kept_on, good = sift(index, before, said, False)
        self.assertEqual((set(kept_on), good), ({"old", "older", "new"}, {"new"}))
        self.assertEqual(set(sift(index, before, said, True)[0]), set(index))

    def test_another_run_has_not_done_a_line_that_is_only_there_the_old_way(self):
        with tempfile.TemporaryDirectory() as room:
            keep(Path(room), {"a": "-2", "b": "-2"}, {"a": "One.", "b": ["Two.", 2]})
            done = add(Path(room), {}, {})
            self.assertNotEqual(done["a"], ["One.", 2])
            self.assertEqual(done["b"], ["Two.", 2])

    def test_a_pull_request_has_all_its_own_lines_recorded_and_none_of_the_citys(self):
        there = [{"key": "change", "turn": 0}, {"key": "longer now", "turn": 3}, {"key": "same", "turn": 3}]
        self.assertEqual([line["key"] for line in only_there(there, [{"key": "same", "turn": 2}])], ["change", "longer now"])


if __name__ == "__main__":
    unittest.main()
