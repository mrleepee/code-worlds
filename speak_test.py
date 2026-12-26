import unittest

from speak import aloud, mouth, packed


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


if __name__ == "__main__":
    unittest.main()
