"""What people in a meeting say to each other, in rooms. together.py holds the meeting and decides who someone is.

There is a room for everyone. Anyone can open another: one with a name, which all can see and join, or a private one for the people chosen for it.
Everything is kept in memory for as long as the meeting runs, and nothing is written down.
Rooms, members and numbered messages are also what a Matrix server has, so this could be replaced by one without changing what the page shows.
"""
import threading
import time
from collections import deque

EVERYONE = 0
LONGEST = 1500       # letters in a message
KEEP = 200           # messages in a room
MOST_ROOMS = 200
PACE = (20, 10)      # so many messages in so many seconds from one person


def words(value, most: int = LONGEST) -> str:
    """A text without anything that isn't meant to be read. Lines are kept."""
    if not isinstance(value, str):
        raise ValueError
    text = "\n".join("".join(c if c.isprintable() else " " for c in line).rstrip() for line in value.splitlines()).strip()
    if not text or len(text) > most:
        raise ValueError
    return text


class Rooms:
    def __init__(self, clock=time.time):
        self.clock, self.lock, self.count, self.said = clock, threading.Lock(), 0, {}
        self.latest = EVERYONE  # numbers are never used twice, or a page could take a new room for one it was in
        self.rooms = {EVERYONE: {"name": "", "open": True, "members": None, "lines": deque(maxlen=KEEP)}}  # no members: everybody

    def room(self, person: int, id_) -> dict:
        """A room that someone is in."""
        room = self.rooms.get(id_) if type(id_) is int else None
        if not room or not self.within(person, room):
            raise ValueError
        return room

    @staticmethod
    def within(person: int, room: dict) -> bool:
        return room["members"] is None or person in room["members"]

    def say(self, person: int, id_, text) -> None:
        with self.lock:
            room, text, now = self.room(person, id_), words(text), self.clock()
            recent = self.said.setdefault(person, deque(maxlen=PACE[0]))
            if len(recent) == PACE[0] and now - recent[0] < PACE[1]:
                raise ValueError
            recent.append(now)
            self.count += 1
            room["lines"].append({"n": self.count, "room": id_, "by": person, "text": text, "on": round(now)})

    def open(self, person: int, name, others, public, here=frozenset()) -> int:
        """Open a room and return its number. The same people without a name for it get the room they already have.
        When there are too many, the one that has been quiet longest goes, of those with nobody in it who is `here`."""
        if not isinstance(others, list) or len(others) > 50 or not all(type(o) is int and o > 0 for o in others) or type(public) is not bool:
            raise ValueError
        name = " ".join(words(name, 40).split()) if name else ""
        members = {person, *others}
        if (public and not name) or (not public and len(members) < 2):
            raise ValueError
        with self.lock:
            for id_, room in self.rooms.items():
                if room["open"] == public and id_ != EVERYONE and (room["name"].casefold() == name.casefold() if public else not name and not room["name"] and room["members"] == members):
                    room["members"] |= members if public else set()
                    return id_
            if len(self.rooms) > MOST_ROOMS:
                empty = [n for n, room in self.rooms.items() if n != EVERYONE and not room["members"] & here]
                if not empty:
                    raise ValueError
                del self.rooms[min(empty, key=lambda n: (self.rooms[n]["lines"][-1]["n"] if self.rooms[n]["lines"] else 0, n))]
            id_ = self.latest = self.latest + 1
            self.rooms[id_] = {"name": name, "open": public, "members": members, "lines": deque(maxlen=KEEP)}
            return id_

    def join(self, person: int, id_) -> None:
        with self.lock:
            room = self.rooms.get(id_) if type(id_) is int else None
            if not room or not room["open"]:
                raise ValueError
            if room["members"] is not None:
                room["members"].add(person)

    def quit(self, person: int, id_) -> None:
        with self.lock:
            room = self.room(person, id_)
            if room["members"] is None:
                raise ValueError
            room["members"].discard(person)
            if not room["members"]:
                del self.rooms[id_]

    def news(self, person: int, since: int) -> dict:
        """The rooms that someone may know of, and what was said after message number `since` in those they are in."""
        with self.lock:
            mine = [room for room in self.rooms.values() if self.within(person, room)]
            return {"rooms": [{"id": id_, "name": room["name"], "open": room["open"], "in": self.within(person, room), "members": sorted(room["members"] or [])} for id_, room in self.rooms.items() if room["open"] or self.within(person, room)],
                    "lines": sorted((line for room in mine for line in room["lines"] if line["n"] > since), key=lambda line: line["n"])}
