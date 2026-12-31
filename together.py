"""A meeting: lets people who each have the city open on their own computer see each other in it.

    python3 together.py                                     for windows on this computer
    python3 together.py --host 0.0.0.0 --at http://<name of this computer>:8768      for others on the same network

It prints an invitation. Whoever has joined with it once is there each time they open the city. The invitation stays the same when this program is started
again, and --new-key makes the old one worthless. serve.py holds a meeting of its own for the windows on this computer, which need no invitation.

A meeting passes on names, whereabouts and what people write to each other in chat.py. It has no files, can't start Claude and doesn't know serve.py.
Every message about whereabouts is taken apart, and only the numbers and short words listed in cleaned() go on to the others. Buildings are told apart by a scrambled number that each page works out from its own
city, so no name of a file reaches the meeting. Nothing is written down.
Whoever wants to can show the others their own face. face_of() lists what that consists of, and it is forgotten when they leave.
What is said to it isn't encrypted. Between networks, put it behind an https address and give that address with --at.
"""
import argparse
import http.server
import json
import math
import os
import re
import secrets
import threading
import time
from pathlib import Path

import chat

PORT = 8768
KEPT = Path(__file__).resolve().parent / "data" / ".code-worlds" / "meeting.key"  # serve.py never serves a folder of that name, and git ignores data/
MOST = 24        # people in one meeting
LARGEST = 8000   # bytes in one message, enough for the longest text in any script
LARGEST_FACE = 120_000  # the same for someone's own face, which has a small picture in it
REMEMBERED = 1000  # people the meeting knows again when they come back
GONE = 12        # seconds without a word before someone has left
ASLEEP = 180     # the same for a window that is hidden, which browsers slow down
VIEW = re.compile(r"|pr-\d{1,6}|merge-[0-9a-f]{12}|plan|time|change")
WORLD = re.compile(r"|[a-z]{1,12}")  # what the code is shown as: "" for the city
PAGE = re.compile(r"http://(localhost|127\.0\.0\.1)(:\d{1,5})?")


def number(value, most: float) -> float:
    if type(value) not in (int, float) or not math.isfinite(value) or abs(value) > most:
        raise ValueError
    return round(value, 3)


def name_of(value) -> str:
    if not isinstance(value, str):
        raise ValueError
    name = " ".join("".join(c if c.isprintable() else " " for c in value).split())[:30].strip()
    if not name:
        raise ValueError
    return name


COLOUR = re.compile(r"#[0-9a-f]{6}")
HAIR, BEARD = ("none", "crop", "short", "swept", "curls", "bob", "long", "bun"), ("none", "moustache", "beard")  # as in likeness.js
MARKS = {"front": 30, "side": 14}  # how many places on the head a face is told by


def face_of(value: dict) -> dict:
    """Someone's own face, for those they show it to: where 44 places on the head are, some colours and choices, and a small JPEG of the skin. Anything else is refused."""
    def places(view):
        if (marks := value["shape"][view]) is None and view == "side":
            return None
        if not isinstance(marks, list) or len(marks) != MARKS[view] or not all(isinstance(p, list) and len(p) == 2 and all(type(v) is int and abs(v) < 20000 for v in p) for p in marks):
            raise ValueError
        return marks
    if not all(isinstance(value[k], str) and COLOUR.fullmatch(value[k]) for k in ("skin", "tint", "iris")) or value["hair"] not in HAIR or value["beard"] not in BEARD:
        raise ValueError
    if not isinstance(value["picture"], str) or len(value["picture"]) > 110_000 or not re.fullmatch(r"/9j/[A-Za-z0-9+/]+=*", value["picture"]):
        raise ValueError
    share = lambda k: number(value[k], 1) if type(value[k]) in (int, float) and value[k] >= 0 else number(None, 1)
    return {"shape": {view: places(view) for view in MARKS}, **{k: value[k] for k in ("skin", "tint", "iris", "hair", "beard", "picture")}, "female": share("female"), "old": share("old"), "glasses": value.get("glasses") is True}


def cleaned(said: dict) -> dict:
    """All that the others are told about someone. Anything else in a message is dropped, and a message with something odd in it is refused."""
    if not isinstance(said["by"], str) or not re.fullmatch(r"[0-9a-z]{1,12}", said["by"]):       # the building they are near, scrambled
        raise ValueError
    if not isinstance(said["commit"], str) or not re.fullmatch(r"[0-9a-f]{0,40}", said["commit"]):
        raise ValueError
    if not isinstance(said["view"], str) or not VIEW.fullmatch(said["view"]):
        raise ValueError
    world = said.get("world", "")
    if not isinstance(world, str) or not WORLD.fullmatch(world):
        raise ValueError
    where = lambda at: [number(v, most) for v, most in zip(at, (5000, 500, 5000, 100), strict=True)]  # east, up, south of that building, and the way they face
    claude = said.get("claude")
    return {"name": name_of(said["name"]), "commit": said["commit"], "view": said["view"], "world": world, "by": said["by"], "t": number(said["t"], 1e13), "at": where(said["at"]),
            "flying": said.get("flying") is True, "asleep": said.get("asleep") is True, "away": said.get("away") is True, "claude": where(claude) if claude is not None else None, "thinking": said.get("thinking") is True}


class Full(Exception):
    pass


class Meeting:
    """Who is there. Each person has a secret of their own, so that nobody can speak for someone else."""

    def __init__(self, clock=time.monotonic, key: str | None = None):
        self.key, self.clock, self.people, self.count, self.lock = key or secrets.token_urlsafe(18), clock, {}, 0, threading.Lock()
        self.known, self.rooms = {}, chat.Rooms()  # everyone who has been here, by their secret

    def exchange(self, me, said: dict, since=0) -> dict:
        """Take in how someone is, and tell them about the others and what was said since."""
        news = cleaned(said)
        if type(since) is not int:
            raise ValueError
        with self.lock:
            now = self.clock()
            for secret, p in list(self.people.items()):
                if now - p["heard"] >= (ASLEEP if p["news"]["asleep"] else GONE):
                    self.forget(secret)
            if not isinstance(me, str) or me not in self.people:
                if len(self.people) >= MOST:
                    raise Full
                if not isinstance(me, str) or me not in self.known:
                    self.count += 1
                    me = secrets.token_urlsafe(18)
                    self.known[me] = {"id": self.count}
                    for old in [secret for secret in self.known if secret not in self.people and secret != me][:max(0, len(self.known) - REMEMBERED)]:
                        del self.known[old]
                self.people[me] = self.known[me]
            self.people[me].update(news=news, heard=now)
            id_ = self.people[me]["id"]
            told = {"me": me, "id": id_, "face": self.people[me].get("version", 0) if "face" in self.people[me] else 0, "others": [{"id": p["id"], **p["news"], "face": p["version"] if "face" in p else 0} for secret, p in self.people.items() if secret != me]}
            names = {p["id"]: p["news"]["name"] for p in self.known.values() if "news" in p}
        told.update(self.rooms.news(id_, since))
        about = {line["by"] for line in told["lines"]} | {member for room in told["rooms"] for member in room["members"]}
        return {**told, "names": {str(n): names[n] for n in about if n in names}}

    def act(self, me, wish: dict) -> dict:
        """Say something, or open, join or leave a room. Only for someone who is here."""
        with self.lock:
            if not isinstance(me, str) or me not in self.people:
                raise ValueError
            person, known, here = self.people[me]["id"], {p["id"] for p in self.known.values()}, {p["id"] for p in self.people.values()}
        match wish:
            case {"say": text, "room": room}:
                self.rooms.say(person, room, text)
            case {"open": name, "with": others, "public": public}:
                if not isinstance(others, list) or not all(other in known for other in others):
                    raise ValueError
                return {"room": self.rooms.open(person, name, others, public, here)}
            case {"join": room}:
                self.rooms.join(person, room)
            case {"quit": room}:
                self.rooms.quit(person, room)
            case _:
                raise ValueError
        return {}

    def face(self, me, wish: dict) -> dict:
        """Show the others your face, or no longer, or get the face of somebody who shows theirs. Only for someone who is here."""
        with self.lock:
            if not isinstance(me, str) or me not in self.people:
                raise ValueError
            person = self.people[me]
            match wish:
                case {"show": None}:
                    person.pop("face", None)
                    return {"version": 0}
                case {"show": face}:
                    person.update(face=face_of(face), version=person.get("version", 0) + 1)
                    return {"version": person["version"]}
                case {"of": id_}:
                    return {"face": next((p.get("face") for p in self.people.values() if p["id"] == id_), None)}
        raise ValueError

    def forget(self, secret: str) -> None:
        """Someone has gone. Their number and name are known when they come back, but not their face."""
        if person := self.people.pop(secret, None):
            person.pop("face", None)

    def leave(self, me) -> None:
        with self.lock:
            if isinstance(me, str):
                self.forget(me)


class Door(http.server.BaseHTTPRequestHandler):
    """The only way in. It answers one kind of request, and only with who is there."""
    meeting: Meeting
    protocol_version = "HTTP/1.1"  # the line stays open between messages
    timeout = 30

    def log_message(self, *args):
        pass

    def page(self) -> str | None:
        """Cities are only ever opened from the visitor's own computer, so no other page has business here."""
        origin = self.headers.get("Origin") or ""
        return origin if PAGE.fullmatch(origin) else None

    def answer(self, status: int, body: dict | None = None) -> None:
        text = json.dumps(body).encode() if body is not None else b""
        self.send_response(status)
        if origin := self.page():
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
            self.send_header("Access-Control-Allow-Methods", "POST")
            self.send_header("Access-Control-Max-Age", "7200")
        self.send_header("Vary", "Origin")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(text)))
        if status >= 400:
            self.close_connection = True  # what is left of the message has not been read
            self.send_header("Connection", "close")
        if text:
            self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(text)

    def do_OPTIONS(self):
        self.answer(204 if self.page() else 403)

    def do_POST(self):
        given = (self.headers.get("Authorization") or "").encode("latin-1", "replace")
        if not self.page() or not secrets.compare_digest(given, f"Bearer {self.meeting.key}".encode()):
            return self.answer(403, {"text": "This invitation isn't for a meeting that is going on here."})
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size <= {"/meeting": LARGEST, "/face": LARGEST_FACE}.get(self.path, 0):
                raise ValueError
            asked = json.loads(self.rfile.read(size))
            if self.path == "/face":
                return self.answer(200, self.meeting.face(asked.get("me"), asked))
            if asked.get("leave") is True:
                self.meeting.leave(asked.get("me"))
                return self.answer(200, {})
            if "do" in asked:
                return self.answer(200, self.meeting.act(asked.get("me"), asked["do"]))
            self.answer(200, self.meeting.exchange(asked.get("me"), asked["said"], asked.get("since", 0)))
        except (ValueError, KeyError, TypeError, AttributeError, OverflowError, RecursionError):
            self.answer(400, {"text": "The meeting didn't understand that. Is everyone's copy of Code Worlds up to date?"})
        except Full:
            self.answer(503, {"text": f"The meeting is full. There is room for {MOST}."})


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, *args):
        pass  # someone's connection broke, and their page tries again


def hold(host: str = "127.0.0.1", port: int = PORT, key: str | None = None) -> Server:
    """A server with a new meeting in it, not yet running."""
    return Server((host, port), type("Door", (Door,), {"meeting": Meeting(key=key)}))


def kept_key(file: Path = KEPT, new: bool = False) -> str:
    """The key of the last meeting, so that the others needn't be invited again."""
    if not new and file.exists():
        key = file.read_text(encoding="utf-8").strip()
        if re.fullmatch(r"[\w-]{24}", key):
            return key
    file.parent.mkdir(parents=True, exist_ok=True)
    file.unlink(missing_ok=True)
    key = secrets.token_urlsafe(18)
    with open(os.open(file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8") as to:  # for this user's eyes only
        to.write(key)
    return key


def here() -> str:
    """Start a meeting that only this computer can reach, and return its invitation."""
    try:
        server = hold()
    except OSError:  # that port is taken
        server = hold(port=0)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{server.server_address[1]}/{server.RequestHandlerClass.meeting.key}"


def main() -> None:
    options = argparse.ArgumentParser(description="Let people with the city open see each other in it.")
    options.add_argument("--host", default="127.0.0.1", help="the address to listen on. By default only this computer can join")
    options.add_argument("--port", type=int, default=PORT)
    options.add_argument("--at", help="the address where the others find it, such as https://meet.example.com")
    options.add_argument("--new-key", action="store_true", help="make a new invitation. Whoever has the old one can no longer join")
    chosen = options.parse_args()
    if chosen.at and not re.fullmatch(r"https?://[^/\s#?]+/?", chosen.at):
        options.error("--at takes an address such as http://my-computer:8768, with nothing after it")
    server = hold(chosen.host, chosen.port, kept_key(new=chosen.new_key))
    at = (chosen.at or f"http://127.0.0.1:{chosen.port}").rstrip("/")
    print(f"In the city, press People, then Meet people on other computers, and give this invitation:\n  {at}/{server.RequestHandlerClass.meeting.key}\nThe meeting ends when this program stops.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
