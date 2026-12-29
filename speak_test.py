import contextlib
import io
import json
import os
import re
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest import mock

import speak
from speak import PACE, VOICES, add, aloud, at_once, cut, keep, kept, mouth, only_there, packed, retimed, sift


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
    def run_with(self, trouble, lines=60, bad=("line 7",)):
        """A run in which some lines go wrong, with threads for processes. Gives what stopped it and the keys on the list."""
        lines = [{"key": f"k{n}", "voice": "bf_emma", "text": f"line {n}"} for n in range(lines)]

        class Reader:
            def read(self, text, voice):
                if text in bad:
                    raise trouble
                return "sound", "--mmaa-"

        def threads(count, mp_context, initializer):
            return ThreadPoolExecutor(count, initializer=initializer)

        with tempfile.TemporaryDirectory() as home:
            city = Path(home) / "data" / "town"
            city.mkdir(parents=True)
            (city / "world.json").write_text("{}")
            with mock.patch.multiple(speak, HERE=Path(home), Reader=Reader, ProcessPoolExecutor=threads, leave_too=lambda: None, spoken_in=lambda *_: lines, write=lambda sound, pitch, file: file.write_text(sound)), \
                    mock.patch("sys.argv", ["speak.py", "town"]), mock.patch("os.nice"), contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                try:
                    stopped = speak.main()
                except (Exception, SystemExit) as error:  # noqa: BLE001
                    stopped = error
            return stopped, set(kept(city / "voices")[0]), {file.stem for file in (city / "voices").glob("*.m4a")}

    def test_every_line_is_recorded(self):
        stopped, listed, files = self.run_with(None, bad=())
        self.assertIsNone(stopped)
        self.assertEqual(listed, {f"k{n}" for n in range(60)})
        self.assertEqual(files, listed)

    def test_half_written_files_are_removed_once_they_are_old(self):
        with tempfile.TemporaryDirectory() as home:
            out = Path(home) / "data" / "town" / "voices"
            out.mkdir(parents=True)
            (out.parent / "world.json").write_text("{}")
            for name, age in (("a.m4a.12", 90), ("b.m4a.13", 5), ("c.m4a", 90)):
                (out / name).write_text("")
                os.utime(out / name, (time.time() - age,) * 2)
            with mock.patch.multiple(speak, HERE=Path(home), spoken_in=lambda *_: []), mock.patch("sys.argv", ["speak.py", "town"]), contextlib.redirect_stdout(io.StringIO()):
                speak.main()
            self.assertEqual([file.name for file in out.glob("*.m4a*")], ["b.m4a.13"])

    def test_one_line_that_fails_does_not_cost_the_others_their_voices(self):
        stopped, listed, _ = self.run_with(AssertionError())
        self.assertIn("1 of 60", str(stopped.code))
        self.assertEqual(listed, {f"k{n}" for n in range(60)} - {"k7"})

    def test_a_full_disk_stops_the_run_but_what_is_ready_is_listed(self):
        stopped, listed, files = self.run_with(OSError("no room"))
        self.assertIsInstance(stopped, OSError)
        self.assertLess(len(files), 60)
        self.assertEqual(listed, files)

    def test_a_run_in_which_everything_fails_is_given_up(self):
        stopped, listed, _ = self.run_with(ValueError(), lines=2000, bad={f"line {n}" for n in range(2000)})
        self.assertIn("20 lines in a row", str(stopped.code))
        self.assertEqual(listed, set())

    def test_a_few_lines_need_one_reader(self):
        self.assertEqual(at_once(5), 1)
        self.assertGreaterEqual(at_once(5000), 1)


RUN = """
import sys, time
from pathlib import Path
import speak

class Reader:
    def read(self, text, voice):
        time.sleep(0.01)
        return "sound", "--mmaa-"

speak.Reader, speak.write, speak.at_once = Reader, lambda sound, pitch, file: file.write_text(sound), lambda lines: 3
if __name__ == "__main__":
    speak.HERE, speak.spoken_in = Path(sys.argv[1]), lambda *_: [{"key": f"k{n}", "voice": "bf_emma", "text": f"line {n}"} for n in range(20000)]
    sys.argv = ["speak.py", "town"]
    speak.main()
"""


@unittest.skipIf(os.name == "nt", "Windows has no signals to end a program with")
class Ended(unittest.TestCase):
    """With real processes. Reading what they print comes to an end only when all of them are gone."""

    def end_with(self, how):
        with tempfile.TemporaryDirectory() as home:
            city = Path(home) / "data" / "town"
            city.mkdir(parents=True)
            (city / "world.json").write_text("{}")
            (Path(home) / "run.py").write_text(RUN)
            with subprocess.Popen([sys.executable, Path(home) / "run.py", home], env={**os.environ, "PYTHONPATH": str(Path(__file__).parent)}, stdout=subprocess.PIPE, stderr=subprocess.STDOUT) as run:
                try:
                    until = time.time() + 30
                    while len(list((city / "voices").glob("*.m4a"))) < 50 and run.poll() is None and time.time() < until:
                        time.sleep(0.02)
                    run.send_signal(how)
                    run.communicate(timeout=20)
                finally:
                    run.kill()
            files = {file.stem for file in (city / "voices").glob("*.m4a")}
            self.assertGreaterEqual(len(files), 50)
            return set(kept(city / "voices")[0]), files

    def test_a_run_that_is_asked_to_stop_lists_what_is_ready_and_leaves_nobody_behind(self):
        listed, files = self.end_with(signal.SIGTERM)
        self.assertEqual(listed, files)

    def test_a_run_that_is_killed_leaves_nobody_behind(self):
        self.end_with(signal.SIGKILL)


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
