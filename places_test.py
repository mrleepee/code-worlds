"""python3 -m unittest places_test: builds a small city again and again while its code changes, and looks at what moved."""
import json
import tempfile
import unittest
from itertools import combinations
from pathlib import Path

from extract import City
from places import AVENUE, BLOCK, Places, footprint, height


class Staying(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.here = Path(folder.name)
        self.conf = {"title": "Test", "repo": "code", "root": "app"}
        for name, lines in {"a/one.py": 900, "a/two.py": 300, "a/three.py": 40, "b/four.py": 500, "b/five.py": 60, "c/six.py": 200, "d/seven.py": 100, "main.py": 30}.items():
            self.write(name, lines)

    def write(self, name, lines):
        path = self.here / "code" / "app" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("x = 1\n" * lines)

    def remove(self, name):
        (self.here / "code" / "app" / name).unlink()

    def build(self):
        """The door of every building, after checking that nothing overlaps."""
        (self.here / "city.json").write_text(json.dumps(self.conf))
        city = City(self.here)
        world = city.build()
        (self.here / "places.json").write_text(json.dumps(city.places.saved()))
        self.city, self.world = city, world
        for a, b in combinations(world["modules"].values(), 2):
            self.assertTrue(abs(a["x"] - b["x"]) >= (a["w"] + b["w"]) / 2 or abs(a["z"] - b["z"]) >= (a["d"] + b["d"]) / 2)
        for a, b in combinations([d for d in world["districts"]], 2):
            self.assertTrue(a["side"] != b["side"] or a["z1"] >= b["z0"] or b["z1"] >= a["z0"])
        for plaza in world["plazas"]:
            for d in world["districts"]:
                self.assertTrue(plaza["z1"] >= d["z0"] or d["z1"] >= plaza["z0"])
        ground = {d["id"]: d for d in world["districts"]}
        for m in world["modules"].values():
            d = ground[m["district"]]
            self.assertTrue(d["x0"] <= m["x"] - m["w"] / 2 and m["x"] + m["w"] / 2 <= d["x1"] and d["z1"] <= m["z"] - m["d"] / 2 and m["z"] + m["d"] / 2 <= d["z0"])
            self.assertLessEqual(abs(m["x"]) + m["w"] / 2, AVENUE / 2 + BLOCK)
        return {name: (m["x"], round(m["z"] + m["d"] / 2, 1)) for name, m in world["modules"].items()}

    def assertStayed(self, before, after):
        self.assertEqual({k: v for k, v in before.items() if k in after}, {k: v for k, v in after.items() if k in before})

    def test_files_that_grow_or_shrink(self):
        before = self.build()
        for name, lines in {"a/three.py": 4000, "a/one.py": 10, "c/six.py": 3000, "main.py": 900}.items():
            self.write(name, lines)
            self.assertEqual(self.build(), before)
        self.assertGreater(self.world["modules"]["a/three.py"]["h"], 14.9)

    def test_each_doubling_is_one_equal_step(self):
        sides, heights = ([f(16 * 2**i) for i in range(9)] for f in (lambda n: footprint(n)[0], height))
        for sizes in (sides, heights):
            steps = [b - a for a, b in zip(sizes, sizes[1:])]
            self.assertAlmostEqual(min(steps), max(steps), delta=0.02)
        self.assertEqual((footprint(0), height(1)), (footprint(16), height(16)))
        self.assertEqual((footprint(90000), height(90000)), (footprint(4096), height(4096)))

    def test_plots_made_for_other_sizes_are_laid_out_again_in_the_same_order(self):
        self.build()
        kept = json.loads((self.here / "places.json").read_text())
        old = {k: v for k, v in kept.items() if k != "scale"}
        old["bands"].reverse()
        for row in old["rows"]["a"]:
            row["plots"] = [[key, 1.0] for key, _ in row["plots"]]
        again = Places(old)
        self.assertTrue(again.resized)
        self.assertEqual((again.bands, again.rows, again.starts), (old["bands"], {}, {}))
        self.assertFalse(Places(kept).resized)

    def test_a_new_file(self):
        before = self.build()
        self.write("a/new.py", 250)
        after = self.build()
        self.assertIn("a/new.py", after)
        self.assertStayed(before, after)

    def test_a_file_that_goes_and_comes_back(self):
        before = self.build()
        self.remove("a/one.py")
        self.assertStayed(before, self.build())
        self.write("a/one.py", 900)
        self.assertEqual(self.build(), before)

    def test_a_renamed_file_keeps_its_place(self):
        before = self.build()
        self.remove("a/two.py")
        self.write("a/zwei.py", 300)
        self.assertEqual(self.build()["a/zwei.py"], before["a/two.py"])

    def test_a_package_that_goes_and_comes_back(self):
        before = self.build()
        self.remove("b/four.py")
        self.remove("b/five.py")
        self.assertStayed(before, self.build())
        self.write("b/four.py", 500)
        self.write("b/five.py", 60)
        self.assertEqual(self.build(), before)

    def test_a_new_package(self):
        before = self.build()
        self.write("e/big.py", 5000)
        self.assertStayed(before, self.build())

    def test_a_full_district_moves_what_is_north_of_it_in_one_piece(self):
        before = self.build()
        for i in range(30):
            self.write(f"a/more{i}.py", 400)
        after = self.build()
        self.assertTrue(self.city.places.pushed)
        for name, keys in {d["id"]: d["modules"] for d in self.world["districts"]}.items():
            shifts = {(round(after[k][0] - before[k][0], 1), round(after[k][1] - before[k][1], 1)) for k in keys if k in before}
            self.assertEqual(len(shifts), 1, name)
            self.assertTrue(name != "a" or shifts == {(0, 0)})
        self.assertEqual(self.build(), after)

    def test_a_new_district_stands_next_to_its_borough(self):
        self.conf["boroughs"] = [{"id": "x", "name": "X", "districts": ["a", "c"]}, {"id": "y", "name": "Y", "districts": ["b", "d", "(root)"]}]
        self.build()
        self.write("e/new.py", 100)
        self.conf["boroughs"][0]["districts"].append("e")
        self.build()  # stops if a borough is cut in two

    def test_bands_written_down_win(self):
        self.build()
        self.conf["bands"] = [{"west": ["d"], "east": ["c"]}, {"west": ["b"], "east": ["a"]}]
        self.build()
        self.assertTrue(self.city.places.reordered)
        self.assertEqual([d["id"] for d in self.world["districts"][:4]], ["d", "c", "b", "a"])

    def test_districts_can_be_chosen_by_a_pattern(self):
        for name, key, fine in (("*.js", "a.js", True), ("*.js", "x/a.js", False), ("x/*.js", "x/a.js", True), ("x/", "x/y/a.js", True), ("a.js", "a.js", True)):
            self.assertEqual(City.covers(name, key), fine, (name, key))

    def test_a_first_square(self):
        self.build()
        self.conf["landmarks"] = [{"id": "entrance", "kind": "entrance", "of": "x"}, {"id": "db", "kind": "database", "of": "x"}]
        before = self.build()
        self.assertEqual([p["id"] for p in self.world["plazas"]], ["square"])
        self.write("c/six.py", 2500)
        self.assertEqual(self.build(), before)


if __name__ == "__main__":
    unittest.main()
