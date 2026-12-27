// Which way a program went for each combination of inputs, and what a change of input does to that. Nothing here draws anything.
// The recording comes from record_paths.py. A step is { id, kind: 'call' | 'gate' | 'end', ... }, in the order things first happened.
const GONE_BOTH = 'both';
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

export class Forks {
  constructor(recording) {
    Object.assign(this, recording);
    this.reached = Object.fromEntries(Object.entries(this.runs).map(([key, run]) => [key, new Map(run.steps.filter((s) => s.gate).map((s) => [s.gate, s.went]))]));
    this.ways = new Map();                                            // every way each gate went, in any run
    for (const at of Object.values(this.reached)) for (const [gate, went] of at) this.ways.set(gate, new Set([...(this.ways.get(gate) ?? []), ...Object.keys(went)]));
    /** The gates that an input can turn: some runs went one way there, and others another. */
    this.turning = Object.keys(this.gates).filter((gate) => new Set(Object.values(this.reached).filter((at) => at.has(gate)).map((at) => this.way(at.get(gate)))).size > 1);
    this.told = Object.keys(this.gates).filter((gate) => this.gates[gate].ask);
  }

  key(chosen) { return this.inputs.map((i) => chosen[i.id]).join('|'); }
  chosen(key) { return Object.fromEntries(key.split('|').map((id, i) => [this.inputs[i].id, id])); }
  first() { return this.key(Object.fromEntries(this.inputs.map((i) => [i.id, i.choices[0].id]))); }
  choice(input, id) { return this.inputs.find((i) => i.id === input).choices.find((c) => c.id === id); }

  /** One word for where a gate sent the run: 'yes', 'no', a case, or 'both' if it was asked more than once and the answers differed. */
  way(went) { const all = Object.keys(went ?? {}); return all.length > 1 ? GONE_BOTH : all[0] ?? null; }
  /** The doors a gate has: yes and no, or one for each case that was seen. */
  doors(gate) {
    const { kind } = this.gates[gate];
    return kind === 'match' ? [...this.ways.get(gate)] : ['yes', 'no'];
  }
  went(key, gate) { return this.reached[key].get(gate) ?? null; }

  /** The run as a story: whom it called on, the gates a person has described, and how it ended. */
  story(key) {
    const run = this.runs[key], steps = [];
    for (const s of run.steps) {
      if (s.from) steps.push({ id: `${s.from} > ${s.to}`, kind: 'call', module: s.to, ...s, why: this.calls?.[`${s.from} > ${s.to}`] ?? '' });
      else if (this.gates[s.gate].ask) steps.push({ id: s.gate, kind: 'gate', module: this.gates[s.gate].module, went: s.went, way: this.way(s.went), about: this.gates[s.gate] });
    }
    return [...steps, { id: 'end', kind: 'end', module: run.end.at?.module ?? this.start, way: `${run.end.how}: ${run.end.text}`, end: run.end, printed: run.printed }];
  }

  /** What another choice of inputs did to the story: a mark for each step now, the steps that no longer happen, and how many other gates turned. */
  compare(before, now) {
    if (!before || before === now) return { marks: new Map(), gone: [], quiet: 0 };
    const was = new Map(this.story(before).map((s) => [s.id, s])), is = this.story(now), marks = new Map();
    for (const s of is) { const old = was.get(s.id); if (!old) marks.set(s.id, 'new'); else if (old.way !== s.way) marks.set(s.id, 'turned'); }
    const here = new Set(is.map((s) => s.id)), quiet = this.turning.filter((g) => !this.gates[g].ask && this.way(this.went(before, g)) !== this.way(this.went(now, g))).length;
    return { marks, gone: [...was.values()].filter((s) => !here.has(s.id)), quiet };
  }

  /** The smallest changes of input that send this gate another way, from where we are. Empty if no recorded input does. */
  turners(key, gate) {
    const way = this.way(this.went(key, gate)), from = key.split('|'), found = [];
    for (const other of Object.keys(this.runs)) {
      const next = this.way(this.went(other, gate));
      if (next === null || next === way) continue;
      const to = other.split('|'), change = this.inputs.flatMap((i, n) => (to[n] === from[n] ? [] : [{ input: i.id, choice: to[n], label: i.choices.find((c) => c.id === to[n]).label }]));
      found.push({ key: other, way: next, change });
    }
    const least = Math.min(...found.map((f) => f.change.length));
    return found.filter((f) => f.change.length === least);
  }

  /** The places that a run goes past, for drawing it: a list of { id, module } or { id, module, gate, door }. */
  stops(key) {
    const out = [{ id: 'start', module: this.start }];
    for (const s of this.story(key)) {
      if (s.kind === 'gate') for (const door of this.doors(s.id).filter((d) => s.went[d])) out.push({ id: `${s.id} ${door}`, step: s.id, module: s.module, gate: s.id, door });
      else out.push({ id: s.kind === 'end' ? `end ${s.module} ${s.end.how}` : `at ${s.module}`, step: s.id, module: s.module, end: s.end });
    }
    return out;
  }
}

/** Whether a piece of code is still where it was when the runs were recorded. */
export function stillThere(gate, lines) {
  const near = lines.slice(gate.line - 1, gate.line + 12).join(' ').replace(/\s+/g, ' ');
  return near.includes(gate.text) || same([gate.kind], ['match']) && near.includes(gate.text.replace(/^match /, ''));
}
