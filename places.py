"""Remember where everything stands, so a city keeps its shape while its code changes.

Each district has rows of plots, and each module gets a plot with some room to grow. places.json in the project folder
keeps them between builds. A plot never moves or changes size: a building that has filled its plot only grows taller.
A new module takes a plot left by one that is gone, then free ground at the end of a row, then a new row. Only a new row, a new district or a
new square can push what is north of it, and then everything there keeps its order. Delete places.json to lay the city out afresh.
"""

import math

AVENUE = 14  # width of the central street, metres
BLOCK = 104  # how far a district reaches from the avenue
STREET = 6.5  # between rows of buildings
GAP = 1.6  # between neighbours
ROW = BLOCK - 4  # how long a row can be
SPARE = 15  # left free at the end of each row of a new district, for modules that come later
SHALLOW = 2 / 3  # how much of its depth a new building may give up to fit in a row that is there already


SCALE = 2  # which way of sizing the plots in places.json were made for. 1 grew with the square root of the length
LEAST, MOST = 16, 4096  # lines. Anything shorter is as small as the first, and anything longer as large as the second


def size(lines: int) -> float:
    """How large a unit is, from 0 to 1. Each doubling of its code is one equal step, eight in all, so nothing is lost beside a giant and no giant takes over."""
    return min(1.0, max(0.0, math.log2(max(lines, 1) / LEAST) / math.log2(MOST / LEAST)))


def footprint(lines: int) -> tuple[float, float]:
    side = 4.4 + 7.6 * size(lines)
    return round(side, 2), round(side * 0.86, 2)


def height(lines: int) -> float:
    return round(3.8 + 11.2 * size(lines), 2)


def plot(lines: int) -> tuple[float, float]:
    """The ground a new module gets: enough for twice its length, which is the same step for a short one and a long one."""
    return footprint(2 * lines)


def fits(lines: int, width: float, depth: float) -> bool:
    w, d = footprint(lines)
    return w <= width and d * SHALLOW <= depth


def side_order(bands: list, side: str) -> list:
    """What someone passes on one side of the avenue. Squares are on both."""
    return [name for band in bands for name in ([f"plaza {band['plaza']}"] if "plaza" in band else band.get(side, []))]


class Places:
    def __init__(self, saved: dict):
        self.bands = saved.get("bands", [])
        self.resized = bool(saved.get("rows")) and saved.get("scale", 1) != SCALE  # those plots are the wrong size now, so only the order of the districts is kept
        if self.resized:
            saved = {}
        self.starts = dict(saved.get("starts", {}))  # how far north each district and square begins
        self.rows = {name: [{"depth": r["depth"], "plots": [list(p) for p in r["plots"]]} for r in rows] for name, rows in saved.get("rows", {}).items()}
        self.pushed, self.reordered = [], False  # districts that had to move in this build, and whether all were placed again

    def saved(self) -> dict:
        return {"scale": SCALE, "bands": self.bands, "starts": self.starts, "rows": self.rows}

    def settle(self, bands: list) -> None:
        """Use this order from now on. If what was there before now comes in another order, only the plots inside each district are kept."""
        ids = [{k: b[k] for k in ("plaza", "west", "east") if k in b} for b in bands]
        old, new = ({s: side_order(b, s) for s in ("west", "east")} for b in (self.bands, ids))
        both = {n for names in old.values() for n in names} & {n for names in new.values() for n in names}
        if any([n for n in old[s] if n in both] != [n for n in new[s] if n in both] for s in old):
            self.starts, self.reordered = {}, True
        self.bands = ids

    def start(self, name: str, free: float) -> float:
        """Where a district or square begins: where it was, or further north if that ground is taken. North is negative."""
        before = self.starts.get(name)
        at = round(free if before is None else min(free, before), 2)
        if before is not None and at != before:
            self.pushed.append(name)
        self.starts[name] = at
        return at

    def assign(self, name: str, lines: dict, grow: bool = True) -> list:
        """Give every module of a district a plot. lines holds the length of each module.

        Without grow no row is added, so nothing further north can move. Returns the modules there was no room for."""
        without = []
        limit = ROW if name in self.rows else ROW - SPARE
        rows = self.rows.setdefault(name, [])
        housed = {p[0] for row in rows for p in row["plots"]}
        for key in sorted(set(lines) - housed, key=lambda k: (-lines[k], k)):
            left = [(p[1], i, p) for i, row in enumerate(rows) for p in row["plots"] if p[0] not in lines and fits(lines[key], p[1], row["depth"])]
            if left:
                min(left, key=lambda found: found[:2])[2][0] = key
                continue
            width, depth = plot(lines[key])
            for row in rows:
                if sum(w + GAP for _, w in row["plots"]) + width <= limit and fits(lines[key], width, row["depth"]):
                    row["plots"].append([key, width])
                    break
            else:
                if grow:
                    rows.append({"depth": depth, "plots": [[key, width]]})
                else:
                    without.append(key)
        return without

    def build(self, name: str, lines: dict, sign: int, top: float) -> tuple[dict, float]:
        """Where each building of a district stands, and where the district ends. sign is -1 west of the avenue and 1 east of it."""
        out, cursor = {}, top - 2
        for row in self.rows[name]:
            front, x = cursor - STREET, 0.0  # doors line up on the street
            for key, width in row["plots"]:
                if key in lines:
                    w, d = footprint(lines[key])
                    w, d = min(w, width), min(d, row["depth"])
                    out[key] = {"x": round(sign * (AVENUE / 2 + 3 + x + width / 2), 2), "z": round(front - d / 2, 2), "w": w, "d": d,
                                "h": height(lines[key])}
                x += width + GAP
            cursor = front - row["depth"]
        return out, round(cursor - 3, 2)
