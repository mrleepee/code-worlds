import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path

import together

SAID = {"name": "Priya", "commit": "abc1234", "view": "pr-18", "world": "temple", "by": "1a2b3c", "t": 1000, "at": [1, 0, 2.5, 3.1], "flying": False, "asleep": False, "away": False, "claude": [2, 0, 2, 0], "thinking": True}
CITY = "http://localhost:8767"
FACE = {"shape": {"front": [[1, 2]] * 30, "side": None}, "skin": "#c89678", "tint": "#221100", "iris": "#5a3c1e", "hair": "short", "beard": "none", "picture": "/9j/4AAQ", "female": 0, "old": 0.3, "glasses": True}


class Passing(unittest.TestCase):
    """What is passed on, and to whom."""

    def setUp(self):
        self.now = 0
        self.meeting = together.Meeting(clock=lambda: self.now)

    def test_two_people_hear_of_each_other_and_not_of_themselves(self):
        a = self.meeting.exchange(None, SAID)
        b = self.meeting.exchange(None, {**SAID, "name": "Sam"})
        self.assertEqual(a["others"], [])
        self.assertEqual([o["name"] for o in b["others"]], ["Priya"])
        self.assertEqual([o["name"] for o in self.meeting.exchange(a["me"], SAID)["others"]], ["Sam"])

    def test_nobody_is_told_the_secret_of_another(self):
        a = self.meeting.exchange(None, SAID)
        self.assertNotIn(a["me"], json.dumps(self.meeting.exchange(None, SAID)["others"]))
        self.meeting.leave(a["id"])  # what the others do know is not enough to send someone away
        self.assertIn(a["me"], self.meeting.people)

    def test_only_what_is_on_the_list_is_passed_on(self):
        self.meeting.exchange(None, {**SAID, "code": "def pay(): ...", "at": [1, 0, 2, 3]})
        other = self.meeting.exchange(None, SAID)["others"][0]
        self.assertEqual(set(other), {"id", "face", *SAID})

    def test_odd_messages_are_refused(self):
        for bad in ({"by": "shop/pay.py"}, {"view": "plan-secret"}, {"commit": "def pay()"}, {"world": "<b>"}, {"world": 3}, {"at": [1, 2, 3]}, {"at": [1, 2, 3, "code"]}, {"at": [float("nan"), 0, 0, 0]}, {"at": [True, 0, 0, 0]}, {"name": " "}, {"name": 3}, {"t": "now"}, {"claude": "code"}):
            with self.subTest(bad), self.assertRaises((ValueError, TypeError)):
                together.cleaned({**SAID, **bad})

    def test_a_name_is_short_and_on_one_line(self):
        self.assertEqual(together.name_of(" Pri\nya\u202e " + "x" * 90), "Pri ya " + "x" * 23)

    def test_people_who_fall_silent_are_gone_and_hidden_windows_last_longer(self):
        self.meeting.exchange(None, SAID)
        self.meeting.exchange(None, {**SAID, "name": "Sam", "asleep": True})
        self.now = together.GONE + 1
        self.assertEqual([o["name"] for o in self.meeting.exchange(None, SAID)["others"]], ["Sam"])

    def test_whoever_comes_back_is_the_same_person(self):
        a = self.meeting.exchange(None, SAID)
        self.meeting.exchange(None, SAID)
        self.now = 1000
        again = self.meeting.exchange(a["me"], SAID)
        self.assertEqual((again["me"], again["id"]), (a["me"], a["id"]))
        self.assertNotIn(self.meeting.exchange("made up", SAID)["id"], (a["id"], 2))

    def test_people_talk_and_know_each_others_names(self):
        a, b = self.meeting.exchange(None, SAID), self.meeting.exchange(None, {**SAID, "name": "Sam"})
        room = self.meeting.act(a["me"], {"open": "", "with": [b["id"]], "public": False})["room"]
        self.meeting.act(b["me"], {"say": "Hi", "room": room})
        told = self.meeting.exchange(a["me"], SAID, 0)
        self.assertEqual([(line["text"], told["names"][str(line["by"])]) for line in told["lines"]], [("Hi", "Sam")])
        self.assertEqual(self.meeting.exchange(a["me"], SAID, told["lines"][-1]["n"])["lines"], [])
        for text in (a["me"], b["me"]):
            self.assertNotIn(text, json.dumps({**told, "me": ""}))

    def test_only_those_who_are_here_can_act(self):
        a = self.meeting.exchange(None, SAID)
        for me in (None, "made up", a["id"]):
            self.assertRaises(ValueError, self.meeting.act, me, {"say": "Hi", "room": 0})
        for wish in (None, {}, {"say": "Hi"}, {"open": "", "with": [77], "public": False}, {"open": "", "with": 2, "public": False}, {"join": 5}, {"quit": 0}):
            self.assertRaises(ValueError, self.meeting.act, a["me"], wish)

    def test_a_meeting_has_an_end_to_its_room(self):
        for _ in range(together.MOST):
            self.meeting.exchange(None, SAID)
        with self.assertRaises(together.Full):
            self.meeting.exchange(None, SAID)


class Faces(unittest.TestCase):
    """Your own face, for as long as you show it."""

    def setUp(self):
        self.now = 0
        self.meeting = together.Meeting(clock=lambda: self.now)
        self.a, self.b = self.meeting.exchange(None, SAID), self.meeting.exchange(None, {**SAID, "name": "Sam"})

    def seen(self):
        return self.meeting.exchange(self.b["me"], SAID)["others"][0]["face"]

    def test_others_get_it_until_you_take_it_back(self):
        self.assertEqual((self.seen(), self.meeting.face(self.b["me"], {"of": self.a["id"]})), (0, {"face": None}))
        self.assertEqual(self.meeting.face(self.a["me"], {"show": {**FACE, "name": "Dr Who"}}), {"version": 1})
        self.assertEqual((self.seen(), self.meeting.face(self.b["me"], {"of": self.a["id"]})), (1, {"face": FACE}))
        self.assertEqual(self.meeting.exchange(self.a["me"], SAID)["face"], 1)
        self.meeting.face(self.a["me"], {"show": None})
        self.assertEqual((self.seen(), self.meeting.face(self.b["me"], {"of": self.a["id"]})), (0, {"face": None}))
        self.assertEqual(self.meeting.face(self.a["me"], {"show": FACE}), {"version": 2})  # so that nobody goes on with the old one

    def test_it_is_forgotten_when_you_leave_or_fall_silent(self):
        for go in (lambda: self.meeting.leave(self.a["me"]), lambda: setattr(self, "now", self.now + together.GONE + 1)):
            self.meeting.face(self.a["me"], {"show": FACE})
            go()
            self.meeting.exchange(None, SAID)
            self.assertNotIn(FACE["picture"], json.dumps(self.meeting.known))
            self.a = self.meeting.exchange(self.a["me"], SAID)
            self.assertEqual(self.a["face"], 0)

    def test_only_those_who_are_here_can_ask_or_show(self):
        for me in (None, "guess", self.a["id"], []):
            with self.subTest(me), self.assertRaises(ValueError):
                self.meeting.face(me, {"of": self.a["id"]})

    def test_anything_odd_is_refused(self):
        for bad in ({"skin": "red"}, {"hair": "mohican"}, {"hair": []}, {"picture": "https://example.com/a.jpg"}, {"picture": "/9j/" + "A" * 120_000}, {"picture": "/9j/<script>"}, {"old": 2}, {"old": -1}, {"old": True}, {"old": float("nan")},
                    {"shape": {"front": [[1, 2]] * 29, "side": None}}, {"shape": {"front": None, "side": None}}, {"shape": {"front": [[1, 2.5]] * 30, "side": None}}, {"shape": {"front": [[1, 2]] * 30, "side": [[1, "x"]] * 14}}):
            with self.subTest(str(bad)[:50]), self.assertRaises((ValueError, TypeError, KeyError)):
                together.face_of({**FACE, **bad})


class Keeping(unittest.TestCase):
    def test_the_key_lasts_until_a_new_one_is_asked_for(self):
        with tempfile.TemporaryDirectory() as room:
            file = Path(room) / "deep" / "meeting.key"
            first = together.kept_key(file)
            self.assertEqual(file.stat().st_mode & 0o077, 0)
            self.assertEqual(together.kept_key(file), first)
            self.assertNotEqual(together.kept_key(file, new=True), first)
            file.write_text("spoilt")
            self.assertRegex(together.kept_key(file), r"^[\w-]{24}$")


class Joining(unittest.TestCase):
    """Who gets in, over the wire."""

    def setUp(self):
        self.server = together.hold(port=0)
        self.key = self.server.RequestHandlerClass.meeting.key
        threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def send(self, method="POST", path="/meeting", body=None, **headers):
        link = http.client.HTTPConnection("127.0.0.1", self.server.server_address[1], timeout=5)
        self.addCleanup(link.close)
        sent = {"Origin": CITY, "Authorization": f"Bearer {self.key}", **headers}
        link.request(method, path, body if isinstance(body, bytes) else json.dumps(body or {"me": None, "said": SAID}), {k: v for k, v in sent.items() if v})
        return link.getresponse()

    def test_the_invited_get_in(self):
        said = self.send()
        self.assertEqual((said.status, said.getheader("Access-Control-Allow-Origin")), (200, CITY))
        self.assertEqual(json.loads(said.read())["id"], 1)

    def test_others_do_not(self):
        for headers in ({"Authorization": None}, {"Authorization": "Bearer guess"}, {"Authorization": "Bearer \xe9"}, {"Origin": None}, {"Origin": "https://example.com"}, {"Origin": "http://localhost.example.com"}):
            with self.subTest(headers):
                self.assertEqual(self.send(**headers).status, 403)
        self.assertEqual(self.send("OPTIONS", Origin="https://example.com").status, 403)

    def test_there_is_nothing_else_to_ask_for(self):
        for path in ("/", "/serve.py", "/data/cities.json", "/meeting"):
            with self.subTest(path):
                self.assertEqual(self.send("GET", path).status, 501)
        for path in ("/ask", "/plan", "/pulls"):
            with self.subTest(path):
                self.assertEqual(self.send(path=path).status, 400)

    def test_nonsense_and_long_messages_are_refused_and_the_meeting_goes_on(self):
        for body in (b"{", b"[]", b'{"said": 1}', b'{"said": {}}', b"[" * 1500, b" " * 5000):
            with self.subTest(body[:10]):
                self.assertEqual(self.send(body=body).status, 400)
        self.assertEqual(self.send().status, 200)

    def test_a_face_has_a_way_in_of_its_own_with_more_room(self):
        me, face = json.loads(self.send().read())["me"], {**FACE, "picture": "/9j/" + "A" * 60_000}
        self.assertEqual(self.send(body={"me": me, "do": {"say": "x" * 9000, "room": 0}}).status, 400)
        self.assertEqual(json.loads(self.send(path="/face", body={"me": me, "show": face}).read()), {"version": 1})
        self.assertEqual(json.loads(self.send(path="/face", body={"me": me, "of": 1}).read()), {"face": face})
        for body in ({"me": None, "show": face}, {"me": me}, {"me": me, "show": {}}, b" " * 200_000):
            with self.subTest(str(body)[:20]):
                self.assertEqual(self.send(path="/face", body=body).status, 400)
        self.assertEqual(self.send(path="/face", body={"me": me, "of": 1}, Authorization="Bearer guess").status, 403)

    def test_only_this_computer_can_reach_it_unless_told_otherwise(self):
        self.assertEqual(self.server.server_address[0], "127.0.0.1")


if __name__ == "__main__":
    unittest.main()
