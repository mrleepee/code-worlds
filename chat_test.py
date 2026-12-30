import json
import unittest

import chat


class Talking(unittest.TestCase):
    """Who hears what."""

    def setUp(self):
        self.now = 0
        self.rooms = chat.Rooms(clock=lambda: self.now)

    def heard(self, person, since=0):
        return [line["text"] for line in self.rooms.news(person, since)["lines"]]

    def test_everyone_hears_what_is_said_to_everyone_and_only_once(self):
        self.rooms.say(1, chat.EVERYONE, "Hello")
        last = self.rooms.news(2, 0)["lines"][-1]
        self.assertEqual((last["by"], last["text"]), (1, "Hello"))
        self.assertEqual(self.heard(2, last["n"]), [])

    def test_a_private_room_is_only_for_those_in_it(self):
        room = self.rooms.open(1, "", [2], False)
        self.rooms.say(2, room, "Between us")
        self.assertEqual([self.heard(p) for p in (1, 2, 3)], [["Between us"], ["Between us"], []])
        self.assertNotIn(room, [r["id"] for r in self.rooms.news(3, 0)["rooms"]])
        for act in (lambda: self.rooms.say(3, room, "Hi"), lambda: self.rooms.join(3, room), lambda: self.rooms.quit(3, room)):
            self.assertRaises(ValueError, act)

    def test_the_same_two_people_have_one_room_whoever_opens_it(self):
        self.assertEqual(self.rooms.open(1, "", [2], False), self.rooms.open(2, "", [1], False))
        self.assertNotEqual(self.rooms.open(1, "", [2, 3], False), self.rooms.open(1, "", [2], False))

    def test_an_open_room_can_be_seen_joined_and_left(self):
        room = self.rooms.open(1, "ideas", [], True)
        self.rooms.say(1, room, "First")
        self.assertEqual([(r["name"], r["in"]) for r in self.rooms.news(2, 0)["rooms"]], [("", True), ("ideas", False)])
        self.assertEqual(self.heard(2), [])
        self.rooms.join(2, room)
        self.assertEqual(self.heard(2), ["First"])
        self.rooms.quit(2, room)
        self.rooms.quit(1, room)
        self.assertEqual(len(self.rooms.news(1, 0)["rooms"]), 1)
        self.assertRaises(ValueError, self.rooms.quit, 1, chat.EVERYONE)

    def test_a_room_number_is_never_used_twice(self):
        first = self.rooms.open(1, "", [2], False)
        self.rooms.quit(1, first)
        self.rooms.quit(2, first)
        self.assertNotEqual(self.rooms.open(1, "", [3], False), first)

    def test_nonsense_is_refused(self):
        for bad in ("", "  \n", "x" * (chat.LONGEST + 1), None, 3, ["Hi"]):
            self.assertRaises(ValueError, self.rooms.say, 1, chat.EVERYONE, bad)
        for room in (9, True, None, "0", [0]):
            self.assertRaises(ValueError, self.rooms.say, 1, room, "Hi")
        for args in (("", [], False), ("", [2], True), ("x" * 41, [2], False), ("a", "2", False), ("a", [True], False), ("a", [2], 1), ("a", list(range(1, 60)), False)):
            self.assertRaises(ValueError, self.rooms.open, 1, *args)

    def test_a_text_keeps_its_lines_and_loses_what_cannot_be_read(self):
        self.rooms.say(1, chat.EVERYONE, "One\r\ntwo\x00\x1b[31m \u202e")
        self.assertEqual(self.heard(2), ["One\ntwo  [31m"])

    def test_nobody_can_flood_a_room(self):
        for _ in range(chat.PACE[0]):
            self.rooms.say(1, chat.EVERYONE, "Again")
        self.assertRaises(ValueError, self.rooms.say, 1, chat.EVERYONE, "Again")
        self.rooms.say(2, chat.EVERYONE, "Someone else still can")
        self.now = chat.PACE[1] + 1
        for n in range(chat.KEEP * 2):
            self.now += 1
            self.rooms.say(1, chat.EVERYONE, str(n))
        self.assertEqual(len(self.heard(2)), chat.KEEP)

    def test_there_is_an_end_to_the_rooms(self):
        for n in range(chat.MOST_ROOMS):
            self.rooms.open(1, f"room {n}", [], True)
        self.assertRaises(ValueError, self.rooms.open, 1, "one more", [], True, {1})
        first, second = list(self.rooms.rooms)[1:3]
        self.rooms.say(1, first, "Still of use")
        self.rooms.open(2, "one more", [], True, {2})  # person 1 has left, and the second room was quiet longest
        self.assertIn(first, self.rooms.rooms)
        self.assertNotIn(second, self.rooms.rooms)
        json.dumps(self.rooms.news(1, 0))


if __name__ == "__main__":
    unittest.main()
