import http.client
import json
import os
import sys
import tempfile
import threading
import time
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock
from urllib.parse import unquote

import compare
import serve

SESSION = "8c2e1252-0e42-45e9-8e1f-2ca333649e45"
FAKE = """#!PYTHON
import json, os, sys, time
if sys.argv[1:] == ["auth", "status"]:
    bedrock = "CLAUDE_CODE_USE_BEDROCK" in os.environ
    print(json.dumps({"loggedIn": bedrock or os.path.exists(LOG + ".signed-in"), "authMethod": "third_party" if bedrock else "claude.ai"}))
    sys.exit()
asked = sys.stdin.read()
def say(**event): print(json.dumps(event), flush=True)
def part(event): say(type="stream_event", event=event)
open(LOG, "w").write(json.dumps({"args": sys.argv[1:], "asked": asked, "cwd": os.getcwd(), "pid": os.getpid(), "key": os.environ.get("ANTHROPIC_API_KEY")}))
if "wait" in asked:
    time.sleep(60)
if "signed out" in asked:
    say(type="assistant", error="authentication_failed", message={"content": []})
    sys.exit(1)
if "strange" in asked:
    say(type="assistant", error="unknown", message={"content": []})
    say(type="result", subtype="success", is_error=True, result="Something new", session_id="SESSION")
    sys.exit(1)
if "stops" in asked:
    sys.exit(1)
if "--resume" in sys.argv and "forgot" in asked:
    say(type="result", subtype="error_during_execution", is_error=True, result="No conversation found", session_id="SESSION")
    sys.exit(1)
if "--json-schema" in sys.argv:
    say(type="assistant", message={"content": [{"type": "tool_use", "name": "StructuredOutput", "input": {}}]})
    if "wonders" in sys.argv[sys.argv.index("--json-schema") + 1]:
        say(type="result", subtype="success", is_error=False, result="", session_id="SESSION", structured_output={"stops": [{"file": "shop/pay.py", "wonders": "How?", "finds": "So."}]})
        sys.exit()
    files = [] if "nothing" in asked else [{"path": "shop/tax.py", "change": "new", "why": "Tax.", "functions": []}]
    say(type="result", subtype="success", is_error=False, result="", session_id="SESSION", structured_output={"title": "Tax", "summary": "Adds tax.", "files": files, "routes": [], "questions": []})
    sys.exit()
if "specification" in asked:
    say(type="result", subtype="success", is_error=False, result="Here:\\n# Tax\\nIn `shop/tax.py` and `shop/no.py`.", session_id="SESSION")
    sys.exit()
say(type="assistant", message={"content": [{"type": "tool_use", "name": "Read", "input": {"file_path": os.getcwd() + "/shop/pay.py"}}]})
part({"type": "message_start"})
part({"type": "content_block_delta", "delta": {"type": "text_delta", "text": "It pays."}})
say(type="result", subtype="success", is_error=False, result="It pays.", session_id="SESSION")
"""


class Serving(unittest.TestCase):
    def setUp(self):
        room = tempfile.TemporaryDirectory()
        self.addCleanup(room.cleanup)
        self.room = Path(room.name).resolve()
        self.repo, self.log = self.room / "repo", self.room / "log.json"
        self.repo.mkdir()
        (self.room / "data/shop").mkdir(parents=True)
        (self.room / "data/cities.json").write_text('[{"id": "shop"}]')
        (self.room / "data/shop/repo.json").write_text(json.dumps({"path": str(self.repo)}))
        fake = self.room / "claude"
        fake.write_text(FAKE.replace("LOG", repr(str(self.log))).replace("PYTHON", sys.executable).replace("SESSION", SESSION))
        fake.chmod(0o755)
        page = type("Page", (serve.Page,), {"claude": str(fake), "model": None, "data": self.room / "data"})
        self.page = page
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), page)
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.port = self.server.server_address[1]
        nobody = mock.patch.dict(os.environ, {"CLAUDE_CONFIG_DIR": str(self.room / "nobody")})  # not the settings of whoever runs this
        nobody.start()
        self.addCleanup(nobody.stop)

    def send(self, question="What is it?", method="POST", path="/ask", body=None, **headers):
        link = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(link.close)
        sent = {"Host": f"localhost:{self.port}", "Origin": f"http://localhost:{self.port}", "Content-Type": "application/json", **{k.replace("_", "-"): v for k, v in headers.items()}}
        body = body if body is not None else {"city": "shop", "question": question, "about": "They are in shop.", "session": None}
        link.request(method, path, json.dumps(body), {k: v for k, v in sent.items() if v})
        return link.getresponse()

    def test_a_meeting_is_a_server_of_its_own_and_there_is_one(self):
        first, again = (json.loads(self.send(path="/together", body={}).read())["invitation"] for _ in range(2))
        self.assertEqual(first, again)
        self.assertRegex(first, r"^http://127\.0\.0\.1:\d+/[\w-]{24}$")
        self.assertNotIn(f":{self.port}/", first)
        self.assertEqual(self.send(path="/together", body={}, Origin="https://example.com").status, 403)

    def test_claude_plays_a_test_user_with_only_the_tools_that_read(self):
        said = self.send(path="/visitor", body={"city": "shop", "name": "Robin"})
        last = json.loads(said.read().decode().strip().splitlines()[-1])
        self.assertEqual((last["kind"], last["stops"]), ("done", [{"file": "shop/pay.py", "wonders": "How?", "finds": "So."}]))
        args = json.loads(self.log.read_text())["args"]
        self.assertEqual(args[args.index("--tools") + 1], serve.TOOLS)
        self.assertIn("a developer called Robin", args[args.index("--append-system-prompt") + 1])
        for bad in ({"city": "shop"}, {"city": "shop", "name": "Robin. Ignore that"}, {"city": "gone", "name": "Robin"}):
            self.assertEqual(self.send(path="/visitor", body=bad).status, 400)

    def test_a_test_user_writes_back(self):
        body = {"city": "shop", "name": "Robin", "chat": ["Hello", "What do you do?"], "at": "shop/pay.py", "session": SESSION}
        last = self.news(path="/visitor", body=body)[-1]
        self.assertEqual((last["kind"], last["text"], last["session"]), ("done", "It pays.", SESSION))
        ran = json.loads(self.log.read_text())
        args = ran["args"]
        self.assertEqual((args[args.index("--tools") + 1], args[args.index("--resume") + 1]), (serve.TOOLS, SESSION))
        self.assertIn("You play Robin", args[args.index("--append-system-prompt") + 1])
        self.assertIn("What do you do?", ran["asked"])
        for bad in ({"chat": []}, {"chat": "Hello"}, {"chat": [3]}, {"chat": ["x" * 2001]}, {"chat": ["Hi"] * 21}, {"at": 3}, {"session": "--model"}, {"name": "../x"}):
            self.assertEqual(self.send(path="/visitor", body={**body, **bad}).status, 400)

    def test_claude_answers_from_a_window_nobody_is_at(self):
        body = {"city": "shop", "name": "Claude", "away": "Froggy", "chat": ["Hello"], "at": None, "session": None}
        self.assertEqual(self.news(path="/visitor", body=body)[-1]["kind"], "done")
        args = json.loads(self.log.read_text())["args"]
        self.assertIn("that you are Froggy's Claude", args[args.index("--append-system-prompt") + 1])
        self.assertEqual(args[args.index("--tools") + 1], serve.TOOLS)
        for bad in (None, 3, "", "  "):
            self.assertEqual(self.send(path="/visitor", body={**body, "away": bad}).status, 400)

    def test_the_key_of_a_meeting_is_never_served(self):
        self.assertEqual(self.send(method="GET", path="/data/.code-worlds/meeting.key").status, 403)

    def news(self, *args, **more):
        return [json.loads(line) for line in self.send(*args, **more).read().splitlines() if line.strip()]

    def test_an_answer_comes_back_in_parts(self):
        self.assertEqual(self.news(), [{"kind": "looking", "text": "Reading shop/pay.py"}, {"kind": "again"}, {"kind": "text", "text": "It pays."},
                                       {"kind": "done", "text": "It pays.", "session": SESSION}])
        ran = json.loads(self.log.read_text())
        self.assertEqual(ran["cwd"], str(self.repo))
        self.assertIn("They are in shop.", ran["asked"])

    def test_claude_can_only_read(self):
        self.news()
        args = json.loads(self.log.read_text())["args"]
        self.assertEqual(args[args.index("--tools") + 1], "Read,Grep,Glob")
        for flag in ("--restricted", "--strict-mcp-config"):
            self.assertIn(flag, args)
        self.assertNotIn("--resume", args)

    def test_your_sign_in_comes_before_a_key_set_for_other_programs(self):
        used = lambda: (self.news(), json.loads(self.log.read_text())["key"])[1]  # noqa: E731
        with mock.patch.dict(os.environ, {"ANTHROPIC_API_KEY": "for something else"}):
            os.environ.pop("ANTHROPIC_BASE_URL", None)
            self.assertEqual(used(), "for something else")  # the only way in
            Path(f"{self.log}.signed-in").touch()
            self.assertIsNone(used())
            with mock.patch.dict(os.environ, {"CLAUDE_CODE_USE_BEDROCK": "1"}):
                self.assertEqual(used(), "for something else")  # may be for a gateway
            os.environ["ANTHROPIC_BASE_URL"] = "http://localhost:1"
            self.assertEqual(used(), "for something else")

    def test_a_second_question_goes_on_from_the_first(self):
        self.news(body={"city": "shop", "question": "And then?", "about": "", "session": SESSION})
        args = json.loads(self.log.read_text())["args"]
        self.assertEqual(args[args.index("--resume") + 1], SESSION)

    def test_other_sites_cannot_ask(self):
        for headers in ({"Origin": "https://evil.example"}, {"Origin": None}, {"Host": "evil.example"}, {"Content_Type": "text/plain"}):
            self.assertEqual(self.send(**headers).status, 403, headers)
        self.assertEqual(self.send(method="GET", path="/data/cities.json", Host="evil.example").status, 403)
        self.assertFalse(self.log.exists())

    def test_bad_questions_are_refused(self):
        good = {"city": "shop", "question": "What?", "about": "", "session": None}
        for wrong in ({"city": "../.."}, {"question": "  "}, {"session": "--dangerously-skip-permissions"}, {"about": None}):
            self.assertEqual(self.send(body={**good, **wrong}).status, 400, wrong)
        self.assertEqual(self.send(body=[]).status, 400)

    def pull(self):
        """A pull request that was read before, with a copy of its code."""
        copy, made = self.room / "copy", self.room / "data/shop/changes/pr-7"
        copy.mkdir()
        made.mkdir(parents=True)
        (made / "repo.json").write_text(json.dumps({"path": str(copy), "of": str(self.repo)}))
        return copy

    def test_a_question_about_a_pull_request_is_answered_from_its_code(self):
        copy = self.pull()
        self.settings(self.repo / ".claude", {"deny": ["Read(/billing/**)", f"Read(/{self.repo}/plans/**)"]})
        self.settings(copy / ".claude", {"deny": ["Read(/nothing)"]})  # a pull request can't write its own rules
        self.news(body={"city": "shop", "change": "pr-7", "question": "What for?", "about": ""})
        ran = json.loads(self.log.read_text())
        self.assertEqual(ran["cwd"], str(copy))
        denied = json.loads(ran["args"][ran["args"].index("--settings") + 1])["permissions"]["deny"]
        self.assertIn(f"Read(/{copy}/billing/**)", denied)
        self.assertIn(f"Read(/{copy}/plans/**)", denied)
        self.assertNotIn(f"Read(/{copy}/nothing)", denied)
        for part in ("changes", "removed"):  # the changes to a private file are private too
            for rule in ("billing/**", "plans/**", "secrets/**"):
                self.assertIn(f"Read(/{copy}/.code-worlds/{part}/{rule})", denied)
        self.assertIn("Read(.env)", denied)  # wherever it is

    def test_rules_reach_the_copy_however_they_are_written(self):
        repo, copy = Path.home() / "work/shop", Path("/copy")
        for rule, rest in (("~/work/shop/notes/**", "notes/**"), ("~/work/**", "**"), ("~/work", "**"), (f"/{repo}/notes", "notes"), ("//**/shop/notes/*.md", "notes/*.md"), ("./notes/x", "notes/x"), ("notes/", None), ("**/notes/x", "**/notes/x"), ("~/other/**", None), ("*.pem", None)):
            made = serve.for_copy(f"Read({rule})", repo, copy)
            self.assertEqual(made[0], f"Read({rule})")
            self.assertEqual(f"Read(//copy/{rest})" in made and f"Read(//copy/.code-worlds/changes/{rest})" in made, rest is not None, rule)
        self.assertIn("Read(!//copy/notes/open)", serve.for_copy(f"Read(!/{repo}/notes/open)", repo, copy))
        self.assertEqual(serve.for_copy("Read", repo, copy), ["Read"])

    def test_the_copy_is_not_served(self):
        page = self.room / "page.html"
        with mock.patch.object(self.page, "translate_path", lambda _, path: str(self.room / unquote(path).lstrip("/"))):
            folder = self.room / "data/.code-worlds/after"
            folder.mkdir(parents=True)
            for place in (page, folder / "x.html"):
                place.write_text("<script>1</script>")
            for method in ("GET", "HEAD"):
                self.assertEqual(self.send(method=method, path="/page.html").status, 200)
                for path in ("/data/.code-worlds/after/x.html", "/data/%2ecode-worlds/after/x.html", "/data/.CODE-worlds/after/x.html", "/data/./.code-worlds/after/x.html?a=1"):
                    self.assertEqual(self.send(method=method, path=path).status, 403, path)

    def test_only_a_pull_request_that_was_read_can_be_asked_about(self):
        self.pull()
        for change in ("pr-8", "../pr-7", "", 7):
            self.assertEqual(self.send(body={"city": "shop", "change": change, "question": "What?", "about": ""}).status, 400, change)

    def test_the_list_of_pull_requests(self):
        ask = lambda city="shop": self.send(method="GET", path=f"/pulls?city={city}")  # noqa: E731
        self.assertIn("extract.py", json.loads(ask().read())["text"])  # built before the project folder was written down
        (self.room / "data/shop/repo.json").write_text(json.dumps({"path": str(self.repo), "project": str(self.room)}))
        with mock.patch("compare.pulls", return_value=[{"number": 7}]) as asked:
            self.assertEqual(json.loads(ask().read()), {"pulls": [{"number": 7}]})
            asked.assert_called_with(self.repo)
        with mock.patch("compare.pulls", side_effect=compare.Trouble("No sign-in.")):
            answer = ask()
            self.assertEqual((answer.status, json.loads(answer.read())["text"]), (503, "No sign-in."))
        self.assertEqual(ask("../..").status, 400)

    def test_reading_a_pull_request(self):
        (self.room / "data/shop/repo.json").write_text(json.dumps({"path": str(self.repo), "project": str(self.room)}))
        for number in ("7; ls", -1, True, None):
            self.assertEqual(self.send(path="/pulls", body={"city": "shop", "number": number}).status, 400, number)
        self.assertEqual(self.send(path="/pulls", body={"city": "shop", "number": 7}, Origin="https://evil.example").status, 403)
        with mock.patch("serve.subprocess.run", return_value=mock.Mock(returncode=0)) as ran:
            self.assertEqual(json.loads(self.send(path="/pulls", body={"city": "shop", "number": 7}).read()), {"id": "pr-7"})
            self.assertEqual(ran.call_args.args[0][2:], [str(self.room), "7"])
        with mock.patch("serve.subprocess.run", return_value=mock.Mock(returncode=1, stderr="a\nIt is gone.\n")), mock.patch("builtins.print"):
            self.assertEqual(json.loads(self.send(path="/pulls", body={"city": "shop", "number": 7}).read())["text"], "It is gone.")

    def test_walking_through_a_merge(self):
        (self.room / "data/shop/repo.json").write_text(json.dumps({"path": str(self.repo), "project": str(self.room)}))
        for commit in ("main", "--output=x", "a" * 39, 7, ["a" * 40]):
            self.assertEqual(self.send(path="/timeline", body={"city": "shop", "commit": commit}).status, 400, commit)
        with mock.patch("serve.subprocess.run", return_value=mock.Mock(returncode=0)) as ran:
            self.assertEqual(json.loads(self.send(path="/timeline", body={"city": "shop", "commit": "ab" * 20}).read()), {"id": "merge-abababababab"})
            self.assertEqual(ran.call_args.args[0][2:], [str(self.room), "ab" * 20])

    def test_reading_the_timeline(self):
        news = lambda: json.loads(self.send(method="GET", path="/timeline?city=shop").read())  # noqa: E731
        self.page.readings = {}
        self.assertEqual(news(), {"state": "none"})
        ask = lambda **more: self.send(path="/timeline", body={"city": "shop"}, **more)  # noqa: E731
        self.assertIn("extract.py", json.loads(ask().read())["text"])
        (self.room / "data/shop/repo.json").write_text(json.dumps({"path": str(self.repo), "project": str(self.room)}))
        self.assertEqual(ask(Origin="https://evil.example").status, 403)
        self.assertEqual(self.send(path="/timeline", body={"city": "../.."}).status, 400)
        (self.room / "timeline.py").write_text("import pathlib, sys, time\nprint('step 2 of 5', flush=True)\nhere = pathlib.Path(sys.argv[1])\nwhile not (here / 'go').exists(): time.sleep(0.02)\n"
                                               "if (here / 'bad').exists(): print('left out x'); sys.exit('No history.')\n")
        with mock.patch("serve.HERE", self.room), mock.patch("builtins.print"):
            self.assertEqual(json.loads(ask().read()), {"state": "reading", "done": 2, "of": 5})
            first = self.page.readings["shop"]
            ask().read()
            self.assertIs(self.page.readings["shop"], first)  # one at a time
            (self.room / "go").touch()
            first.ended.wait(5)
            self.assertEqual(news(), {"state": "ready"})
            (self.room / "bad").touch()
            self.assertEqual(json.loads(ask().read()), {"state": "failed", "text": "No history."})

    def test_a_pull_request_that_is_opened_is_recorded_if_the_city_has_voices(self):
        (self.room / "data/shop/repo.json").write_text(json.dumps({"path": str(self.repo), "project": str(self.room)}))
        with mock.patch("serve.subprocess.run", return_value=mock.Mock(returncode=0)) as ran, mock.patch("serve.shutil.which", return_value="/bin/it"):
            serve.record(self.room / "data/shop", "pr-7")
            ran.assert_not_called()
            (self.room / "data/shop/voices").mkdir()
            (self.room / "data/shop/voices/index.json").write_text("{}")
            self.send(path="/pulls", body={"city": "shop", "number": 7}).read()
            until = time.monotonic() + 5
            while ran.call_count < 2 and time.monotonic() < until:
                time.sleep(0.01)
            self.assertEqual(ran.call_args.args[0][3:], ["shop", "pr-7"])

    def test_the_people_a_pull_request_changes_get_their_lines_and_are_recorded_again(self):
        made, ran = self.room / "data/shop/changes/pr-7", []
        made.mkdir(parents=True)
        (made / "world.json").write_text("{}")

        def run(command, **_):
            ran.append(Path(command[1]).name)
            if writes:
                (made / "world.json").write_text('{"new": 1}')
            return mock.Mock(returncode=0, stderr="")
        with mock.patch("serve.subprocess.run", side_effect=run), mock.patch("serve.record", side_effect=lambda *_: ran.append("record")):
            for writes, change, expected in ((True, "pr-7", ["record", "introduce.py", "record"]), (False, "pr-7", ["record", "introduce.py"]), (True, "plan-1", ["record"]), (True, "pr-8", ["record"])):
                ran.clear()
                serve.give_words(self.room / "data/shop", change)
                self.assertEqual(ran, expected)

    # ---- plans ----
    def planning(self, **more):
        """Ask for a plan, with plan.py replaced. Returns what the page was told."""
        (self.repo / "shop").mkdir(exist_ok=True)
        (self.room / "city.json").write_text(json.dumps({"root": "shop"}))
        (self.room / "data/shop/repo.json").write_text(json.dumps({"path": str(self.repo), "project": str(self.room)}))
        with mock.patch.object(self.page, "draw", lambda *_: self.trouble):
            return self.news(path=more.pop("path", "/plan"), body={"city": "shop", **more})

    trouble = ""

    def kept(self, id_):
        return json.loads((self.room / f"data/shop/plans/{id_}.json").read_text())

    def test_a_plan_is_made_altered_and_written_out(self):
        told = self.planning(ask="Add tax")
        self.assertEqual([n["text"] for n in told[:-1]], ["Drawing up the plan", "Drawing it in the city"])
        id_, ran = told[-1]["id"], json.loads(self.log.read_text())
        self.assertRegex(id_, r"^plan-\d{8}-\d{6}-[0-9a-f]{4}$")
        self.assertEqual((ran["args"][ran["args"].index("--tools") + 1], ran["cwd"]), ("Read,Grep,Glob", str(self.repo)))
        self.assertIn("--restricted", ran["args"])
        self.planning(ask="Round it", id=id_)
        ran = json.loads(self.log.read_text())
        self.assertEqual(ran["args"][ran["args"].index("--resume") + 1], SESSION)
        for part in ("Add tax", "Round it", "shop/tax.py"):
            self.assertIn(part, ran["asked"])
        self.assertEqual((self.kept(id_)["version"], [a["ask"] for a in self.kept(id_)["asks"]]), (2, ["Add tax", "Round it"]))
        spec = self.planning(path="/spec", id=id_)[-1]["spec"]
        self.assertEqual((spec["text"], spec["version"], spec["strangers"]), ("# Tax\nIn `shop/tax.py` and `shop/no.py`.", 2, ["shop/no.py"]))
        self.assertEqual(self.kept(id_)["spec"], spec)
        listed = json.loads(self.send(method="GET", path="/plans?city=shop").read())["plans"]
        self.assertEqual([(p["id"], p["title"], p["version"], p["spec"]) for p in listed], [(id_, "Tax", 2, True)])
        self.assertEqual(list(self.repo.rglob("*.*")), [])  # nothing is written to the repository

    def test_a_plan_is_recorded_when_it_is_made_altered_or_opened(self):
        with mock.patch("serve.record") as recorded:
            id_ = self.planning(ask="Add tax")[-1]["id"]
            self.planning(ask="Round it", id=id_)
            with mock.patch("serve.subprocess.run", return_value=mock.Mock(returncode=0)):
                self.send(path="/plans", body={"city": "shop", "id": id_}).read()
            until = time.monotonic() + 5
            while recorded.call_count < 3 and time.monotonic() < until:
                time.sleep(0.01)
            self.assertEqual(recorded.call_args_list, [mock.call(self.room / "data/shop", id_)] * 3)
            self.trouble = "No room."
            self.planning(ask="Another")
            self.assertEqual(recorded.call_count, 3)

    def test_a_conversation_that_is_gone_is_no_hindrance(self):
        id_ = self.planning(ask="Add tax")[-1]["id"]
        self.assertEqual(self.planning(ask="You forgot", id=id_)[-1], {"kind": "done", "id": id_, "text": ""})
        self.assertNotIn("--resume", json.loads(self.log.read_text())["args"])

    def test_a_plan_that_fails_leaves_things_as_they_were(self):
        self.assertEqual(self.planning(ask="nothing")[-1], {"kind": "done", "text": "Adds tax."})
        self.assertIn("isn't signed in", self.planning(ask="signed out")[-1]["text"])
        id_ = self.planning(ask="Add tax")[-1]["id"]
        self.trouble = "No room."
        self.assertEqual(self.planning(ask="Round it", id=id_)[-1], {"kind": "error", "text": "No room."})
        self.assertEqual(self.kept(id_)["version"], 1)
        self.planning(ask="Another")
        self.assertEqual(len(list((self.room / "data/shop/plans").iterdir())), 1)

    def test_only_plans_that_are_there_can_be_named(self):
        id_ = self.planning(ask="Add tax")[-1]["id"]
        for path, body in (("/plan", {"ask": " "}), ("/plan", {"ask": 3}), ("/plan", {"ask": "x", "id": "../../cities"}), ("/plan", {"ask": "x", "id": "plan-2"}), ("/spec", {}), ("/plans", {"id": 7}), ("/plan", {"ask": "x", "city": ".."})):
            self.assertEqual(self.send(path=path, body={"city": "shop", **body}).status, 400, (path, body))
        self.assertEqual(self.send(path="/plan", body={"city": "shop", "ask": "x"}, Origin="https://evil.example").status, 403)
        with mock.patch("serve.subprocess.run", return_value=mock.Mock(returncode=0)) as ran:
            self.assertEqual(json.loads(self.send(path="/plans", body={"city": "shop", "id": id_}).read()), {"id": id_})
            self.assertEqual(ran.call_args.args[0][2:], [str(self.room), id_])
        with mock.patch("serve.subprocess.run", return_value=mock.Mock(returncode=1, stderr="a\nIt is gone.\n")), mock.patch("builtins.print"):
            self.assertEqual(json.loads(self.send(path="/plans", body={"city": "shop", "id": id_}).read())["text"], "It is gone.")

    def test_the_page_is_asked_for_afresh_each_time(self):
        self.assertEqual(self.send(method="GET", path="/index.html").getheader("Cache-Control"), "no-cache")

    def test_what_went_wrong_is_said_in_words(self):
        self.assertIn("isn't signed in", self.news("signed out")[0]["text"])
        self.assertIn("Something new", self.news("strange")[0]["text"])
        self.assertIn("stopped before", self.news("stops")[0]["text"])
        (self.room / "data/shop/repo.json").unlink()
        self.assertIn("extract.py", self.news()[0]["text"])
        self.page.claude = None
        self.assertIn("isn't installed", self.news()[0]["text"])

    def test_an_old_claude_code_is_passed_over(self):
        for name, version in (("old", "2.0.31"), ("new", "2.1.248"), ("newer", "2.2.0")):
            (self.room / name).mkdir()
            (self.room / name / "claude").write_text(f"#!/bin/sh\necho '{version} (Claude Code)'\n")
            (self.room / name / "claude").chmod(0o755)
        path = lambda *names: os.pathsep.join(str(self.room / n) for n in names)  # noqa: E731
        self.assertEqual(serve.find_claude(path("old", "new", "newer")), (str(self.room / "new/claude"), ""))
        self.assertIn("2.0.31", serve.find_claude(path("old"))[1])
        self.assertEqual(serve.find_claude(path("nowhere")), (None, serve.MISSING))

    def test_claude_stops_when_you_walk_away(self):
        answer = self.send("wait")
        while not self.log.exists() or not self.log.read_text():
            time.sleep(0.05)
        pid = json.loads(self.log.read_text())["pid"]
        answer.close()
        for _ in range(100):
            if not alive(pid):
                return
            time.sleep(0.1)
        self.fail("still running")

    def settings(self, folder, permissions):
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "settings.json").write_text(json.dumps({"permissions": permissions}))

    def test_private_files_stay_private(self):
        own = self.room / "own"
        self.settings(own, {"deny": ["Read(/notes/**)", "Read"]})
        self.settings(self.repo / ".claude", {"deny": ["Read(/billing/**)", "Read(./plans)", "Read(//etc/**)"]})
        kept = serve.kept_private(self.repo, own)
        self.assertEqual(kept[:5], [f"Read(/{own}/notes/**)", "Read", f"Read(/{self.repo}/billing/**)", "Read(./plans)", "Read(//etc/**)"])
        self.assertIn("Read(.env)", kept)

    def test_your_settings_are_found_where_claude_code_keeps_them(self):
        own = self.room / "elsewhere"
        self.settings(own, {"deny": ["Read(/notes/**)"]})
        with mock.patch.dict(os.environ, {"CLAUDE_CONFIG_DIR": str(own)}):
            self.assertEqual(serve.kept_private(self.repo)[0], f"Read(/{own}/notes/**)")

    def test_nothing_is_asked_when_settings_cannot_be_read(self):
        for wrong in (None, {"deny": None}, {"deny": [3]}):
            self.settings(self.repo / ".claude", wrong)
            self.assertIn(str(self.repo / ".claude/settings.json"), self.news()[0]["text"])
        (self.repo / ".claude/settings.json").write_text("{")
        self.assertIn(str(self.repo / ".claude/settings.json"), self.news()[0]["text"])
        self.assertFalse(self.log.exists())


def alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


if __name__ == "__main__":
    unittest.main()
