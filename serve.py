"""Serve the cities on this machine, and let people in them put questions to Claude and look at pull requests.

    python3 serve.py

Questions go to the Claude Code that is installed here, signed in with the account of whoever runs this. Nothing in
this program sees that sign-in. Claude Code runs in the city's repository and is only given the tools that read files.
The page works without Claude Code too. Then the companion says what is missing.
Pull requests are listed and read by compare.py, with the GitHub sign-in of the gh command.
If the city has recorded voices, speak.py then records what its people say in the pull request and not otherwise.
"""
import argparse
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
from pathlib import Path

import compare

HIDDEN = compare.HIDDEN

HERE = Path(__file__).resolve().parent
TOOLS = "Read,Grep,Glob"
SECRETS = [".env", ".env.*", "*.pem", "*.key", "*.p12", "id_rsa*", "id_ed25519*", ".npmrc", ".netrc", ".git-credentials", "credentials*", "secrets/**"]
OLDEST = (2, 1, 248)  # the first Claude Code with --restricted
KEYS = ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN")
LONGEST = 300  # seconds for one answer
MANNER = """You are the companion who walks beside someone through a 3D city drawn from the codebase in the working directory.
Each building is a module, each borough a part of the system, and the people are its functions and services.
You are asked when what the people there can say is not enough, so look in the code before you answer. Never guess: say so if the code does not settle it.
Your words appear in a small speech panel. Answer the question first, in plain sentences, usually under 120 words. Use no Markdown, headings, tables or code blocks.
Name the places your answer rests on as path/from/the/repository.py:12, at most four of them.
You can only read files. If asked to change something, say what you would change and where."""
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


def command(claude: str, repo: Path, session: str | None, model: str | None, rules_of: Path | None = None) -> list[str]:
    settings = {"permissions": {"deny": kept_private(rules_of, copy=repo) if rules_of else kept_private(repo)}}
    # --restricted leaves out the repository's own hooks and settings, and keeps file reading inside the repository.
    return [claude, "-p", "--restricted", "--strict-mcp-config", "--tools", TOOLS, "--permission-mode", "dontAsk", "--max-turns", "40",
            "--settings", json.dumps(settings), "--append-system-prompt", MANNER,
            "--output-format", "stream-json", "--verbose", "--include-partial-messages",
            *(["--model", model] if model else []), *(["--resume", session] if session else [])]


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
                return {"kind": "looking", "text": f"Searching for {asked.get('pattern', 'files')}"}
        return None
    if kind == "result":
        if event.get("is_error") or event.get("subtype") != "success":
            tired = event.get("subtype") == "error_max_turns"
            return {"kind": "error", "text": "I looked in a lot of places and didn't reach an answer. Try a narrower question." if tired else "", "detail": str(event.get("result", ""))[:300]}
        return {"kind": "done", "text": event.get("result", ""), "session": event["session_id"]}
    return None


speaking = threading.Lock()  # one recording at a time


def record(city: Path, change: str) -> None:
    """Give the people of a pull request their voices, in a city that has been recorded before."""
    if not (city / "voices" / "index.json").exists():
        return
    if lacking := [name for name in ("uv", "node", "ffmpeg") if not shutil.which(name)]:
        return print(f"Not recording {change}: {' and '.join(lacking)} can't be found.", file=sys.stderr)
    with speaking:
        done = subprocess.run(["uv", "run", str(HERE / "speak.py"), city.name, change], capture_output=True, text=True, encoding="utf-8", stdin=subprocess.DEVNULL)
    if done.returncode:
        print(f"{change} could not be recorded.\n{done.stderr[-2000:]}", file=sys.stderr)


class Page(http.server.SimpleHTTPRequestHandler):
    claude, missing, model, data = None, MISSING, None, HERE / "data"
    making = threading.Lock()  # one comparison at a time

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
        try:
            known, number = self.city(asked["city"]), asked["number"]
            if type(number) is not int or number < 1:
                raise ValueError
        except (OSError, ValueError, KeyError, TypeError):
            return self.send_error(400)
        if "project" not in known:
            return self.answer(503, {"text": OLD_CITY})
        try:
            with self.making:
                done = subprocess.run([sys.executable, str(HERE / "compare.py"), known["project"], str(number)], capture_output=True, text=True, encoding="utf-8", stdin=subprocess.DEVNULL, timeout=LONGEST)
        except subprocess.TimeoutExpired:
            return self.answer(503, {"text": "That took too long, so I stopped."})
        if done.returncode:
            print(done.stderr, file=sys.stderr)
            return self.answer(503, {"text": (done.stderr.strip().splitlines() or ["compare.py stopped without saying why."])[-1]})
        self.answer(200, {"id": f"pr-{number}"})
        threading.Thread(target=record, args=(self.data / asked["city"], f"pr-{number}"), daemon=True).start()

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
        if self.path not in ("/ask", "/pulls"):
            return self.send_error(404)
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size < 40_000:
                raise ValueError
            asked = json.loads(self.rfile.read(size))
            if self.path == "/pulls":
                return self.read_pull(asked)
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
        self.ask(repo, f"{about}\n\nThe question: {question}", session, Path(known["of"]) if change is not None else None)

    def ask(self, repo: Path, prompt: str, session: str | None, rules_of: Path | None = None):
        try:
            run = subprocess.Popen(command(self.claude, repo, session, self.model, rules_of), cwd=repo, env=surroundings(self.claude), stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8")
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
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        until, ended = time.monotonic() + LONGEST, False
        try:
            try:
                run.stdin.write(prompt)
                run.stdin.close()
            except BrokenPipeError:
                pass  # it stopped at once, and its output says why
            while not ended:
                if time.monotonic() > until:
                    self.tell({"kind": "error", "text": "That took me too long, so I stopped. Try a narrower question."})
                    break
                try:
                    line = lines.get(timeout=1)
                except queue.Empty:
                    self.wfile.write(b"\n")  # finds out whether anyone is still listening
                    self.wfile.flush()
                    continue
                if line is None:
                    self.tell({"kind": "error", "text": "Claude Code stopped before it answered. Check that it is up to date by running `claude update`."})
                    break
                try:
                    news = told(json.loads(line), repo)
                except json.JSONDecodeError:
                    continue
                if news:
                    ended = news["kind"] in ("done", "error")
                    if ended and not news["text"]:
                        news["text"] = f"Claude Code couldn't answer. It said: {news['detail']}" if news.get("detail") else "Claude Code couldn't answer this time."
                    self.tell(news)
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
    if not Page.claude:
        print(Page.missing)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
