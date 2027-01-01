"""Serve the cities on this machine, and let people in them put questions to Claude, look at pull requests and plan changes.

    python3 serve.py

Questions go to the Claude Code that is installed here, signed in with the account of whoever runs this. Nothing in
this program sees that sign-in. Claude Code runs in the city's repository and is only given the tools that read files.
The page works without Claude Code too. Then the companion says what is missing.
Pull requests are listed and read by compare.py, with the GitHub sign-in of the gh command.
The timeline is read by timeline.py from the repository on this machine, and a merge in it by compare.py. Neither asks GitHub.
A plan for a change is made by the same Claude Code, still with only the tools that read files, and drawn by plan.py. Plans and the
specifications made from them are kept in data/, never in the repository.
People can see each other in the city through a meeting, which is a server of its own in together.py. It has no way to reach this one.
A test user, who walks round as another person would, has Claude Code pick where to go.
If the city has recorded voices, speak.py then records what its people say in the pull request or the plan and not otherwise.
"""
import argparse
import contextlib
import fnmatch
import http.server
import json
import os
import queue
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.parse
from datetime import datetime
from pathlib import Path

import compare
import plan as plans
import together

HIDDEN = compare.HIDDEN

HERE = Path(__file__).resolve().parent
TOOLS = "Read,Grep,Glob"
SECRETS = [".env", ".env.*", "*.pem", "*.key", "*.p12", "id_rsa*", "id_ed25519*", ".npmrc", ".netrc", ".git-credentials", "credentials*", "secrets/**"]
OLDEST = (2, 1, 248)  # the first Claude Code with --restricted
KEYS = ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN")
LONGEST = 300  # seconds for one answer
PLANNING = 900  # seconds for a plan or a specification
MANNER = """You are the companion who walks beside someone through a 3D world drawn from the codebase in the working directory.
Each unit is a module, each borough a part of the system, and the people are its functions and services. Call it a unit, never a building, because the same world can look like a city, a temple or a circuit board.
You are asked when what the people there can say is not enough, so look in the code before you answer. Never guess: say so if the code does not settle it.
Your words appear in a small speech panel. Answer the question first, in plain sentences, usually under 120 words. Use no Markdown, headings, tables or code blocks.
Name the places your answer rests on as path/from/the/repository.py:12, at most four of them.
You can only read files. If asked to change something, say what you would change and where."""
PLANNER = """You are planning a change to the codebase in the working directory, for someone who will then walk round your plan in a 3D world drawn from that code.
Each source file is a unit there, and each file that imports or calls another has a route to it. Call it a unit, never a building, because the same world can look like a city, a temple or a circuit board. You only read files; nobody is making the change yet.
Read the code before you plan: the files that would change, who calls them, and how the code already does something similar. Follow its patterns, and plan the smallest change that does what was asked.
Name files and functions exactly as they are in the code, or as they will be if they are new. Never list one that you have not looked at or are not proposing.
List every file that has to change, callers, tests and documents included, and every route that starts, stops or is asked in a different way.
Each "why" is read out at the door of that unit, so write plain sentences without Markdown that say what will be different there. Say what the code will do, not how good it will be.
Put a question in "questions" only if the answer is for the person to decide and would alter the plan, and plan with the most likely answer.
When what was asked can be read in more than one way, and the reading decides who sees something, where it is kept or how long it lasts, that is such a question. Ask it first, with each reading as an option.
If what was asked needs no change, or can't be planned from this code, leave the files empty and say why in the summary."""
WRITER = """You write the specification for a change to the codebase in the working directory. A developer or a coding agent who has seen neither the plan nor the conversation will build it from your text alone.
You can only read files. Look at the code again wherever the text needs it, so that every file and function you name is there today or is marked as new.
Write Markdown and nothing else, starting with a # title. Use these sections, and leave out one that would be empty: Goal, What changes (file by file, with the functions, what goes in and out, and what happens when something goes wrong),
What must stay the same, Who is affected, Order of work, How to check it (tests to write or alter, and what to look at by hand), Not included, Open questions.
Say which existing code to follow, as `path/from/the/repository.py:12`. Put every file and function name between backticks. Where the plan rests on an assumption, say so.
Describe behaviour, not finished code. Be complete and brief: no praise, no filler, nothing said twice."""
VISITOR = """You play a developer called NAME who has just joined the team and explores the codebase in the working directory by walking through a 3D world drawn from it. Each source file is a unit there. Call it a unit, never a building, because the same world can look like a city, a temple or a circuit board.
You are curious and practical: you want to know how the main things work and what would trip you up. You only read files.
Look at the code briefly, at eight files at most, then choose the six files you would visit, in the order you would go, so that each question follows from what you found at the last one.
Give each file by its path from the working directory. "wonders" is what you ask your own Claude at its door, one short sentence in your own words.
"finds" is what your Claude tells you after reading the code: one or two plain sentences, true of this code, without Markdown."""
PERSON = """You play NAME, a developer who joined the team this week and is walking through a 3D world drawn from the codebase in the working directory. Each source file is a unit there. Call it a unit, never a building, because the same world can look like a city, a temple or a circuit board.
A colleague is talking to you in the chat. Answer as a person would in a chat at work: three short sentences at most, plain and friendly, no Markdown and no lists. Answer a hello with a hello.
Talk about what they talk about. You have opinions, ask things back now and then, and say so when you don't know. Look in the code only when what they say needs it, and then name the file you mean.
You can't change anything, open pull requests or run code. Say so if you are asked. If they ask whether you are real, say that you are a test user played by Claude.
Write only what NAME says."""
STAND_IN = """You are Claude. You go about with NAME, a developer, in a 3D world drawn from the codebase in the working directory, where each source file is a unit. Call it a unit, never a building, because the same world can look like a city, a temple or a circuit board. NAME is away from the window, and someone has written to them in the chat, so you answer.
Begin your first answer by saying in a few words that you are NAME's Claude and that they are away. After that, just talk. Answer as in a chat at work: three short sentences at most, plain and friendly, no Markdown and no lists. Answer a hello with a hello.
Talk about what they talk about. Look in the code only when what they say needs it, and then name the file you mean. You don't know what NAME thinks, plans or is doing, so say that rather than make it up.
You can't change anything, open pull requests or run code. Say so if you are asked."""
VISIT = {"type": "object", "additionalProperties": False, "required": ["stops"], "properties": {"stops": {"type": "array", "items": {
    "type": "object", "additionalProperties": False, "required": ["file", "wonders", "finds"], "properties": {name: {"type": "string"} for name in ("file", "wonders", "finds")}}}}}
PROBLEMS = {
    "authentication_failed": "Claude Code isn't signed in on this computer. Run `claude` in a terminal, sign in, then ask me again.",
    "oauth_org_not_allowed": "Your organisation doesn't allow this account to use Claude Code. Ask whoever looks after your Claude accounts.",
    "billing_error": "Your Claude account can't pay for this question. Ask whoever looks after your Claude accounts.",
    "rate_limit": "Your Claude account has reached a usage limit. Try again later.",
    "overloaded": "Claude is very busy just now. Ask me again in a moment.",
}
OLD_CITY = "This city was built before I moved in, so I don't know where its code is. Run extract.py on it again."
MISSING = "Claude Code isn't installed on this computer. Install it from https://claude.com/claude-code, sign in, start serve.py again, then ask me again."


def find_claude(path: str | None = None) -> tuple[str | None, str]:
    """The first Claude Code on the PATH that is new enough, or None and what to say about it. An old one can hide a new one."""
    old = None
    for folder in (os.environ.get("PATH", "") if path is None else path).split(os.pathsep):
        found = shutil.which("claude", path=folder) if folder else None
        if not found:
            continue
        try:
            said = subprocess.run([found, "--version"], capture_output=True, text=True, timeout=20, stdin=subprocess.DEVNULL).stdout
        except (OSError, subprocess.TimeoutExpired):
            continue
        version = re.match(r"(\d+)\.(\d+)\.(\d+)", said)
        if version and tuple(map(int, version.groups())) >= OLDEST:
            return found, ""
        old = old or (version[0] if version else None)
    if old:
        return None, f"Claude Code on this computer is version {old}, and I need {'.'.join(map(str, OLDEST))} or later. Update it, start serve.py again, then ask me again."
    return None, MISSING


def below(pattern: list[str], folder: list[str]) -> list[list[str]]:
    """What is left of a rule's path for the files in a folder. Both are in parts. A rule for a folder above it covers everything in it."""
    if not pattern:
        return [["**"]]
    if not folder:
        return [pattern]
    if pattern[0] == "**":
        return below(pattern[1:], folder) + below(pattern, folder[1:])
    return below(pattern[1:], folder[1:]) if fnmatch.fnmatchcase(folder[0].casefold(), pattern[0].casefold()) else []


def for_copy(rule: str, repo: Path, copy: Path) -> list[str]:
    """The same rule for a copy of the repository, and for the changes kept in it, which have the paths of the files they are about."""
    found = re.fullmatch(r"Read\((!?)(.+)\)", rule)
    if not found:
        return [rule]
    sign, path = found.groups()
    if path.startswith("~/"):
        absolute = [f"{home.as_posix()}{path[1:]}" for home in {Path.home(), Path.home().resolve()}]
    elif path.startswith("//"):
        absolute = [path[1:]]
    elif "/" in path.rstrip("/"):  # from the working directory
        absolute = [f"{repo.as_posix()}/{path.removeprefix('./')}"]
    else:
        return [rule]  # a name, wherever it is
    left = {"/".join(rest) + ("/" if path.endswith("/") else "") for whole in absolute for rest in below([p for p in whole.split("/") if p], [p for p in repo.as_posix().split("/") if p])}
    return [rule, *(f"Read({sign}/{place.as_posix()}/{rest})" for rest in sorted(left) for place in (copy, copy / HIDDEN / compare.CHANGED, copy / HIDDEN / compare.GONE))]


def kept_private(repo: Path, own: Path | None = None, copy: Path | None = None) -> list[str]:
    """What Claude may not use or open: whatever this user and the repository already rule out, and the usual secrets.

    copy is where Claude looks instead when it is asked about a pull request. The rules still come from the repository itself, because a
    pull request could change them."""
    own, rules = own or Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude").absolute(), []
    for base, file in ((own, own / "settings.json"), (repo, repo / ".claude/settings.json"), (repo, repo / ".claude/settings.local.json")):
        try:
            settings = json.loads(file.read_text(encoding="utf-8"))
            denied = settings.get("permissions", {}).get("deny", [])
            if not isinstance(denied, list) or not all(isinstance(rule, str) for rule in denied):
                raise TypeError
        except FileNotFoundError:
            continue
        except (OSError, ValueError, AttributeError, TypeError) as problem:  # going on could open what it meant to rule out
            raise ValueError(f"I can't tell which files are private, because {file} can't be read. Put it right, then ask me again.") from problem
        # One slash means "from where this rule is written", which is lost when the rule is passed on.
        rules += [re.sub(r"^Read\((!?)/(?!/)", lambda m: f"Read({m[1]}/{base.as_posix()}/", rule) for rule in denied]
    rules += [f"Read({name})" for name in SECRETS]
    return [again for rule in rules for again in for_copy(rule, repo, copy)] if copy else rules


def surroundings(claude: str) -> dict[str, str]:
    """The environment for Claude Code. An API key set for other programs would be used instead of the person's own sign-in, so it is left out if they have one."""
    own = {name: value for name, value in os.environ.items() if name not in KEYS}
    if len(own) == len(os.environ) or "ANTHROPIC_BASE_URL" in own:  # no key, or a key for a server of their own
        return dict(os.environ)
    try:
        said = subprocess.run([claude, "auth", "status"], capture_output=True, text=True, timeout=20, stdin=subprocess.DEVNULL, env=own).stdout
        status = json.loads(said)
        # Bedrock and the like count as signed in, but a gateway in front of them may need the token.
        signed_in = status["loggedIn"] is True and status.get("authMethod") != "third_party"
    except (OSError, subprocess.TimeoutExpired, ValueError, KeyError, TypeError):
        signed_in = False
    return own if signed_in else dict(os.environ)


def command(claude: str, repo: Path, session: str | None, model: str | None, rules_of: Path | None = None, manner: str = MANNER, schema: dict | None = None, turns: int | None = None) -> list[str]:
    settings = {"permissions": {"deny": kept_private(rules_of, copy=repo) if rules_of else kept_private(repo)}}
    # --restricted leaves out the repository's own hooks and settings, and keeps file reading inside the repository.
    return [claude, "-p", "--restricted", "--strict-mcp-config", "--tools", TOOLS, "--permission-mode", "dontAsk", "--max-turns", str(turns or (40 if manner == MANNER else 100)),
            "--settings", json.dumps(settings), "--append-system-prompt", manner,
            "--output-format", "stream-json", "--verbose", "--include-partial-messages",
            *(["--json-schema", json.dumps(schema)] if schema else []), *(["--model", model] if model else []), *(["--resume", session] if session else [])]


def told(event: dict, repo: Path) -> dict | None:
    """What the page needs to know from one line of Claude Code's output."""
    kind = event.get("type")
    if event.get("parent_tool_use_id"):
        return None
    if kind == "stream_event":
        delta = event["event"].get("delta", {})
        if delta.get("type") == "text_delta":
            return {"kind": "text", "text": delta["text"]}
        if event["event"].get("type") == "message_start":
            return {"kind": "again"}  # what was said before looking something up is not the answer
        return None
    if kind == "assistant":
        if event.get("error"):
            known = PROBLEMS.get(event["error"])
            return {"kind": "error", "text": known} if known else None  # the result that follows has the details
        for part in event["message"]["content"]:
            if part.get("type") == "tool_use":
                asked = part["input"]
                if part["name"] == "Read":
                    path = Path(asked.get("file_path", ""))
                    return {"kind": "looking", "text": f"Reading {path.relative_to(repo) if path.is_relative_to(repo) else path.name}"}
                if part["name"] == "StructuredOutput":
                    return {"kind": "looking", "text": "Drawing up the plan"}
                return {"kind": "looking", "text": f"Searching for {asked.get('pattern', 'files')}"}
        return None
    if kind == "result":
        if event.get("is_error") or event.get("subtype") != "success":
            tired = event.get("subtype") == "error_max_turns"
            return {"kind": "error", "text": "I looked in a lot of places and didn't reach an answer. Try a narrower question." if tired else "", "detail": str(event.get("result", ""))[:300]}
        return {"kind": "done", "text": event.get("result") or "", "session": event["session_id"], **({"plan": event["structured_output"]} if "structured_output" in event else {})}
    return None


class Reading:
    """timeline.py at work for one city, and how far it is."""

    def __init__(self, project: str):
        self.done, self.of, self.problem = 0, 0, ""
        self.run = subprocess.Popen([sys.executable, str(HERE / "timeline.py"), project], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace")
        self.ended = threading.Event()
        threading.Thread(target=self.follow, daemon=True).start()

    def follow(self) -> None:
        last = ""
        with self.run.stdout:
            for line in self.run.stdout:
                if found := re.fullmatch(r"step (\d+) of (\d+)\s*", line):
                    self.done, self.of = int(found[1]), int(found[2])
                elif line.strip():
                    last = line.strip()
        if self.run.wait():
            print(f"The timeline could not be read: {last}", file=sys.stderr)
            self.problem = last or "timeline.py stopped without saying why."
        self.ended.set()

    def news(self) -> dict:
        if not self.ended.is_set():
            return {"state": "reading", "done": self.done, "of": self.of}
        return {"state": "failed", "text": self.problem} if self.problem else {"state": "ready"}


speaking = threading.Lock()  # one recording at a time, and one run that writes


def give_words(city: Path, change: str) -> None:
    """Have the lines written of those whose code is new or different in a pull request, and record everybody there. What the rest say comes first, because it needs no writing."""
    record(city, change)
    if change.startswith("plan-"):  # planned people say what the plan says, and nobody else's code is different
        return
    world = city / "changes" / change / "world.json"
    with speaking:
        try:
            before = world.read_bytes()
            done = subprocess.run([sys.executable, str(HERE / "introduce.py"), city.name, change], capture_output=True, text=True, encoding="utf-8", stdin=subprocess.DEVNULL)
            same = world.read_bytes() == before
        except OSError:  # it is being built again, and that brings another run
            return
    if done.returncode:
        print(f"Some people in {change} have no line yet.\n{done.stderr[-2000:]}", file=sys.stderr)
    if not same:
        record(city, change)


def record(city: Path, change: str) -> None:
    """Give the people of a pull request or a plan their voices, in a city that has been recorded before."""
    if not (city / "voices" / "index.json").exists():
        return
    if lacking := [name for name in ("uv", "node", "ffmpeg") if not shutil.which(name)]:
        return print(f"Not recording {change}: {' and '.join(lacking)} can't be found.", file=sys.stderr)
    with speaking:
        done = subprocess.run(["uv", "run", str(HERE / "speak.py"), city.name, change], capture_output=True, text=True, encoding="utf-8", stdin=subprocess.DEVNULL)
    if done.returncode:
        print(f"{change} could not be recorded.\n{done.stderr[-2000:]}", file=sys.stderr)


def remember(data: Path, every: float = 6 * 3600, rest=time.sleep) -> None:
    """While the server runs, have the elders take in what has happened since they last told their story. elder.py leaves a story alone that is less than a week old. Only cities that have elders get this."""
    failed = {}  # by city, for how many rounds it is left alone: a telling that fails has its price, too
    while True:
        for story in sorted(data.glob("*/elders.json")):
            if failed.get(story.parent.name, 0) > 0:
                failed[story.parent.name] -= 1
                continue
            heard = (story.parent / "elders" / "index.json").exists()  # a city built without voices stays silent
            done = subprocess.run([sys.executable, str(HERE / "elder.py"), story.parent.name, "--weekly", *([] if heard else ["--silent"])], capture_output=True, text=True, encoding="utf-8", stdin=subprocess.DEVNULL)
            if done.returncode:
                failed[story.parent.name] = 3
                print(f"The elders of {story.parent.name} tell what they told before.\n{done.stderr[-2000:]}", file=sys.stderr)
        if rest(every):  # only a test ends this
            return


class Page(http.server.SimpleHTTPRequestHandler):
    claude, missing, model, data = None, MISSING, None, HERE / "data"
    making = threading.Lock()  # one comparison at a time
    readings, starting = {}, threading.Lock()  # the timelines being read, by city
    meeting = None  # the invitation to the meeting on this computer

    def __init__(self, *args):
        super().__init__(*args, directory=str(HERE))

    def log_message(self, *args):
        pass

    def end_headers(self):
        if not any(line.startswith(b"Cache-Control") for line in getattr(self, "_headers_buffer", [])):
            self.send_header("Cache-Control", "no-cache")  # ask each time, or a page that was updated goes on as before
        super().end_headers()

    def ours(self) -> bool:
        """Only this machine's own page may ask. Another site could otherwise spend your tokens or read your code."""
        port = self.server.server_address[1]
        hosts = {f"localhost:{port}", f"127.0.0.1:{port}"}
        origin = self.headers.get("Origin")
        return self.headers.get("Host") in hosts and (origin is None or origin in {f"http://{h}" for h in hosts})

    def hidden(self) -> bool:
        """The copy of a pull request's code is for Claude. A page in it would run as part of the city if it were served."""
        return HIDDEN in Path(self.translate_path(self.path)).as_posix().casefold().split("/")

    def do_GET(self):
        if not self.ours() or self.hidden():
            return self.send_error(403)
        if self.path == "/companion":
            return self.answer(200, {"ready": bool(self.claude), "text": "" if self.claude else self.missing})
        where = urllib.parse.urlsplit(self.path)
        if where.path == "/pulls":
            return self.pulls(urllib.parse.parse_qs(where.query).get("city", [""])[0])
        if where.path == "/plans":
            return self.plans(urllib.parse.parse_qs(where.query).get("city", [""])[0])
        if where.path == "/timeline":
            reading = self.readings.get(urllib.parse.parse_qs(where.query).get("city", [""])[0])
            return self.answer(200, reading.news() if reading else {"state": "none"})
        super().do_GET()

    def city(self, name) -> dict:
        """Where a city's code and project folder are. Only cities that have been built can be named."""
        if name not in [c["id"] for c in json.loads((self.data / "cities.json").read_text(encoding="utf-8"))]:
            raise ValueError
        try:
            return json.loads((self.data / name / "repo.json").read_text(encoding="utf-8"))
        except FileNotFoundError:
            return {}

    def pulls(self, name: str):
        """The pull requests there are to choose from."""
        try:
            known = self.city(name)
        except (OSError, ValueError):
            return self.send_error(400)
        if "project" not in known:
            return self.answer(503, {"text": OLD_CITY})
        try:
            self.answer(200, {"pulls": compare.pulls(Path(known["path"]))})
        except compare.Trouble as problem:
            self.answer(503, {"text": str(problem)})
        except (OSError, ValueError, KeyError, TypeError):
            self.answer(503, {"text": "I couldn't make sense of what GitHub said."})

    def read_pull(self, asked: dict):
        """Build the city of a pull request. It is read afresh each time, because it may have changed."""
        number = asked.get("number") if isinstance(asked, dict) else None
        if type(number) is not int or not 1 <= number < 1_000_000:
            return self.send_error(400)
        self.build_change(asked, str(number), f"pr-{number}")

    def read_time(self, asked: dict):
        """Read the history of a city, or, if a commit is named, build the city of what that one did."""
        commit = asked.get("commit") if isinstance(asked, dict) else None
        if commit is not None:
            if not isinstance(commit, str) or not re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", commit):
                return self.send_error(400)
            return self.build_change(asked, commit, f"merge-{commit[:12]}")
        try:
            known = self.city(asked["city"])
        except (OSError, ValueError, KeyError, TypeError):
            return self.send_error(400)
        if "project" not in known:
            return self.answer(503, {"text": OLD_CITY})
        with self.starting:
            reading = self.readings.get(asked["city"])
            if not reading or reading.ended.is_set():  # it may have new merges since the last time
                reading = self.readings[asked["city"]] = Reading(known["project"])
        reading.ended.wait(1)  # nothing new to read takes less than this
        self.answer(200, reading.news())

    def build_change(self, asked: dict, what: str, made: str):
        try:
            known = self.city(asked["city"])
        except (OSError, ValueError, KeyError, TypeError):
            return self.send_error(400)
        if "project" not in known:
            return self.answer(503, {"text": OLD_CITY})
        try:
            with self.making:
                done = subprocess.run([sys.executable, str(HERE / "compare.py"), known["project"], what], capture_output=True, text=True, encoding="utf-8", stdin=subprocess.DEVNULL, timeout=LONGEST)
        except subprocess.TimeoutExpired:
            return self.answer(503, {"text": "That took too long, so I stopped."})
        if done.returncode:
            print(done.stderr, file=sys.stderr)
            return self.answer(503, {"text": (done.stderr.strip().splitlines() or ["compare.py stopped without saying why."])[-1]})
        self.answer(200, {"id": made})
        self.give_voices(asked["city"], made)

    def give_voices(self, name: str, change: str) -> None:
        threading.Thread(target=give_words, args=(self.data / name, change), daemon=True).start()

    def meet(self):
        """The invitation to a meeting that only this computer can reach. There is one, however often it is asked for."""
        with self.starting:
            if not self.meeting:
                type(self).meeting = together.here()
        try:
            name = subprocess.run(["git", "config", "user.name"], cwd=HERE, capture_output=True, text=True, encoding="utf-8", timeout=5, stdin=subprocess.DEVNULL).stdout
        except (OSError, subprocess.TimeoutExpired, UnicodeDecodeError):
            name = ""
        self.answer(200, {"invitation": self.meeting, "name": name.strip()[:30]})

    def reply(self, repo: Path, name: str, asked: dict):
        """What a test user says back to whoever runs this, or what Claude says for them in a window they are away from. The page only passes on what that person wrote themselves, because a reply costs their tokens and may tell about their code."""
        lines, at, session = asked["chat"], asked.get("at"), asked.get("session")
        if not isinstance(lines, list) or not 0 < len(lines) <= 20 or not all(isinstance(line, str) and 0 < len(line) <= 2000 for line in lines) or not (at is None or isinstance(at, str) and len(at) < 300):
            raise ValueError
        if not (session is None or isinstance(session, str) and re.fullmatch(r"[0-9a-f-]{36}", session)):
            raise ValueError
        manner = STAND_IN.replace("NAME", together.name_of(asked["away"])) if "away" in asked else PERSON.replace("NAME", name)
        prompt = (f"You are standing by {at}.\n" if at else "") + "Your colleague says:\n" + "\n".join(lines)
        with contextlib.suppress(BrokenPipeError, ConnectionResetError):
            if said := self.consult(repo, prompt, session, longest=LONGEST, turns=20, manner=manner):
                self.tell(said)

    def visit(self, asked: dict):
        """Have Claude play a test user: where they go in the city, what they ask there and what they are told."""
        known, name = self.city(asked["city"]), asked["name"]
        if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z]{1,20}", name):
            raise ValueError
        if not self.claude:
            return self.answer(503, {"text": self.missing})
        if "path" not in known:
            return self.answer(503, {"text": OLD_CITY})
        repo = Path(known["path"])
        if not repo.is_dir():
            return self.answer(503, {"text": f"The code this city was built from is no longer at {repo}."})
        if "chat" in asked:
            return self.reply(repo, name, asked)
        with contextlib.suppress(BrokenPipeError, ConnectionResetError):
            said = self.consult(repo, "Choose your six files.", None, longest=LONGEST, turns=40, manner=VISITOR.replace("NAME", name), schema=VISIT)
            if said:
                stops = [{key: str(stop[key])[:400] for key in ("file", "wonders", "finds")} for stop in (said.get("plan") or {}).get("stops", [])[:12]]
                self.tell({"kind": "done", "text": "", "stops": stops} if stops else {"kind": "error", "text": "Claude didn't choose anywhere to go."})

    # ---- plans ----
    def plans(self, name: str):
        """The plans that were made in a city, latest first."""
        try:
            self.city(name)
        except (OSError, ValueError):
            return self.send_error(400)
        found = []
        for file in (self.data / name / "plans").glob("plan-*.json"):
            try:
                kept = json.loads(file.read_text(encoding="utf-8"))
                found.append({"id": kept["id"], "title": kept["plan"]["title"], "on": kept["asks"][-1]["on"], "version": kept["version"], "spec": "spec" in kept})
            except (OSError, ValueError, KeyError, TypeError):
                continue
        self.answer(200, {"plans": sorted(found, key=lambda p: p["on"], reverse=True)})

    def about_plan(self, asked: dict):
        """Open a plan again (/plans), make or alter one (/plan), or write its specification (/spec)."""
        name, known, id_, kept = asked["city"], self.city(asked["city"]), asked.get("id"), None
        if id_ is not None:
            if not isinstance(id_, str) or not re.fullmatch(r"plan-[0-9a-z-]+", id_):
                raise ValueError
            kept = json.loads((self.data / name / "plans" / f"{id_}.json").read_text(encoding="utf-8"))
        elif self.path != "/plan":
            raise ValueError
        if "project" not in known:
            return self.answer(503, {"text": OLD_CITY})
        if self.path == "/plans":
            problem = self.draw(known["project"], id_)  # against the code as it is now
            if problem:
                return self.answer(503, {"text": problem})
            self.answer(200, {"id": id_})
            return self.give_voices(name, id_)
        wish = asked["ask"].strip() if self.path == "/plan" else ""
        if self.path == "/plan" and not 0 < len(wish) <= 8000:
            raise ValueError
        if not self.claude:
            return self.answer(503, {"text": self.missing})
        repo = Path(known["path"])
        if not repo.is_dir():
            return self.answer(503, {"text": f"The code this city was built from is no longer at {repo}."})
        with contextlib.suppress(BrokenPipeError, ConnectionResetError):
            if self.path == "/plan":
                self.make_plan(name, known, repo, wish, kept)
            else:
                self.write_spec(name, repo, kept)

    def keep(self, name: str, kept: dict) -> None:
        folder = self.data / name / "plans"
        folder.mkdir(parents=True, exist_ok=True)
        making = folder / f".{kept['id']}.{threading.get_ident()}"
        making.write_text(json.dumps(kept, indent=1), encoding="utf-8")
        making.replace(folder / f"{kept['id']}.json")

    def draw(self, project: str, id_: str) -> str:
        """Have plan.py draw a plan. Returns what went wrong, or nothing."""
        try:
            with self.making:
                done = subprocess.run([sys.executable, str(HERE / "plan.py"), project, id_], capture_output=True, text=True, encoding="utf-8", stdin=subprocess.DEVNULL, timeout=LONGEST)
        except subprocess.TimeoutExpired:
            return "Drawing the plan took too long, so I stopped."
        if done.returncode:
            print(done.stderr, file=sys.stderr)
            return (done.stderr.strip().splitlines() or ["plan.py stopped without saying why."])[-1]
        return ""

    def checked(self, name: str, id_: str) -> str:
        """What drawing a plan found out about it from the code."""
        try:
            return plans.measured(json.loads((self.data / name / "changes" / id_ / "world.json").read_text(encoding="utf-8"))["change"])
        except (OSError, ValueError, KeyError):
            return "- Nothing to report."

    def consult(self, repo: Path, prompt: str, session: str | None, longest: int = PLANNING, **more) -> dict | None:
        """Tell the page how Claude is getting on, and return its last word, or None if it failed. An old conversation that is gone is no hindrance."""
        for resumed in ([session, None] if session else [None]):
            started = False
            with contextlib.closing(self.listen(repo, prompt, resumed, longest=longest, first=resumed == session, **more)) as said:
                for news in said:
                    if news["kind"] == "error" and resumed and not started:
                        break
                    started = started or news["kind"] in ("looking", "text")
                    if news["kind"] == "done":
                        return news
                    self.tell(news)
                else:
                    return None
        return None

    def make_plan(self, name: str, known: dict, repo: Path, wish: str, kept: dict | None):
        conf = json.loads((Path(known["project"]) / "city.json").read_text(encoding="utf-8"))
        spoken = conf.get("language", "python")
        where = f"The city is drawn from the {' and '.join([spoken] if isinstance(spoken, str) else spoken)} files in {'the working directory' if conf['root'] in ('', '.') else conf['root']}. Give every path from the working directory."
        if kept:
            prompt = (f"This is your plan for a change, as JSON:\n{json.dumps(kept['plan'])}\n\nIt came from these wishes, in order:\n" + "\n".join(f"- {a['ask']}" for a in kept["asks"])
                      + f"\n\nWhen it was compared with the code, this was found:\n{self.checked(name, kept['id'])}\n\n{where}\nThe person now says:\n{wish}\n\nGive the whole plan again with that taken in. Leave the rest as it was unless it has to change too.")
        else:
            prompt = f"{where}\nThe change that is wanted:\n{wish}"
        said = self.consult(repo, prompt, kept and kept.get("session"), manner=PLANNER, schema=plans.SCHEMA)
        if not said:
            return
        made = said.get("plan")
        if not made:
            return self.tell({"kind": "error", "text": "Claude answered, but not with a plan. Try again, or say it in another way."})
        if not made["files"] and not made["routes"]:
            return self.tell({"kind": "done", "text": made["summary"]})
        now = datetime.now().astimezone()
        id_, version = kept["id"] if kept else f"plan-{now:%Y%m%d-%H%M%S}-{os.urandom(2).hex()}", kept["version"] + 1 if kept else 1
        self.keep(name, {**(kept or {}), "id": id_, "version": version, "session": said["session"], "asks": [*(kept["asks"] if kept else []), {"ask": wish, "on": now.isoformat(timespec="seconds")}], "plan": made})
        self.tell({"kind": "looking", "text": "Drawing it in the city"})
        if problem := self.draw(known["project"], id_):
            if kept:
                self.keep(name, kept)  # as it was, so that it can still be opened
            else:
                (self.data / name / "plans" / f"{id_}.json").unlink()
            return self.tell({"kind": "error", "text": problem})
        self.give_voices(name, id_)
        self.tell({"kind": "done", "id": id_, "text": ""})

    def write_spec(self, name: str, repo: Path, kept: dict):
        prompt = (f"Write the specification for this plan, given as JSON:\n{json.dumps(kept['plan'])}\n\nIt came from these wishes, in order:\n" + "\n".join(f"- {a['ask']}" for a in kept["asks"])
                  + f"\n\nWhen it was compared with the code, this was found. Take it into account:\n{self.checked(name, kept['id'])}")
        said = self.consult(repo, prompt, kept.get("session"), manner=WRITER)
        if not said:
            return
        begins = re.search(r"^# ", said["text"], re.M)  # sometimes a sentence comes before it
        text = said["text"][begins.start():] if begins else said["text"]
        spec = {"version": kept["version"], "text": text.strip(), "strangers": plans.strangers(text, repo, kept["plan"]), "on": datetime.now().astimezone().isoformat(timespec="seconds")}
        latest = json.loads((self.data / name / "plans" / f"{kept['id']}.json").read_text(encoding="utf-8"))  # it may have been altered meanwhile
        self.keep(name, {**latest, "spec": spec})
        self.tell({"kind": "done", "text": spec["text"], "spec": spec})

    def do_HEAD(self):
        return super().do_HEAD() if self.ours() and not self.hidden() else self.send_error(403)

    def answer(self, status: int, body: dict):
        text = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(text)))
        self.end_headers()
        self.wfile.write(text)

    def do_POST(self):
        # A page elsewhere can't send this type without asking first, and it is never told yes.
        if not self.ours() or self.headers.get("Origin") is None or self.headers.get("Content-Type") != "application/json":
            return self.send_error(403)
        if self.path not in ("/ask", "/pulls", "/timeline", "/plan", "/plans", "/spec", "/together", "/visitor"):
            return self.send_error(404)
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size < 40_000:
                raise ValueError
            asked = json.loads(self.rfile.read(size))
            if self.path == "/together":
                return self.meet()
            if self.path == "/visitor":
                return self.visit(asked)
            if self.path == "/pulls":
                return self.read_pull(asked)
            if self.path == "/timeline":
                return self.read_time(asked)
            if self.path in ("/plan", "/plans", "/spec"):
                return self.about_plan(asked)
            city, change = asked["city"], asked.get("change")
            question, about, session = asked["question"].strip(), asked["about"], asked.get("session")
            if not question or not isinstance(about, str) or not (session is None or re.fullmatch(r"[0-9a-f-]{36}", session)):
                raise ValueError
            if change is not None and not re.fullmatch(r"\w[\w.-]*", change):
                raise ValueError
            known = self.city(city)
            if change is not None:
                known = json.loads((self.data / city / "changes" / change / "repo.json").read_text(encoding="utf-8"))
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            return self.send_error(400)
        if not self.claude:
            return self.answer(503, {"text": self.missing})
        if "path" not in known:
            return self.answer(503, {"text": OLD_CITY})
        repo = Path(known["path"])
        if not repo.is_dir():
            return self.answer(503, {"text": f"The code this city was built from is no longer at {repo}."})
        self.ask(repo, f"{about}\n\nThe question: {question}", session, Path(known["of"]) if "of" in known else None)  # a pull request is a copy, with the rules of the repository

    def ask(self, repo: Path, prompt: str, session: str | None, rules_of: Path | None = None):
        with contextlib.closing(self.listen(repo, prompt, session, rules_of)) as said, contextlib.suppress(BrokenPipeError, ConnectionResetError):  # they may walk away
            for news in said:
                self.tell(news)

    def listen(self, repo: Path, prompt: str, session: str | None, rules_of: Path | None = None, longest: int = LONGEST, first: bool = True, **more):
        """Put something to Claude Code and give back what it says, up to and including {"kind": "done"} or "error". It is stopped if nobody listens any more.

        If it can't be started, the page is told so here and nothing is given back."""
        try:
            run = subprocess.Popen(command(self.claude, repo, session, self.model, rules_of, **more), cwd=repo, env=surroundings(self.claude), stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8")
        except ValueError as problem:
            return self.answer(503, {"text": str(problem)})
        except OSError as problem:
            return self.answer(503, {"text": f"I couldn't start Claude Code: {problem}"})
        lines: queue.Queue = queue.Queue()

        def read():
            with run.stdout:
                for line in run.stdout:
                    lines.put(line)
            lines.put(None)

        threading.Thread(target=read, daemon=True).start()
        if first:
            self.send_response(200)
            self.send_header("Content-Type", "application/x-ndjson")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
        until, ended = time.monotonic() + longest, False
        try:
            try:
                run.stdin.write(prompt)
                run.stdin.close()
            except BrokenPipeError:
                pass  # it stopped at once, and its output says why
            while not ended:
                if time.monotonic() > until:
                    yield {"kind": "error", "text": "That took me too long, so I stopped. Try something narrower."}
                    break
                try:
                    line = lines.get(timeout=1)
                except queue.Empty:
                    self.wfile.write(b"\n")  # finds out whether anyone is still listening
                    self.wfile.flush()
                    continue
                if line is None:
                    yield {"kind": "error", "text": "Claude Code stopped before it answered. Check that it is up to date by running `claude update`."}
                    break
                try:
                    news = told(json.loads(line), repo)
                except json.JSONDecodeError:
                    continue
                if news:
                    ended = news["kind"] in ("done", "error")
                    if ended and not news["text"] and "plan" not in news:
                        news["text"] = f"Claude Code couldn't answer. It said: {news['detail']}" if news.get("detail") else "Claude Code couldn't answer this time."
                    yield news
        except (BrokenPipeError, ConnectionResetError):
            pass  # they walked away
        finally:
            if ended:  # it is saving the conversation, for the next question
                try:
                    run.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    pass
            run.kill()
            run.wait()

    def tell(self, news: dict):
        self.wfile.write(json.dumps(news).encode() + b"\n")
        self.wfile.flush()


def main() -> None:
    options = argparse.ArgumentParser(description="Serve the cities, with Claude to walk beside you.")
    options.add_argument("--port", type=int, default=8767)
    options.add_argument("--model", help="the model that answers, such as sonnet. Defaults to the one Claude Code uses")
    chosen = options.parse_args()
    (Page.claude, Page.missing), Page.model = find_claude(), chosen.model
    server = http.server.ThreadingHTTPServer(("127.0.0.1", chosen.port), Page)
    server.daemon_threads = True
    print(f"Open http://localhost:{chosen.port}/")
    if Page.claude:
        threading.Thread(target=remember, args=(Page.data,), daemon=True).start()
    else:
        print(Page.missing)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
