"""Turn a recording made by record_python.py into something the page can play.

extract.py calls build() for a story that says {"recording": true}. The recording decides when each
stop starts, whom it calls and what the records looked like. The person who wrote the story decides
only the words, and anything they claim that the recording does not show is a problem.
"""
import json
import subprocess
from collections import defaultdict
from pathlib import Path

WRITES = ("CREATE", "MERGE", "SET ", "DELETE")


def lines_of(path: Path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()] if path.exists() else []


class Recording:
    def __init__(self, folder: Path, conf: dict):
        self.folder, self.conf = folder, conf
        self.about = json.loads((folder / "about.json").read_text())
        began, ignore = self.about["began"], set(conf.get("ignore", []))
        found = [r for path in sorted(folder.glob("run-*.jsonl")) for r in lines_of(path) if r["kind"] != "counts" and r["start"] >= began - 0.05]
        self.spans = {(r["pid"], r["id"]): {**r, "at": f"{r['module']}::{r['name']}"} for r in found if r["kind"] == "span"}
        self.edges = []
        for r in found:
            if r["kind"] == "edge":
                above = self.above(r)
                if above and not any(s["at"] in ignore for s in above):
                    self.edges.append({**r, "above": above})
        self.edges.sort(key=lambda e: e["start"])
        self.records = [{**r, "main": r[conf.get("record", "main")]} for r in lines_of(folder / "records.jsonl") if r["kind"] == "records"]

    def above(self, r):
        out, key = [], (r["pid"], r.get("parent"))
        while key in self.spans:
            out.append(self.spans[key])
            key = (key[0], self.spans[key]["parent"])
        return out

    def first(self, selector, after):
        """The earliest call of 'module::name' that starts at or after this moment."""
        return min((s for s in self.spans.values() if s["at"] == selector and s["start"] >= after - 0.001), key=lambda s: s["start"], default=None)


def shown(value, rule):
    """'length' says how long a text is; '%' and '/100' are for scores kept as 0 to 1."""
    if value is None or value == [] or value == "":
        return None
    if rule == "length":
        return f"{value['length'] if isinstance(value, dict) else len(value):,} characters"
    if rule == "score":
        return f"{100 * float(value):.0f} out of 100"
    if rule == "cut":
        return f"{100 * float(value):.0f}% taken off"
    if isinstance(value, dict):
        value = value["starts"]
    if isinstance(value, bool):
        return "Yes" if value else "No"
    return ", ".join(map(str, value)) if isinstance(value, list) else str(value)[:400]


def view(record, groups):
    """What the parcel holds at one moment, in the words of the project's own description."""
    out = []
    for group in groups:
        items = [record["main"]] if "how" not in group else [{**n["props"], "position": n.get("link", {}).get("position", n["props"].get("position"))} for n in record["around"] if n["how"] == group["how"]]
        rows = []
        for item in sorted(items, key=lambda i: (i.get("position") or 0, str(i.get(group.get("name"))))):
            state = next((s for s in group.get("states", []) if all(item.get(k) == v for k, v in s["when"].items())), None)
            facts = [[label, text] for label, field, *rule in group.get("facts", []) if (text := shown(item.get(field), rule[0] if rule else None))]
            if "how" in group or facts:
                rows.append({"key": str(item.get("position") or item.get(group.get("name")) or ""), "name": shown(item.get(group.get("name")), None) or "", "facts": facts,
                             **({"state": state["say"], "tone": state.get("tone", "")} if state else {})})
        if rows:
            out.append({"title": group["title"], "rows": rows})
    return out


def build(folder: Path, conf: dict, story: dict, ships: set, repo: Path, root: str) -> tuple[dict, list]:
    rec, who, problems, stops = Recording(folder, conf), f"story {story['id']}", [], []
    places, after = conf["destinations"], 0
    for i, stop in enumerate(story["stops"]):
        if stop.get("tour"):                          # for the guided walk only: the recording has no moment of its own for it
            continue
        spans = [rec.first(selector, after) for selector in stop.get("seen", [])]
        for selector, span in zip(stop.get("seen", []), spans):
            if span is None:
                problems.append(f'{who}, "{stop["title"]}": {selector} is not in the recording at this point')
        if not stop.get("seen"):
            problems.append(f'{who}, "{stop["title"]}": say what the recording should show, with "seen", or mark it "tour"')
        if any(s is None for s in spans) or not spans:
            continue
        after = min(s["start"] for s in spans)
        stops.append({"stop": i, "start": after, "spans": spans})
    if not stops:
        return {}, problems
    zero, last = stops[0]["start"], max(s["end"] for s in stops[-1]["spans"])
    for here, following in zip(stops, [*stops[1:], None]):
        here["end"] = following["start"] if following else last

    calls, unknown = [], set()
    for e in rec.edges:
        if not zero <= e["start"] <= last:
            continue
        if e["to"] not in places:
            unknown.add(e["to"])
            continue
        calls.append(e)
    problems += [f"{who}: the recording talks to {name}, which recording.json does not describe" for name in sorted(unknown)]

    lanes, lane_of = [], {}
    for selector, name in conf.get("lanes", {}).items():
        together = defaultdict(list)
        for key, s in rec.spans.items():
            if s["at"] == selector and zero <= s["start"] <= last:
                together[s["pid"], s["parent"]].append((s["start"], key, s))
        for family in together.values():
            for n, (_, key, s) in enumerate(sorted(family, key=lambda f: f[:2]), 1):
                lane_of[key] = len(lanes)
                lanes.append({"name": f"{name} lookup {n}", "start": round(s["start"] - zero, 4), "end": round(s["end"] - zero, 4)})
    out_calls = []
    for e in calls:
        lane = next((lane_of[e["pid"], s["id"]] for s in e["above"] if (e["pid"], s["id"]) in lane_of), None)
        out_calls.append({"to": places[e["to"]]["name"], "what": e["what"].split("?")[0][:90], "start": round(e["start"] - zero, 4), "end": round(e["end"] - zero, 4),
                          **({"lane": lane} if lane is not None else {}), **({"failed": e["status"]} if (e.get("status") or 0) >= 400 else {})})

    fields = conf["progress"]
    states, previous = [], None
    writes = [e["end"] for e in rec.edges if e["to"] == "database" and any(w in e["what"] for w in WRITES)]
    prompts = [(e["start"], e) for e in calls if e.get("asked")]
    for r in rec.records:
        s, groups = r["main"], view(r, conf["parcel"])
        for at, e in prompts:
            if at <= r["at"]:
                groups.append(sent(e, conf, s))
        now = {"stage": s.get(fields["stage"]), "progress": s.get(fields["progress"]), "groups": groups}
        if now != previous:
            # The records are looked at many times a second. What is new was there from the last write before the look.
            wrote = max((w for w in writes if w <= r["at"] + 0.002), default=r["at"])
            states.append({"at": round(max(states[-1]["at"] if states else 0, wrote - zero, 0), 4), **now})
            previous = now
    if "arrives" in conf:
        size = (folder / conf["arrives"]["file"]).stat().st_size
        states.insert(0, {"at": 0, "stage": None, "progress": None, "groups": [{"title": conf["arrives"]["title"], "rows": [{"key": "", "name": conf["arrives"]["file"], "facts": [["Size", f"{size / 1000:.0f} kB"]]}]}]})

    ours = set(story.get("stages_ours", []))
    for here in stops:
        stop, inside = story["stops"][here["stop"]], [c for c in calls if here["start"] <= c["start"] < here["end"] or here is stops[-1] and c["start"] == here["end"]]
        real = {places[c["to"]]["ship"] for c in inside if "ship" in places[c["to"]]}
        said = set(stop.get("out", []))
        for name in sorted(said - real):
            problems.append(f'{who}, "{stop["title"]}": says it calls {name}, but the recording does not')
        for name in sorted(real - said):
            problems.append(f'{who}, "{stop["title"]}": the recording calls {name}, and the story does not say so')
        problems += [f"{who}: {name} is called and is not one of the city's ships" for name in sorted(real - ships)]
        from_, to = here["start"] - zero, here["end"] - zero
        during = [s for s, later in zip(states, [*states[1:], {"at": last}]) if s["at"] <= to and later["at"] >= from_]
        if stop["stage"] not in ours and not any(s["stage"] == stop["stage"] and s["progress"] == stop.get("progress") for s in during):
            problems.append(f'{who}, "{stop["title"]}": the recording never shows {stop["stage"]}, {stop.get("progress")}% here')
    asked = {places[c["to"]].get("at") for c in calls}
    for stop in story["stops"]:
        if stop.get("tour") and stop.get("asked") and stop["at"] not in asked:
            problems.append(f'{who}, "{stop["title"]}": nothing in the recording asks {stop["at"]}')

    commit, warn = rec.about["commit"], []
    changed = subprocess.run(["git", "diff", "--name-only", "--relative", commit, "--", "."], cwd=repo / root, capture_output=True, text=True).stdout.split()
    route = {s["module"] for s in rec.spans.values()}
    if set(changed) & route:
        warn = sorted(set(changed) & route)
        print(f"The recording was made at {commit}. {len(warn)} of the modules it passes through have changed since, so record it again: {', '.join(warn[:5])}")
    replay = {"commit": commit, "on": rec.about["on"], "with": conf.get("input", ""), "changed": len(warn), "length": round(last - zero, 4),
              "stops": [{"stop": s["stop"], "start": round(s["start"] - zero, 4), "end": round(s["end"] - zero, 4)} for s in stops],
              "places": {p["name"]: {k: p[k] for k in ("at", "ship") if k in p} for p in places.values()}, "calls": out_calls, "lanes": lanes, "states": states}
    return replay, problems


def sent(edge, conf, main):
    """The part of the paper that a language model was given, without our own instructions round it."""
    body = json.loads(edge["asked"])
    content = body["messages"][0]["content"]
    text = content if isinstance(content, str) else content[0]["text"]
    start, end = conf["model"]["from"], conf["model"]["to"]
    text = text.split(start, 1)[-1].rsplit(end, 1)[0]
    text = "\n".join(line.rstrip() for line in text.strip().splitlines())
    whole = main.get(conf["model"]["whole"])
    return {"title": conf["model"]["title"], "rows": [{"key": "", "name": "", "facts": [["Given", f"{len(text):,} characters"], ["The whole text", shown(whole, "length")]], "text": text}]}
