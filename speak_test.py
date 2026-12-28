import json
import tempfile
import unittest
from pathlib import Path

from speak import RATE, add, aloud, ending, keep, kept, mouth, only_there, packed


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


class Ending(unittest.TestCase):
    def test_nothing_is_left_after_the_last_sound(self):
        class Sound(list):  # as much of an array as is needed
            def __getitem__(self, at):
                return Sound(list.__getitem__(self, at)) if isinstance(at, slice) else list.__getitem__(self, at)

        sound, track = ending(Sound([1.0] * (8 * RATE // 40)), "-aam----")
        self.assertEqual(track, "-aam")
        self.assertEqual(len(sound), 4 * RATE // 40)
        self.assertEqual((sound[0], sound[-1]), (1.0, 0.0))
        self.assertEqual(ending(Sound(), "---"), ([], ""))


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

    def test_a_pull_request_has_all_its_own_lines_recorded_and_none_of_the_citys(self):
        there = [{"key": "change", "turn": 0}, {"key": "longer now", "turn": 3}, {"key": "same", "turn": 3}]
        self.assertEqual([line["key"] for line in only_there(there, [{"key": "same", "turn": 2}])], ["change", "longer now"])


if __name__ == "__main__":
    unittest.main()
