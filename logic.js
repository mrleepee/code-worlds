// The logic of one function as a map of roads: where it forks, where it goes round, where it ends, and which way a real call went.
// record_paths.py reads the steps from the source and records the calls. Nothing here draws anything.
//
// A block is a list of items, laid one after another going forward. An item is one of
//   { t: 'do', lines, calls }              something it does
//   { t: 'end', how, text }                return, raise, continue, break, or 'finish' at the end of the function
//   { t: 'back' }                          the end of a loop's body, which goes round again
//   { t: 'fork', kind, ways }              if, match, try and loops: a way is { sign, key, body, road, out }
const COL = 24, DO = 6, FORK = 10, MERGE = 4, END = 6, LANE = 3;
export const SIZE = { COL, DO, END };

const ends = (block) => { const last = block.at(-1); return Boolean(last) && (last.t === 'end' || last.t === 'back' || (last.t === 'fork' && !last.joins)); };
/** Does this lead out of the loop around it with a break? Loops further in have breaks of their own. */
const breaks = (steps) => steps.some((s) => (s.t === 'end' ? s.how === 'break' : s.t === 'loop' ? breaks(s.other) : [...(s.ways ?? []), ...(s.caught ?? [])].some((w) => breaks(w.body)) || (s.t === 'try' && breaks(s.body))));
const never = (steps) => { const last = steps.at(-1); if (!last) return false; if (last.t === 'end') return true; const ways = waysOf(last); return Boolean(ways) && ways.every((w) => never(w.body)); };

/** The roads that leave a decision. Every one is there, also the one the code leaves unsaid. */
function waysOf(s) {
  if (s.t === 'if') return s.ways.map((w, i) => ({ ...w, sign: i === 0 ? 'THEN' : w.key ? 'ELSE IF' : 'ELSE' }));
  if (s.t === 'match') return [...s.ways.map((w) => ({ ...w, sign: w.text === '_' ? 'ANYTHING ELSE' : `CASE ${w.text}`, a: undefined, text: undefined })), ...(s.ways.some((w) => w.text === '_') ? [] : [{ sign: 'NONE OF THESE', way: null, body: [] }])];
  if (s.t === 'try') return [{ sign: 'TRY', body: s.body }, ...s.caught.map((c) => ({ ...c, sign: `IF ${c.text} HAPPENS`, handles: true }))];
  if (s.t === 'loop') return [{ sign: s.kind === 'for' ? 'FOR EACH' : 'WHILE IT IS SO', body: [...s.body, { t: 'back' }], round: true }, { sign: 'WHEN DONE', body: s.other }];
  return null;
}

/** Steps as they were read, made into a block. When only one road goes on, what follows is built along that road, so the map spreads like the choices do. */
function build(steps) {
  const out = [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i], ways = waysOf(s);
    if (!ways) { out.push({ ...s }); if (s.t !== 'do') break; continue; }
    const rest = steps.slice(i + 1), broken = s.t === 'loop' && breaks(s.body), open = ways.filter((w) => !w.round && !never(w.body)), along = !broken && open.length === 1;
    if (along) open[0].body = [...open[0].body, ...rest];
    const item = { t: 'fork', kind: s.t, key: s.key, a: s.a ?? ways[0].a, b: s.b, text: s.text ?? ways[0].text ?? '', say: s.say ?? ways[0].say, calls: s.calls ?? ways[0].calls, ways: ways.map((w) => ({ ...w, body: build(w.body) })) };
    if (s.t === 'try') item.text = '';
    item.joins = broken || item.ways.some((w) => !ends(w.body)); item.broken = broken;
    out.push(item);
    if (along || !item.joins) break;
  }
  return out;
}

// ---- where everything goes: x to the right, y forward ----
// Each block knows the boxes it covers, so one road can be moved up close to the next without their touching.
const box = (x0, x1, y0, y1) => ({ x0, x1, y0, y1 });
const moved = (boxes, x, y) => boxes.map((b) => box(b.x0 + x, b.x1 + x, b.y0 + y, b.y1 + y));
/** How far right the second set has to go to clear the first. */
const clear = (left, right) => { let by = 0; for (const a of left) for (const b of right) if (a.y0 < b.y1 && b.y0 < a.y1) by = Math.max(by, a.x1 - b.x0); return by; };

function measure(block) {
  let y = 0; const boxes = [];
  for (const item of block) {
    item.y = y;
    if (item.t === 'do') { boxes.push(box(-COL / 2, COL / 2, y, y + DO)); y += DO; } else if (item.t === 'fork') { boxes.push(...moved(item.boxes = spread(item), 0, y)); y += item.h; } else { const h = item.t === 'back' ? LANE : END; boxes.push(box(-COL / 2, COL / 2, y, y + h)); y += h; }
  }
  block.h = y; return boxes;
}
function spread(item) {
  const placed = []; let axis = 0;
  for (const w of item.ways) {
    const own = measure(w.body), shape = [box(-COL / 2, COL / 2, -FORK * 0.6, 0), ...own];
    w.x = placed.length ? clear(placed, shape) : 0;
    placed.push(...moved(shape, w.x, 0));
  }
  axis = (item.ways[0].x + item.ways.at(-1).x) / 2;
  const tall = Math.max(...item.ways.map((w) => w.body.h)), top = FORK + tall + LANE;
  for (const w of item.ways) w.x -= axis;
  item.top = top; item.h = item.joins ? top + MERGE : top;
  const boxes = [box(-COL / 2, COL / 2, 0, FORK), box(item.ways[0].x - 1, item.ways.at(-1).x + 1, FORK * 0.4, FORK), ...moved(placed, -axis, FORK)];
  if (item.joins || item.kind === 'loop') boxes.push(box(Math.min(...item.ways.map((w) => w.x)) - 1, Math.max(...item.ways.map((w) => w.x)) + 1, top - LANE, item.h));
  if (item.kind === 'loop') { item.lane = Math.min(...boxes.map((b) => b.x0)) - 2; boxes.push(box(item.lane - 1.5, 0, 0, top)); }
  return boxes;
}

export class Logic {
  /** `about` is one of the maps that record_paths.py wrote. */
  constructor(about) {
    Object.assign(this, about);
    const steps = never(about.steps) ? about.steps : [...about.steps, { t: 'end', how: 'finish', a: about.b, b: about.b, text: '' }];
    this.block = build(steps); this.roads = []; this.nodes = [];
    const boxes = measure(this.block);
    this.bounds = { x0: Math.min(...boxes.map((b) => b.x0)), x1: Math.max(...boxes.map((b) => b.x1)), y0: 0, y1: Math.max(...boxes.map((b) => b.y1)) };
    this.place(this.block, 0, 0, null);
  }
  road(points) { const id = this.roads.length; this.roads.push({ id, points: points.filter(([x, y], i) => !i || x !== points[i - 1][0] || y !== points[i - 1][1]) }); return id; }
  /** `side` says which way there is room for a label: -1 left, 1 right. */
  node(item, x, y, side = 0) { item.id = this.nodes.length; this.nodes.push({ id: item.id, x, y, item, side }); }
  place(block, x, y0, loop, side = 0) {
    for (const item of block) {
      const y = y0 + item.y;
      if (item.t === 'do') { item.road = this.road([[x, y], [x, y + DO]]); this.node(item, x, y + DO / 2); continue; }
      if (item.t === 'fork') { this.placeFork(item, x, y, loop); continue; }
      if (item.t === 'end' && !['continue', 'break'].includes(item.how)) { item.road = this.road([[x, y], [x, y + END / 2]]); this.node(item, x, y + END / 2, side); continue; }
      // Round again, or out of the loop: up past everything in it, then along
      const up = loop.y + loop.top - 1.5, mid = y + (item.t === 'back' ? 0 : END / 2);
      item.road = this.road(item.how === 'break' ? [[x, y], [x, up], [loop.x, loop.y + loop.top + MERGE]] : [[x, y], [x, up], [loop.x + loop.lane, up], [loop.x + loop.lane, loop.y + 1.5], [loop.x, loop.y + 1.5]]);
      if (item.t === 'end') this.node(item, x, mid);
    }
  }
  placeFork(item, x, y, loop) {
    this.node(item, x, y + 1.5);
    const inner = item.kind === 'loop' ? { x, y, top: item.top, lane: item.lane } : loop;
    for (const w of item.ways) {
      const at = x + w.x, end = y + FORK + w.body.h;
      w.road = this.road([[x, y], [x, y + 1.5], [at, y + FORK * 0.62], [at, y + FORK]]); w.at = { x: at, y: y + FORK * 0.74 };
      this.place(w.body, at, y + FORK, w.round ? inner : loop, Math.sign(Math.round(w.x)));
      if (!ends(w.body)) w.out = this.road([[at, end], [at, y + item.top], [x, y + item.top + MERGE]]);
    }
  }

  /** Follow a recorded call: every road in the order it was taken, what was passed, and how many decisions had been made by then. */
  walk(call) {
    const OUT = 'an error leaves for a finally, or the end of a with';
    const seen = [], lines = new Set(), events = call.went.map(([n, way, line]) => [n < 0 ? OUT : `${this.module}|${n}`, way, line]), handlers = []; let end = null;
    const STOP = {}, jump = (key) => ({ jump: key }), all = events.length;
    const go = (road, item, way = null) => { seen.push({ road, node: item?.id ?? null, way, after: all - events.length }); };
    const stop = (how, item) => { end = { how, node: item?.id ?? null }; throw STOP; };
    /** An error comes next. Go to the road that catches it, or stop here. */
    const raised = (item) => {
      const line = events.length ? events[0][2] : call.error, at = events.findIndex(([key]) => handlers.includes(key));
      if (events[0]?.[0] === OUT && events[at]?.[2] === line) events.splice(0, at);     // what a finally asked on the way there is not on the map
      if (handlers.includes(events[0]?.[0])) throw jump(events[0][0]);
      stop(line === call.error ? 'error' : 'lost', item);
    };
    const error = () => (events.length ? events[0][0] === OUT || handlers.includes(events[0][0]) : Boolean(call.error)), from = (a, b) => { const line = events.length ? events[0][2] : call.error; return a <= line && line <= b; };
    const failed = (a, b, item) => { if (error() && from(a, b)) raised(item); };
    const ask = (key, item) => {
      if (error()) raised(item);
      if (!events.length) stop(call.cut ? 'cut' : 'lost', item);
      const [next, way] = events[0]; if (next !== key) stop('lost', item);
      events.shift(); return way;
    };
    const take = (item, way, run) => { go(way.road, item, way); const how = run(way.body); if (how === 'next' && way.out !== undefined) go(way.out, null); return how; };
    const run = (block) => {
      for (const item of block) {
        if (item.t === 'back') { go(item.road, null); return 'back'; }
        if (item.t === 'do') { go(item.road, item); for (const l of item.lines) { for (let n = l.a; n <= l.b; n++) lines.add(n); failed(l.a, l.b, item); } continue; }
        if (item.t === 'end') {
          go(item.road, item); for (let n = item.a; n <= item.b; n++) lines.add(n);
          failed(item.a, item.b, item); if (item.how === 'raise' && error()) raised(item);
          if (item.how === 'continue') return 'back';
          if (item.how === 'break') return 'break';
          stop(item.how, item);
        }
        const how = fork(item); if (how !== 'next') return how;
      }
      return 'next';
    };
    const fork = (item) => {
      if (item.a) lines.add(item.a);
      if (item.kind === 'if') {
        for (const w of item.ways) { if (w.key) { lines.add(w.a); if (!ask(w.key, item)) continue; } return take(item, w, run); }
      }
      if (item.kind === 'match') { failed(item.a, item.b, item); const way = events[0]?.[0] === item.key ? events.shift()[1] : null; return take(item, item.ways.find((w) => w.way === way) ?? item.ways.at(-1), run); }
      if (item.kind === 'try') {
        const own = item.ways.filter((w) => w.handles).map((w) => w.key), depth = handlers.length; handlers.push(...own);
        const caught = (key) => { handlers.length = depth; events.shift(); const w = item.ways.find((q) => q.key === key); lines.add(w.a); return take(item, w, run); };
        try { const how = take(item, item.ways[0], run); if (own.includes(events[0]?.[0])) return caught(events[0][0]); handlers.length = depth; return how; } catch (e) { if (own.includes(e.jump)) return caught(e.jump); handlers.length = depth; throw e; }
      }
      const [round, done] = item.ways;
      while (ask(item.key, item)) { const how = take(item, round, run); if (how === 'break') return 'next'; if (how !== 'back') return how; }
      return take(item, done, run);
    };
    // A decision this map has no road for was left out by the recorder, so every event has its place here.
    try { run(this.block); } catch (e) { if (e !== STOP) throw e; }
    /** Where a call was made from here: the step with that line, or the decision that needed the answer. */
    const callAt = (after, line, first = 0) => {
      const on = ({ node }) => { const { item } = this.nodes[node]; return (item.lines ?? [item]).some((l) => l.a <= line && line <= (l.b ?? l.a)); };
      let i = seen.findIndex((s, n) => n >= first && s.after === after && s.node !== null && !s.way && on(s));
      if (i < 0) i = seen.findIndex((s, n) => n >= first && s.after > after && s.way);
      return i < 0 ? seen.length - 1 : i;
    };
    return { callAt, seen, end, lines, roads: new Set(seen.map((s) => s.road)), nodes: new Set(seen.map((s) => s.node).filter((n) => n !== null)) };
  }
}

/** Every combination of the inputs, and what each does in each function. */
export class Runs {
  constructor(recording) {
    Object.assign(this, recording); this.logics = new Map(); this.walks = new Map(); this.trails = new Map();
    // Functions to go into on the way: an input changes the path in them, or in something they call. Small helpers can be set aside in paths.json.
    const aside = new Set(this.aside ?? []); this.worth = new Set(Object.keys(this.maps).filter((fn) => this.inputs.some((i) => this.matters(i.id, fn)) && !aside.has(fn)));
    for (let more = true; more;) {
      more = false;
      for (const { trail = [] } of Object.values(this.runs)) for (const [fn, , above] of trail) if (above !== null && this.worth.has(fn) && !this.worth.has(trail[above][0]) && !aside.has(trail[above][0])) { this.worth.add(trail[above][0]); more = true; }
    }
  }
  /** One run from function to function: each call, what called it, and what it called in turn. */
  trail(key) {
    if (!this.trails.has(key)) {
      const steps = this.runs[key].trail.map(([fn, call, above, after, line], id) => ({ key, id, fn, call, above, after, line, kids: [] }));
      for (const s of steps) if (s.above !== null) steps[s.above].kids.push(s);
      for (const s of steps) { let at = 0; for (const kid of s.kids) kid.at = at = this.walk(s.fn, s.call).callAt(kid.after, kid.line, at); }
      this.trails.set(key, steps);
    }
    return this.trails.get(key);
  }
  /** The calls this step makes that are worth going into, the same way through the same function only once from one place. */
  doors(step) { const been = new Set(); return step.kids.filter((k) => { const id = `${this.walk(step.fn, step.call).seen[k.at].road} ${k.fn} ${k.call}`; return this.worth.has(k.fn) && !been.has(id) && been.add(id); }); }
  /** The step of another run that stands where this one does: the same turn of the same function, under the same callers.
   *  With `root` and `start`, the same step in both runs, only the callers from there on count. */
  match(step, key, root = null, start = null) {
    const all = this.trail(key), of = this.trail(step.key), tops = (list) => list.filter((k) => k.above === null);
    const find = (s) => { if (root && s.id === root.id && step.key === root.key) return start; const above = s.above === null ? null : find(of[s.above]); if (s.above !== null && !above) return null; const same = (list) => list.filter((k) => k.fn === s.fn); return same(above ? above.kids : tops(all))[same(above ? of[s.above].kids : tops(of)).indexOf(s)] ?? null; };
    return find(step);
  }
  /** Whether a step belongs to the journey that starts at `root`. */
  under(step, root) { const all = this.trail(step.key); for (let s = step; s; s = s.above === null ? null : all[s.above]) if (s === root) return true; return false; }
  /** Where a journey from `root`, seen at `step`, is with another input. They always end up in one journey: when this function is only reached
   *  from elsewhere, the journey starts there. Without a step, this input never gets to the function. */
  follow(root, step, fn, key) {
    const all = this.trail(key), start = root && (this.match(root, key) ?? all.find((s) => s.fn === root.fn)) || null, same = step && (start && root.key === step.key ? this.match(step, key, root, start) ?? this.match(step, key) : this.match(step, key));
    const here = (start && ((same && this.under(same, start) && same) || all.find((s) => s.fn === fn && this.under(s, start)))) || same || all.find((s) => s.fn === fn) || null;
    return { step: here, root: here && !(start && this.under(here, start)) ? here : start };
  }
  /** Where the call `b` first goes another way than `a`, two calls of one function: which leg of b, at which node, and `why` if no gate decided it. */
  turn(a, b) {
    const one = this.walk(a.fn, a.call).seen, two = this.walk(b.fn, b.call).seen, n = Array.from({ length: Math.max(one.length, two.length) }, (_, i) => i).find((i) => one[i]?.road !== two[i]?.road);
    if (n === undefined) return null;
    const last = (seen, at) => seen.slice(0, at + 1).findLast((s) => s.node !== null)?.node ?? null;
    if (n >= two.length) return { at: two.length - 1, node: last(two, two.length - 1), why: 'stops' };
    if (n >= one.length) return { at: n, node: last(one, n), why: 'goes on' };
    if (one[n].way?.handles) return { at: n, node: one[n].node, why: 'no error', error: one[n].way.text };
    return { at: n, node: last(two, n), why: null };
  }
  /** Where two runs part: the first place that goes another way, in whichever function that is. `a` and `b` are the same step in each. */
  part(a, b) {
    const turn = this.turn(a, b), before = (s) => s.kids.filter((k) => this.worth.has(k.fn) && (!turn || k.at <= turn.at)), theirs = before(a), ours = before(b);
    for (let i = 0; i < Math.min(theirs.length, ours.length) && theirs[i].fn === ours[i].fn; i++) { const found = this.part(theirs[i], ours[i]); if (found) return found; }
    return turn && { step: b, was: a, ...turn };
  }
  /** The functions this one goes into, and they in turn. The same function called again from the same one is in it once. */
  tree(steps) {
    const by = new Map(); for (const s of steps) for (const k of s.kids) if (this.worth.has(k.fn)) by.set(k.fn, [...(by.get(k.fn) ?? []), k]);
    return [...by].map(([fn, all]) => ({ fn, steps: all, kids: this.tree(all) }));
  }
  key(chosen) { return this.inputs.map((i) => chosen[i.id]).join('|'); }
  chosen(key) { return Object.fromEntries(key.split('|').map((id, n) => [this.inputs[n].id, id])); }
  first() { return this.key(Object.fromEntries(this.inputs.map((i) => [i.id, i.choices[0].id]))); }
  label(input, id) { return this.inputs.find((i) => i.id === input).choices.find((c) => c.id === id).label; }
  logic(fn) { if (!this.logics.has(fn)) this.logics.set(fn, new Logic(this.maps[fn])); return this.logics.get(fn); }
  walk(fn, call) { const id = `${fn} ${call}`; if (!this.walks.has(id)) this.walks.set(id, this.logic(fn).walk(this.maps[fn].calls[call])); return this.walks.get(id); }
  /** The different calls of a function in one run, in order, with how often each way was gone. */
  calls(key, fn) { const all = this.runs[key].calls[fn] ?? []; return [...new Set(all)].map((call) => ({ call, times: all.filter((c) => c === call).length })); }
  /** Whether this input makes any difference inside a function. */
  matters(input, fn) {
    const n = this.inputs.findIndex((i) => i.id === input), seen = new Map();
    return Object.keys(this.runs).some((key) => { const rest = key.split('|').toSpliced(n, 1).join('|'), now = JSON.stringify(this.runs[key].calls[fn] ?? []), was = seen.get(rest); seen.set(rest, now); return was !== undefined && was !== now; });
  }
  /** The runs that pass here, `kind` being 'roads' or 'nodes'. The nearest to `key` comes first. */
  through(fn, kind, id, key) {
    const from = key.split('|'), far = (k) => k.split('|').filter((c, n) => c !== from[n]).length;
    return Object.keys(this.runs).filter((k) => this.calls(k, fn).some(({ call }) => this.walk(fn, call)[kind].has(id))).sort((a, b) => far(a) - far(b));
  }
}

/** Whether the code still says what it said when the runs were recorded. */
export function same(about, lines) {
  const flat = (s) => s.replace(/\s+/g, ' ').replace(/…$/, '').trim(), here = flat(lines.slice(about.a - 1, about.b).join(' '));
  const texts = []; const read = (part) => { if (Array.isArray(part)) part.forEach(read); else if (part && typeof part === 'object') { if (part.t === 'end' && part.text) texts.push(part.text); if (part.key && part.text) texts.push(part.text.split(' in ')[0]); Object.values(part).forEach(read); } };
  read(about.steps);
  return texts.every((t) => here.includes(flat(t)));
}
