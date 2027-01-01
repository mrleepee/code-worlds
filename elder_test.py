"""python3 -m unittest elder_test: a made-up Claude tells the story of a small shop, and gets some of it wrong."""
import contextlib
import io
import json
import subprocess
import unittest
import unittest.mock
from datetime import datetime, timedelta, timezone
from pathlib import Path

import compare_test
import elder
import serve

LONG = "I remember the day they opened. There was one table and a box of coins, and nobody knew whether anyone would come. They sat there and waited, and the first ones came in the rain. That is how it began."


def step(n, on, title, body="", **areas):
    return {"commit": f"{n:08d}" + "a" * 32, "on": f"{on}T10:00:00+00:00", "title": title, "body": body, "number": None, "url": "", "files": 2, "gone": 0, "areas": elder.Counter(areas), "done": [], "papers": []}


STEPS = [step(1, "2026-01-05", "Open the shop"), step(2, "2026-03-02", "Take cards", "Coins were too slow on a busy day, with 40 in the queue."), step(3, "2026-03-20", "Close the till")]
KNOWN = {elder.name_of(s): s for s in STEPS}


def chapter(text=LONG, steps=("00000001",), reasons=()):
    return {"title": "How it began", "text": text, "steps": list(steps), "reasons": [{"step": s, "words": w} for s, w in reasons]}


class Telling(unittest.TestCase):
    def wrong(self, *args, **more):
        return elder.wrong(chapter(*args, **more), KNOWN, ["It has 7 units today."], {"Ann Miller", "Miller"})

    def test_what_is_in_the_steps_can_be_told(self):
        self.assertEqual(self.wrong(), "")
        self.assertEqual(self.wrong(LONG + " In March 2026 there were forty in the queue, and seven units.".replace("forty", "40"), ["00000001", "00000002"], reasons=[("00000002", "coins were TOO slow, on a busy day")]), "")
        self.assertEqual(self.wrong(LONG + " It took them eight weeks.", ["00000001", "00000002"]), "")  # counted from one step to the other

    def test_what_is_not_there_is_refused(self):
        for more, problem in (("In May 2026 it rained.", "the date May 2026"), ("There were 90 in the queue.", "number"), ("It took them three years.", "number"), ("Then Miller came.", "a person"), ("It was a fine building.", "building"), ("It was `total`.", "Markdown"), ("Coins were too slow on a busy day, with 40.", "eight words")):
            self.assertIn(problem, self.wrong(f"{LONG} {more}", ["00000001", "00000002"]), more)
        self.assertIn("don't exist", self.wrong(steps=["12345678"]))
        self.assertIn("word for word", self.wrong(steps=["00000002"], reasons=[("00000002", "because the coins were heavy")]))
        self.assertIn("names no step", self.wrong(steps=[]))
        self.assertIn("only what was done", self.wrong(steps=["00000001"], reasons=[("00000001", "Open the shop")]))

    def test_when_nobody_is_said_to_have_written_why_the_likely_lines_are_looked_at_again(self):
        made, _, asked = self.told({"greeting": "Sit down.", "names": [], "chapters": [chapter(LONG + " Nobody wrote down why.", ["00000002"])]}, {"sought": [{"n": 1, "what": ["coins"], "why": ["slow", "queue"]}]}, {"chapters": []})
        self.assertIn("If one piece gives it, tell it instead", asked[2])
        self.assertIn("  [00000002] Coins were too slow", asked[2])

    def test_what_comes_nearest_to_a_reason_is_found_in_the_whole_history(self):
        plan = step(9, "2026-02-01", "Plan the ledger") | {"kept": "# Ledger\n\n## The problem\n\nCoins and the ledger never agreed, so a clerk had to count the coins twice each night.\n\n## Test results\n\nThe ledger test failed on coins for all nine of the clerks who tried it."}
        found = elder.second_look({1: chapter("They gave up coins for a ledger. Nobody wrote down why.", ["00000001"])}, KNOWN | {"00000009": plan}, lambda text, schema: {"sought": [{"n": 1, "what": ["ledger"], "why": ["count", "twice"]}]})
        self.assertIn("[00000009] The problem: Coins and the ledger never agreed", found)
        self.assertNotIn("nine of the clerks", found)
        self.assertEqual(elder.second_look({1: chapter()}, KNOWN, None), "")

    def test_what_was_off_may_have_been_switched_on_later(self):
        many = {elder.name_of(s): s for s in [*STEPS, *(step(n, "2026-03-21", f"Mend shelf {n}") for n in range(10, 30)), step(40, "2026-04-01", "Lantern over the door, written"), step(41, "2026-05-01", "Enable the lantern over the door")]}
        self.assertIn("[00000041] 1 May 2026", elder.since_then({1: chapter("There was a lantern, but it stays off.", ["00000040"])}, many))
        self.assertEqual(elder.since_then({1: chapter("There was a lantern.", ["00000040"])}, many), "")
        self.assertIn("waits for an approval", self.wrong(LONG + " The new till waits for the owner."))

    def test_the_number_of_a_task_goes_with_the_name_in_it(self):
        self.assertEqual(elder.without("ABC-R2: Count twice (ABC-7 and ABC)", {"ABC"}), "Count twice (and (a name))")

    def test_the_turns_are_picked_first_when_there_is_a_lot_and_names_are_not_shown(self):
        long = [step(n, "2026-01-05", f"Help Bo with {n}", "It was too slow. " * 300) for n in range(1, 60)]
        opened, asked, answers = [], [], iter([{"turns": ["00000002", "99999999"], "names": ["Bo Li", "Bo"]}, {"greeting": "Sit down.", "names": ["Bo", "Ann"], "chapters": [chapter(steps=["00000002"])]}, {"chapters": []}])
        with contextlib.redirect_stdout(io.StringIO()):
            made, _ = elder.story(long, [], {}, {"Bo"}, lambda text, schema: asked.append(text) or next(answers), lambda some: opened.append([elder.name_of(s) for s in some]))
        self.assertEqual(opened[0], ["00000002"])
        self.assertLess(asked[1].count("too slow"), 59 * 2 + 250)  # one in full, and the titles of the rest
        self.assertEqual(made["chapters"][0]["steps"][0]["title"], "Help (a name) with 2")

    def told(self, *answers):
        asked, answers = [], iter(answers)

        def ask(text, schema):
            asked.append(text)
            return next(answers)
        with contextlib.redirect_stdout(io.StringIO()):
            return *elder.story(STEPS, ["It has 7 units today."], {}, set(), ask), asked

    def test_a_chapter_is_read_again_put_right_or_left_out(self):
        bad = f"{LONG} In May 2026 it rained."
        made, left, asked = self.told({"greeting": "Sit down.", "names": ["Bo"], "chapters": [chapter(steps=["[00000001]"]), chapter(bad), chapter(bad)]}, {"chapters": []}, {"chapters": [{"n": 2, **chapter()}]}, {"chapters": []}, {"chapters": []})
        self.assertEqual([len(made["chapters"]), len(left)], [2, 1])
        self.assertIn("Coins were too slow", asked[0])
        self.assertIn("2: it gives the date May 2026", asked[2])
        self.assertNotIn("chapter 1:", asked[2])  # only what is wrong is asked for again
        self.assertEqual(made["chapters"][0]["steps"][0]["title"], "Open the shop")

    def test_the_reason_goes_with_its_step(self):
        made, _, _ = self.told({"greeting": "Sit down.", "names": ["Bo"], "chapters": [chapter(steps=["00000001"], reasons=[("00000002", "Coins were too slow")])]}, {"chapters": []})
        self.assertEqual([s.get("why") for s in made["chapters"][0]["steps"]], [None, "Coins were too slow"])

    def test_a_long_history_is_cut_but_keeps_every_title(self):
        many = [step(n, "2026-01-05", f"Step {n}", "because " * 400) for n in range(1, 60)]
        text = elder.history(many, {}, room=20_000)
        self.assertLess(len(text), 20_001)
        self.assertTrue(all(f"Step {n} " in text for n in range(1, 60)))

    def test_addresses_and_keys_are_left_out(self):
        text = elder.told("Fix the shop_window_display_name, and ask ann@example.com at https://x.example/a or 10.0.0.1, password: hunter2, the password is hunter5, DB_PASSWORD=hunter3, OPENAI_API_KEY=sk-proj-abcdefgh, client_secret: abcd, JWT_SECRET='s3 cr3t', {\"password\": \"hunter4\"}, Authorization: Bearer abc.def, key AKIA1234567890ABCDEFGH")
        for secret in ("ann@", "x.example", "10.0.0.1", "hunter", "sk-proj", "abcd", "cr3t", "abc.def", "AKIA"):
            self.assertNotIn(secret, text)
        self.assertIn("shop_window_display_name", text)

    def test_a_password_is_left_out_however_it_is_written(self):
        for text in ("**Password**: #", "**Password:** #", "`DB_PASSWORD`: #", "| DB_PASSWORD | # |", "pass: #", "PASS=#", "PGPASS=#", "DB_PWD=#", "passphrase: #", "run --db-password #", "mysql -p #", "curl -u user:#", "User/Password: user / #",
                     "the password `#`", "set DB_PASSWORD to #", "password -> #", "the password is #", "Cookie: a=b; sid=#", "X-Auth: #", "SECRET_KEY: |\n  #", "DB_PASSWORD=\n#", '"api_key": "# W"', "-----BEGIN RSA PRIVATE KEY-----\n#\n#\n-----END RSA PRIVATE KEY-----", "sk-ant-#"):
            self.assertNotIn("Vq7", elder.told(text.replace("#", "Vq7wxy")), text)
        for text in ("account 123456789012", "on i-0abc1234def56789a", "db.internal.example.com:5432", "arn:aws:iam::x:role/y"):
            self.assertEqual(elder.told(text).split()[-1], "out)", text)

    def test_the_rest_is_left_as_it_was(self):
        text = "They passed the till on. It no longer takes cards, because the key was lost in 2026 and 40 people waited. Passwords are checked by the clerk.\nsrc/shop/till.py has a compass and a bypass: both old."
        self.assertEqual(elder.told(text), text)
        self.assertIn("The next line stays", elder.told("passwords: \"one\nThe next line stays \" here"))

    def test_a_week(self):
        now = datetime(2026, 3, 20, tzinfo=timezone.utc)
        kept = {"way": elder.WAY, "commit": "a", "made": (now - timedelta(days=6)).isoformat()}
        self.assertTrue(elder.fresh(kept, "b", now))
        self.assertFalse(elder.fresh(kept, "b", now + timedelta(days=2)))
        self.assertTrue(elder.fresh(kept, "a", now + timedelta(days=90)))  # nothing has been added
        self.assertFalse(elder.fresh({}, "a", now))


class Seats(unittest.TestCase):
    def city(self, sizes):
        return {"title": "Shop", "boroughs": [{"id": a, "name": a.title(), "districts": [a]} for a in sizes], "modules": {f"{a}{i}.py": {"district": a} for a, n in sizes.items() for i in range(n)}}

    def test_one_for_a_small_codebase_and_more_for_an_area_with_its_own_story(self):
        steps = [step(n, "2026-01-05", "x", front=2) for n in range(100)] + [step(n, "2026-02-05", "x", back=3, front=1) for n in range(100, 140)] + [step(n, "2026-02-06", "x", side=1, front=3) for n in range(140, 180)]
        self.assertEqual([s["area"] for s in elder.seats(self.city({"front": 90, "back": 40, "side": 40}), steps)], [None, "back"])  # most of the story is about front, and side has none alone
        knows = elder.about([*steps, step(900, "2026-04-01", "Move the ledger", front=4)] + [step(n, "2026-03-01", "Mend the ledger", back=2) for n in range(901, 931)], "back")
        self.assertEqual(([s["title"] for s in knows].count("Move the ledger"), len(knows)), (1, 71))  # done elsewhere, with the word that stands for it
        self.assertEqual(len(elder.seats(self.city({"front": 60, "back": 40}), steps)), 1)


class Remembering(compare_test.Shop):
    def setUp(self):
        super().setUp()
        self.git("mv", "shop/pay.py", "shop/till.py")
        self.git("rm", "-q", "shop/old.py")
        self.git("commit", "-qm", "Rename pay (#7)\n\nIt is more than paying now.")
        self.home = self.room / "data/shop"
        self.home.mkdir(parents=True)
        self.world = {"title": "Shop", "root": "shop", "boroughs": [{"id": "b", "name": "Counter", "districts": ["d"]}], "modules": {"till.py": {"district": "d"}, "post.py": {"district": "d"}}}
        (self.home / "world.json").write_text(json.dumps(self.world))
        (self.home / "repo.json").write_text(json.dumps({"path": str(self.repo)}))

    def test_a_file_that_moved_counts_where_it_is_now(self):
        first, last = elder.remembered(self.repo, "shop", elder.whose(self.world))
        self.assertEqual([first["areas"]["b"], last["areas"]["b"], last["gone"], last["number"]], [2, 1, 1, 7])
        self.assertIn("more than paying", last["body"])

    def test_plans_and_pull_requests_say_why(self):
        (self.repo / "plans").mkdir()
        (self.repo / "plans/till.md").write_text("The old till lost money. Write to ann@example.com")
        self.git("add", "-A")
        self.git("commit", "-qm", "Plan a till (#8)")
        steps = elder.remembered(self.repo, "shop", elder.whose(self.world), {8: "It lost money every day."})
        self.assertIn("lost money every day", steps[-1]["body"])
        elder.with_papers(self.repo, self.home, steps)
        elder.with_papers(self.repo, self.home, steps)  # opened only once
        self.assertEqual(steps[-1]["body"].count("The old till lost money. Write to (left out)"), 1)
        (self.repo / ".claude").mkdir()
        (self.repo / ".claude/settings.json").write_text(json.dumps({"permissions": {"deny": ["Read(./plans/**)"]}}))
        steps = elder.remembered(self.repo, "shop", elder.whose(self.world))
        elder.with_papers(self.repo, self.home, steps)
        self.assertNotIn("old till", steps[-1]["body"])

    def test_the_whole_way_with_a_made_up_claude(self):
        asked = []

        def claude(command, **more):
            if "-p" not in command:
                return real(command, **more)
            asked.append(more["input"])
            said = {"chapters": []} if "colleague" in more["input"] else {"greeting": "Sit down by me.", "names": [], "chapters": [chapter(steps=[self.first[:8]])]}
            return subprocess.CompletedProcess(command, 0, json.dumps({"type": "result", "structured_output": said, "usage": {"input_tokens": 5}}), "")
        real = subprocess.run
        with unittest.mock.patch("subprocess.run", claude), unittest.mock.patch.object(serve, "find_claude", lambda: ("claude", "")), unittest.mock.patch.object(serve, "surroundings", lambda c: {}), contextlib.redirect_stdout(io.StringIO()):
            self.assertTrue(elder.remember(self.home, "sonnet", True))
            self.assertFalse(elder.remember(self.home, "sonnet", True))  # not a week old
            self.assertEqual(len(asked), 2)
            with unittest.mock.patch.object(elder, "WHO", [("elder", "elder-ash")]):
                self.assertFalse(elder.remember(self.home, "sonnet", True))
            self.assertEqual(json.loads((self.home / "elders.json").read_text())["elders"][0]["voice"], "elder-ash")  # the same story in another voice
            self.assertFalse(elder.remember(self.home, "sonnet", True))
        made = json.loads((self.home / "elders.json").read_text())
        self.assertEqual([(e["name"], e["voice"], len(e["chapters"])) for e in made["elders"]], [("The elder", "elder-pine", 1)])
        self.assertEqual(made["elders"][0]["chapters"][0]["steps"][0]["commit"], self.first)
        self.assertIn("What the README said", elder.facts(self.world, {"area": None, "units": 2}, elder.remembered(self.repo, "shop", {}), [], True, "One")[3])
        self.assertNotIn("def ", "".join(asked))  # no code is sent

    def test_a_run_that_was_stopped_goes_on_with_the_elders_it_had(self):
        seats, told = [{"area": None, "name": "Shop", "units": 2}, {"area": "b", "name": "Counter", "units": 2}], []

        def story(own, certain, *rest):
            told.append("Counter" in certain[0])
            if len(told) == 2:
                raise elder.introduce.Trouble("the limit is reached")
            return {"greeting": "Sit down.", "chapters": [{"title": "How it began", "text": LONG, "steps": []}]}, []
        with unittest.mock.patch.object(elder, "seats", lambda *a: seats), unittest.mock.patch.object(elder, "story", story), unittest.mock.patch.object(elder, "requested", lambda r: {}), \
                unittest.mock.patch.object(serve, "find_claude", lambda: ("claude", "")), unittest.mock.patch.object(serve, "surroundings", lambda c: {}), contextlib.redirect_stdout(io.StringIO()):
            self.assertRaises(elder.introduce.Trouble, elder.remember, self.home, "sonnet", True)
            self.assertTrue(elder.remember(self.home, "sonnet", True))
        self.assertEqual(told, [True, False, False])  # the area's elder was not told again
        self.assertEqual([e["area"] for e in json.loads((self.home / "elders.json").read_text())["elders"]], [None, "b"])
        self.assertFalse((self.home / "elders.part.json").exists())

    def test_a_list_of_names_that_cannot_be_read_stops_it(self):
        self.assertEqual(elder.unspoken(self.home), set())
        (self.home / "unspoken.json").write_text('["Ann", ]')
        self.assertRaisesRegex(elder.introduce.Trouble, "unspoken.json can't be read", elder.remember, self.home, "sonnet", False)
        (self.home / "unspoken.json").write_text('{"a": 1}')
        self.assertRaisesRegex(elder.introduce.Trouble, "list of words", elder.unspoken, self.home)
        (self.home / "unspoken.json").write_text('["Ann", " "]')
        self.assertEqual(elder.unspoken(self.home), {"Ann"})

    def test_a_name_found_late_is_kept_out_of_what_was_told_before_also_after_a_stop(self):
        seats, told = [{"area": None, "name": "Shop", "units": 2}, {"area": "b", "name": "Counter", "units": 2}], []

        def story(own, certain, names, people, *rest):
            told.append(set(people))
            if len(told) == 2:
                raise elder.introduce.Trouble("the limit is reached")
            people.add("Zed" if len(told) == 1 else "Bo")
            good, bad = ({"title": "How it began", "text": text, "steps": [{"commit": "0" * 40, "title": "Help Bo", "why": "Zed was slow"}]} for text in (LONG, LONG + " Bo came."))
            return {"greeting": "Bo, sit down.", "chapters": [good, bad] if len(told) == 1 else [good]}, []
        with unittest.mock.patch.object(elder, "seats", lambda *a: seats), unittest.mock.patch.object(elder, "story", story), unittest.mock.patch.object(elder, "requested", lambda r: {}), \
                unittest.mock.patch.object(serve, "find_claude", lambda: ("claude", "")), unittest.mock.patch.object(serve, "surroundings", lambda c: {}), contextlib.redirect_stdout(io.StringIO()):
            self.assertRaises(elder.introduce.Trouble, elder.remember, self.home, "sonnet", True)
            elder.remember(self.home, "sonnet", True)
        self.assertIn("Zed", told[2])
        made = json.loads((self.home / "elders.json").read_text())["elders"]
        self.assertEqual([len(e["chapters"]) for e in made], [1, 1])
        self.assertNotRegex(json.dumps(made), "Bo|Zed")

    def test_the_server_only_asks_where_there_are_elders(self):
        ran = []
        (self.room / "data/other").mkdir()
        (self.home / "elders.json").write_text("{}")
        with unittest.mock.patch("subprocess.run", lambda command, **more: ran.append(command[2:]) or subprocess.CompletedProcess(command, 0, "", "")):
            serve.remember(Path(self.room / "data"), rest=lambda seconds: True)
        self.assertEqual(ran, [["shop", "--weekly", "--silent"]])  # nobody is recorded there
        rounds = iter([False] * 4 + [True])
        ran.clear()
        with unittest.mock.patch("subprocess.run", lambda command, **more: ran.append(command[2:]) or subprocess.CompletedProcess(command, 1, "", "")), contextlib.redirect_stderr(io.StringIO()):
            serve.remember(Path(self.room / "data"), rest=lambda seconds: next(rounds))
        self.assertEqual(len(ran), 2)  # a telling that fails isn't tried again at once


if __name__ == "__main__":
    unittest.main()
