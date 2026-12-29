"""python3 -m unittest timeline_test: gives a small shop a history, and looks at what the timeline says was built, changed and taken down."""

import json
import unittest
from unittest import mock

import compare
import timeline
from compare_test import AFTER, BEFORE, Shop


class History(Shop):
    def setUp(self):
        super().setUp()
        self.git("switch", "-qc", "work")
        self.git("commit", "-q", "--allow-empty", "-m", "Start on labels")
        self.commit(AFTER)
        self.git("commit", "-q", "--amend", "-m", "Print labels")
        self.git("switch", "-q", "main")
        self.git("merge", "-q", "--no-ff", "-m", "Merge pull request #7 from ann/work", "-m", "Labels instead of stamps", "work")
        self.last = {**AFTER, "shop/old.py": "def stamp(what):\n    return [what]\n" * 40}
        self.commit(self.last)
        self.git("commit", "-q", "--amend", "-m", "Bring stamps back (#8)", "-m", "People asked for them.\n\nCo-Authored-By: Somebody <a@example.com>")

    def read(self, most=100, **more):
        out, world = timeline.make(self.folder, most, self.room / "data", **more)
        return out, world, world["timeline"]

    def test_what_came_to_the_branch(self):
        found = compare.merges(self.repo, "HEAD")
        self.assertEqual([(m["number"], m["title"], m["state"]) for m in found], [(8, "Bring stamps back", "merged"), (7, "Labels instead of stamps", "merged"), (None, "work", "committed")])
        self.assertEqual(found[0]["body"], "People asked for them.")
        self.assertEqual(found[1]["done"], ["Start on labels", "Print labels"])
        self.assertIsNone(found[2]["base"])
        self.assertEqual(found[0]["url"], "")  # it isn't on GitHub

    def test_steps_and_lives(self):
        out, world, found = self.read()
        self.assertEqual([(s["new"], s["changed"], s["gone"], s["buildings"]) for s in found["steps"]], [(7, 0, 0, 7), (1, 2, 1, 7), (1, 0, 0, 8)])
        self.assertEqual([(life["at"], life["status"], life["lines"]) for life in found["lives"]["old.py"]], [(0, "new", 2), (1, "gone", 2), (2, "new", 80)])
        self.assertEqual([life["status"] for life in found["lives"]["words.py"]], ["new", "words"])
        self.assertEqual(len(found["lives"]["kept.py"]), 1)
        old, spot = found["lives"]["old.py"], world["modules"]["old.py"]
        self.assertEqual([spot[k] for k in "wdh"], [old[2][k] for k in "wdh"])  # drawn at its largest
        self.assertLess(old[0]["w"], old[2]["w"])
        self.assertFalse(found["older"])
        step = json.loads((out / "steps" / f"{found['steps'][1]['commit']}.json").read_text())
        self.assertEqual(step["now"]["post.py"]["out"], ["label.py"])
        self.assertEqual(step["was"]["post.py"]["out"], ["old.py"])
        lines = json.loads((out / "diff" / step["change"]["modules"]["pay.py"]["diff"]).read_text())
        self.assertIn("+", [row[0] for row in lines["rows"]])
        self.assertEqual(list((out / compare.HIDDEN).iterdir()), [])  # no copies of the code are left behind

    def test_the_last_step_is_the_city_of_today(self):
        from extract import City

        _, world, found = self.read()
        city = City(self.folder)
        city.build()
        for key, module in city.modules.items():
            now = found["lives"][key][-1]
            self.assertEqual([now[k] for k in ("w", "d", "h", "lines")], [module[k] for k in ("w", "d", "h", "lines")], key)

    def test_buildings_that_are_gone_do_not_move_those_of_today(self):
        from extract import City

        code = "def one():\n    return 1\n" * 30
        today = {f"shop/{d}/m{i}.py": code for d in ("aa", "bb", "cc", "dd") for i in range(6)}
        more = {f"shop/{d}/old{i}.py": code for d in ("aa", "bb") for i in range(30)}
        for boroughs in ({}, {"boroughs": [{"id": "all", "name": "All", "districts": ["aa", "bb", "cc", "dd"]}]}):
            (self.folder / "city.json").write_text(json.dumps({"title": "Shop", "repo": str(self.repo), "root": "shop", **boroughs}))
            self.commit({**today, **more, "shop/ee/gone.py": code})
            self.commit(today)
            city = City(self.folder)
            city.build()
            _, world, _ = self.read()
            for key, module in city.modules.items():
                self.assertEqual([world["modules"][key][k] for k in "xzd"], [module[k] for k in "xzd"], key)
            spots = [(m["x"], m["z"]) for m in world["modules"].values()]
            self.assertEqual(len(spots), len(set(spots)))
            self.assertEqual(world["modules"]["ee/gone.py"]["district"], "taken down/ee")
            self.assertEqual(world["boroughs"][-1]["name"], "Taken down")
            ground = {d["id"]: d for d in world["districts"]}
            self.assertEqual(ground["taken down/ee"]["label"], "Ee, taken down")
            self.assertLess(max(d["z0"] for name, d in ground.items() if name.startswith("taken")), min(d["z1"] for name, d in ground.items() if not name.startswith("taken")))

    def test_a_building_that_can_no_longer_be_read_goes_with_its_file(self):
        for files in ({**self.last, "shop/kept.py": "def alone(:\n", "shop/desk.py": "def back(:\n"}, {k: v for k, v in self.last.items() if k != "shop/kept.py"}):
            self.commit(files)
        _, _, found = self.read()
        self.assertEqual([(life["at"], life["status"]) for life in found["lives"]["kept.py"]], [(0, "new"), (3, "unread"), (4, "gone")])
        self.assertEqual([(s["buildings"], s["gone"]) for s in found["steps"][3:]], [(8, 0), (7, 1)])

    def test_the_root_was_a_file_once(self):
        for path in (self.repo / "shop").iterdir():
            path.unlink()
        (self.repo / "shop").rmdir()
        self.commit({"shop": "Closed\n"})
        self.commit(self.last)
        self.assertEqual([s["buildings"] for s in self.read()[2]["steps"][-2:]], [0, 8])
        compare.make(self.folder, [compare.commit_of(self.repo, "HEAD~1")], self.room / "data")

    def test_signatures_are_not_taken_for_the_log(self):
        self.git("config", "log.showSignature", "true")
        with mock.patch("compare.subprocess.run", wraps=compare.subprocess.run) as ran:
            self.assertEqual(len(compare.merges(self.repo, "HEAD")), 3)
        self.assertTrue(all("log.showSignature=false" in call.args[0] for call in ran.call_args_list))

    def test_an_edit_to_the_project_folder_is_seen(self):
        self.read()
        (self.folder / "jobs.json").write_text(json.dumps({"kept.py": ["Keeping to itself.", None]}))
        self.assertEqual(self.read()[1]["modules"]["kept.py"]["job"]["a"], "Keeping to itself.")

    def test_only_new_merges_are_read(self):
        self.read()
        with mock.patch("timeline.step", side_effect=AssertionError("read again")):
            self.read()
        self.commit({**self.last, "shop/more.py": "def more():\n    return 1\n"})
        with mock.patch("timeline.step", wraps=timeline.step) as asked:
            _, _, found = self.read()
        self.assertEqual(asked.call_count, 1)
        self.assertEqual(found["steps"][-1]["new"], 1)

    def test_only_the_latest_merges(self):
        out, _, found = self.read(most=1)
        self.assertTrue(found["older"])
        self.assertEqual([len(found["steps"]), found["lives"]["pay.py"][0]["at"], found["lives"]["old.py"][-1]["status"]], [1, -1, "new"])
        self.read(most=2)
        self.read(most=1)
        self.assertEqual(len(list((out / "steps").iterdir())), 1)  # nothing is kept of those left out

    def test_several_at_once_say_the_same(self):
        one = self.read()[1]
        with mock.patch("timeline.TOGETHER", 1), mock.patch("timeline.os.cpu_count", return_value=8), mock.patch("timeline.known_by", return_value="other"):
            said = []
            other = self.read(say=lambda *how: said.append(how))[1]
        self.assertEqual(one, other)
        self.assertEqual((said[0], said[-1]), ((0, 3), (3, 3)))

    def test_a_copy_without_its_history(self):
        near = self.room / "near"
        self.git("clone", "-q", "--depth", "1", f"file://{self.repo}", str(near))
        (self.folder / "city.json").write_text(json.dumps({"title": "Shop", "repo": str(near), "root": "shop"}))
        with self.assertRaisesRegex(compare.Trouble, "only its latest commit"):
            self.read()

    def test_the_city_of_one_merge(self):
        commit = compare.merges(self.repo, "HEAD")[1]["commit"]
        out, change = compare.make(self.folder, [commit], self.room / "data")
        self.assertEqual((change["id"], change["number"], change["body"]), (f"merge-{commit[:12]}", 7, "- Start on labels\n- Print labels"))
        self.assertEqual(json.loads((out / "world.json").read_text())["change"]["modules"]["old.py"]["status"], "gone")
        first = compare.merges(self.repo, "HEAD")[2]["commit"]
        out, _ = compare.make(self.folder, [first], self.room / "data")
        self.assertEqual({m["status"] for m in json.loads((out / "world.json").read_text())["change"]["modules"].values()}, {"new"})


if __name__ == "__main__":
    unittest.main()
