// What everyone knows about their job, whichever world the code stands in: a module is a unit here, not a building. All of it comes from world.json, and nothing here draws anything.
//
// A person is a ref: { kind: 'module', id }, { kind: 'fn', id, fn }, { kind: 'cast', id }, { kind: 'borough', id },
// { kind: 'run', from, to }, { kind: 'crew', id } or { kind: 'guide', id }. ask(ref, question) gives { q, text, groups, code }.
export const JOB = 'What are you responsible for?', HOW = 'How does it work?', WHO = 'Who do you work with directly?', WITHOUT = 'What breaks without you?', PLACE = 'What is this borough?';

const MOST = 6;
export const listed = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
export const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
/** The first few of a long list, and how many more there are. */
export const some = (names, most) => (names.length > most ? `${names.slice(0, most).join(', ')} and ${names.length - most} more` : listed(names));
export const nameOf = (f) => (f.o ? `${f.o}.${f.n}` : f.n);
/** The first paragraph of a description, cut at the end of a sentence if it is long. */
export function opening(doc, most = 380) {
  const text = ((doc ?? '').split('\n\n').find((part) => !part.trim().startsWith('!!!')) ?? '').split('\n').map((l) => l.trim()).join(' ').trim();
  if (text.length <= most) return text;
  const stop = text.lastIndexOf('. ', most);
  return stop > 60 ? text.slice(0, stop + 1) : `${text.slice(0, text.lastIndexOf(' ', most))}…`;
}
export const ended = (text) => (!text || '.!?…:'.includes(text.at(-1)) ? text : `${text}.`);

/** What is said under a line, so that everyone knows where the words come from. */
export const WRITTEN = 'Written by Claude from the code', MADE = 'Put together from the code. Claude hasn’t written this line yet';

export class Jobs {
  constructor(world) {
    this.world = world; this.modules = world.modules;
    this.districts = new Map(world.districts.map((d) => [d.id, d])); this.boroughs = new Map(world.boroughs.map((b) => [b.id, b]));
    this.cast = new Map(world.cast.map((c) => [c.id, c])); this.guides = new Map(world.stories.map((s) => [s.id, s.guide]));
    this.leads = new Map(world.cast.filter((c) => c.leads).map((c) => [c.borough, c]));
    this.callers = new Map(); this.edges = new Map();                    // who calls a function, and which calls join two modules
    for (const [id, m] of Object.entries(this.modules)) {
      const from = (fn, uses) => { for (const [to, at] of uses ?? []) {
        const key = `${to}|${at}`; if (!this.callers.has(key)) this.callers.set(key, []);
        this.callers.get(key).push([id, fn]);
        if (to !== id) { const edge = `${id}|${to}`; if (!this.edges.has(edge)) this.edges.set(edge, []); this.edges.get(edge).push([fn, at]); }
      } };
      m.fns.forEach((f, i) => from(i, f.uses)); from(-1, m.uses);
    }
  }

  // ---- names ----
  short(id) { const m = this.modules[id], file = id.split('/').pop(); return m.name ?? file.slice(0, file.lastIndexOf('.')); }
  district(id) { return this.districts.get(this.modules[id].district); }
  ward(id) { return this.boroughs.get(this.district(id).borough); }
  lead(borough) { return this.leads.get(borough); }

  /** Who this is, for the top of the panel. */
  who(ref) {
    if (ref.kind === 'module') return { who: `Keeper of ${this.short(ref.id)}`, of: `${this.district(ref.id).label}, ${this.ward(ref.id).name}` };
    if (ref.kind === 'fn') return { who: nameOf(this.modules[ref.id].fns[ref.fn]), of: `works in ${this.short(ref.id)}, ${this.district(ref.id).label}` };
    if (ref.kind === 'run') return { who: 'Runner', of: `between ${this.short(ref.from)} and ${this.short(ref.to)}` };
    const p = this.person(ref), ward = ref.kind === 'cast' && this.boroughs.get(p.borough);
    return { who: p.name, of: ward && ward.of !== p.of && ward.name !== p.of ? `${p.of}, ${ward.name}` : p.of };
  }
  person(ref) {
    if (ref.kind === 'cast') return this.cast.get(ref.id);
    if (ref.kind === 'borough') return this.lead(ref.id);
    if (ref.kind === 'guide') return this.guides.get(ref.id);
    const plain = { worker: { name: 'Worker', of: 'a worker', talk: [], with: [] }, visitor: { name: 'Visitor', of: 'someone from outside', talk: [], with: [] } };
    return { ...plain[ref.id], ...this.world.traffic?.crew?.[ref.id] };
  }

  /** The questions this person can answer. The first is always what they are responsible for. */
  questions(ref) {
    if (ref.kind === 'module' || ref.kind === 'fn') return [JOB, HOW, WHO, WITHOUT];
    if (ref.kind === 'run') return [JOB, WHO];
    const p = this.person(ref), said = p.talk.map((t) => t.q);
    return [JOB, ...said.filter((q) => q !== JOB), ...(p.leads && said.length ? [PLACE] : []), ...(p.leads && !said.length && this.boroughs.get(p.borough).districts.length ? [HOW] : []), WHO];
  }

  ask(ref, q) {
    if (ref.kind === 'module') return { q, ...this.askModule(ref.id, q) };
    if (ref.kind === 'fn') return { q, ...this.askFunction(ref.id, ref.fn, q) };
    if (ref.kind === 'run') return { q, ...this.askRunner(ref, q) };
    return { q, ...this.askPerson(ref, q) };
  }

  // ---- why two buildings work together ----
  /** The clearest reason for an import: a call from one function to another, or else the names that are taken. */
  reason(from, to) {
    const calls = this.edges.get(`${from}|${to}`) ?? [];
    if (calls.length) {
      const [a, b] = calls.find(([f]) => f >= 0) ?? calls[0], target = this.modules[to].fns[b], caller = a < 0 ? 'its first lines' : nameOf(this.modules[from].fns[a]);
      const main = `${caller} ${a < 0 ? 'call' : 'calls'} ${nameOf(target)}`;
      return { n: calls.length, main, text: `${main}${calls.length > 1 ? `, and ${count(calls.length - 1, 'more call')}` : ''}`, code: a < 0 ? null : this.place(from, a) };
    }
    const took = this.modules[from].took?.[to] ?? [];
    return { n: 0, text: took.length ? `takes ${listed(took)}` : 'imports it', code: null };
  }
  place(id, fn) { const f = this.modules[id].fns[fn]; return { module: id, a: f.a, b: f.b }; }
  /** People under a heading. `way` is which way the calls go: 'in' if these call on whoever is speaking, 'out' if they are called. `ends` is all of them, for the lines. */
  group(title, people, all = null, way = null) { return people.length ? [{ title, more: Math.max(0, people.length - MOST), all, people: people.slice(0, MOST), ...(way && { way, ends: people.map((p) => p.ref) }) }] : []; }
  asPerson(id, why, code) { return { ref: { kind: 'module', id }, name: this.short(id), at: this.district(id).label, why, code }; }

  /** Those written down as working with this ref, seen from the other side. */
  named(kind, id) {
    return this.world.cast.flatMap((c) => c.with.filter((w) => w.kind === kind && w.id === id).map((w) => ({ ref: { kind: 'cast', id: c.id }, name: c.name, at: c.of, why: `says: “${w.why}”`, code: w.code })));
  }
  /** The keepers of the technologies a module uses itself. */
  servers(libs) {
    return this.world.cast.filter((c) => c.serves.some((l) => libs.includes(l))).map((c) => ({ ref: { kind: 'cast', id: c.id }, name: c.name, at: c.of, why: `I use the ${listed(c.serves.filter((l) => libs.includes(l)))} library`, code: null }));
  }

  // ---- what depends on what ----
  /** Everything that reaches these functions, however many calls away, as far as the code shows. */
  above(id, fns) {
    const seen = new Set(fns.map((f) => `${id}|${f}`)), todo = [...seen];
    while (todo.length) for (const [m, f] of this.callers.get(todo.pop()) ?? []) { const key = `${m}|${f}`; if (!seen.has(key)) { seen.add(key); todo.push(key); } }
    const all = [...seen].map((k) => { const at = k.lastIndexOf('|'); return [k.slice(0, at), Number(k.slice(at + 1))]; });
    return { modules: new Set(all.map(([m]) => m).filter((m) => m !== id)), doors: [...new Set(all.map(([m, f]) => this.modules[m].fns[f]?.via).filter(Boolean))], fns: all.length - fns.length };
  }
  doors(list) { return some(list, 3); }
  /** What a function calls, in the order it is written, each once. */
  steps(id, fn) {
    const seen = new Set(), out = [];
    for (const [to, at] of (fn < 0 ? this.modules[id].uses : this.modules[id].fns[fn].uses) ?? []) { const f = this.modules[to].fns[at], name = nameOf(f); if (!seen.has(name)) { seen.add(name); out.push({ id: to, fn: at, name, f }); } }
    return out;
  }
  /** The steps worth telling: not the tools everybody borrows, nor the types that are only filled in, unless there is nothing else. */
  spoken(steps, most = 5) {
    const main = steps.filter((s) => s.f.k !== 'class' && (this.callers.get(`${s.id}|${s.fn}`)?.length ?? 0) <= 20), told = main.length ? main : steps;
    return some([...new Set(told.map((s) => s.f.n))], most);
  }

  // ---- the keeper of a building ----
  /** The function outsiders come for: the most called from other modules, then the ones with a route or a task, then the longest. */
  front(id) {
    const m = this.modules[id], rank = m.fns.map((f, i) => ({ i, f, by: new Set((this.callers.get(`${id}|${i}`) ?? []).filter(([c]) => c !== id).map(([c]) => c)).size }));
    return rank.sort((a, b) => b.by - a.by || Boolean(b.f.via) - Boolean(a.f.via) || (b.f.uses?.length ?? 0) - (a.f.uses?.length ?? 0) || b.f.b - b.f.a - (a.f.b - a.f.a));
  }
  /** What someone says about their own job: the line that introduce.py had Claude write from the code, or else what the code shows by itself. Never a comment that happens to be in the code. */
  first(one, plain) { return one.says ? { text: one.says[0], note: WRITTEN } : { text: plain, note: MADE }; }
  /** Take over the lines that have been written since this world was read. Returns whether there were any. */
  hear(modules) {
    let any = false; const take = (one, now) => { if (now?.says && one.says?.[0] !== now.says[0]) { one.says = now.says; any = true; } };
    for (const [id, m] of Object.entries(this.modules)) { const now = modules[id]; if (!now) continue; take(m, now); if (now.fns.length === m.fns.length) m.fns.forEach((f, i) => { if (nameOf(f) === nameOf(now.fns[i])) take(f, now.fns[i]); }); }
    return any;
  }
  /** The same in a few words, for beside a name. Nothing if it hasn't been written yet. */
  brief(one, most = 110) { return opening(one.says?.[0], most); }
  askModule(id, q) {
    const m = this.modules[id], front = this.front(id);
    if (q === JOB) {
      const code = m.job?.code ?? null, own = m.job?.a;                     // the second was written for the city, in its city.json
      if (own && !m.says) return { text: /^I(['’]m)?\s/.test(own) ? own : `I am responsible for this: ${own}`, code };
      const plain = `I am responsible for ${this.short(id)}. ${m.fns.length ? `In here ${m.fns.length === 1 ? 'is' : 'are'} ${count(m.fns.length, 'function or class', 'functions and classes')}, and the one asked for most is ${nameOf(front[0].f)}.` : 'There are no functions here. Whatever this file does, it does as soon as it is loaded.'}`;
      return { ...this.first(m, plain), code };
    }
    if (q === HOW) {
      const known = front.filter((r) => r.by), routes = m.fns.filter((f) => f.via), methods = m.fns.filter((f) => f.k !== 'class').length;
      if (!m.fns.length) return { text: `There are no functions here, only ${count(m.lines, 'line')} that run when the file is loaded.`, code: { module: id, a: 1, b: m.lines } };
      const top = known[0] ?? front[0], steps = this.steps(id, top.i), it = top.f.says ? 'It' : nameOf(top.f), lines = [];   // whoever was quoted is "it"
      lines.push(known.length ? `Others mostly come here for ${listed(known.slice(0, 3).map((r) => nameOf(r.f)))}.` : routes.length ? `Nobody else in the code calls my functions by name. They are started from outside, by ${this.doors(routes.map((f) => f.via))}.` : 'I found no calls to me from anywhere else.');
      if (top.f.says) lines.push(`${nameOf(top.f)} says: “${this.brief(top.f, 200)}”`);
      lines.push(steps.length ? `${it} calls ${this.spoken(steps)}, reading down the code.` : top.f.k === 'class' ? `${it} has ${count(m.fns.filter((f) => f.o === top.f.n).length, 'method')}.` : `${it} calls on nobody else that I can see.`);
      if (methods > 1) lines.push(`${count(methods, 'function')} work in here. Go in and ask them.`);
      return { text: lines.join(' '), code: this.place(id, top.i), groups: this.group('Ask one of them', front.filter((r) => r.f.k !== 'class').slice(0, MOST).map((r) => ({ ref: { kind: 'fn', id, fn: r.i }, name: nameOf(r.f), at: '', why: r.by ? `called from ${count(r.by, 'other')}` : r.f.via ? `started by ${r.f.via}` : count(r.f.b - r.f.a + 1, 'line'), code: null }))) };
    }
    if (q === WHO) {
      const callers = m.in.map((c) => [c, this.reason(c, id)]).sort((a, b) => b[1].n - a[1].n), called = m.out.map((c) => [c, this.reason(id, c)]).sort((a, b) => b[1].n - a[1].n);
      const keepers = [...this.named('module', id), ...this.servers(m.libs ?? [])].filter((p, i, all) => all.findIndex((o) => o.ref.id === p.ref.id) === i);
      const text = m.in.length + m.out.length ? `${m.in.length ? count(m.in.length, 'other calls on me', 'others call on me') : 'Nobody else calls on me'} and I call on ${m.out.length ? count(m.out.length, 'other') : 'nobody'}.`
        : `Nobody else here imports me, and I import nobody.${m.libs?.length ? ` I use ${listed(m.libs.slice(0, 4))}, from outside.` : ''}`;
      return { text, groups: [...this.group('They call on me', callers.map(([c, r]) => this.asPerson(c, r.text, r.code)), id, 'in'), ...this.group('I call on them', called.map(([c, r]) => this.asPerson(c, r.text.startsWith('takes') || r.text === 'imports it' ? r.text.replace('takes', 'I take').replace('imports it', 'I import it') : r.text, r.code)), id, 'out'), ...this.group('Keepers I deal with', keepers)] };
    }
    const reach = this.above(id, [...m.fns.keys()]);
    if (!m.in.length) {
      const doors = this.doors(m.fns.map((f) => f.via).filter(Boolean));
      return { text: doors ? `Nothing else in the code imports me, but ${doors} would stop working.` : `Nothing else in the package imports me, so nobody else here would notice. ${m.exported ? 'I am meant to be run or imported from outside, so whoever does that would.' : 'I may still be run directly, by a person or a script.'}` };
    }
    const far = new Set([...m.in, ...reach.modules]).size, doors = this.doors(reach.doors);
    return { text: `${some(m.in.map((c) => this.short(c)), 4)} would break first, because they import me.${far > m.in.length ? ` Follow the calls back from there and it is ${far} of the ${Object.keys(this.modules).length} units.` : ''}${doors ? ` From outside you would notice it at ${doors}.` : ''} ${m.tests ? `${count(m.tests, 'test file')} would tell you.` : 'No test imports me, so no test would tell you.'}`, groups: [] };
  }

  // ---- someone at a workbench ----
  takes(f) { const p = f.p ?? []; return `${p.length ? `I take ${some(p, 6)}` : 'I take nothing'}${f.r && f.r !== 'None' && f.r !== '()' ? `, and give back ${f.r}` : ''}.`; }
  askFunction(id, at, q) {
    const m = this.modules[id], f = m.fns[at], code = this.place(id, at), isType = f.k === 'class', methods = m.fns.map((g, i) => [g, i]).filter(([g]) => g.o === f.n);
    const callers = this.callers.get(`${id}|${at}`) ?? [];
    if (q === JOB) return { ...this.first(f, `I am responsible for ${nameOf(f)}. ${isType ? `I am a ${f.w ?? 'class'} with ${count(methods.length, 'method')}.` : this.takes(f)}`), code };
    if (q === HOW) {
      const steps = this.steps(id, at), size = `It is ${count(f.b - f.a + 1, 'line')} of code.`;
      if (isType) return { text: `${methods.length ? `My work is done by ${count(methods.length, 'method')}: ${some(methods.map(([g]) => g.n), 6)}.` : 'I have no methods. I only hold values together.'} ${size}`, code };
      return { text: `${this.takes(f)} ${steps.length ? `Reading down the code, I call ${this.spoken(steps)}.` : 'I call no other function here that I can be sure of.'} ${size}`, code };
    }
    const person = ([c, i]) => (i < 0 ? this.asPerson(c, 'calls me when it is loaded', null) : { ref: { kind: 'fn', id: c, fn: i }, name: nameOf(this.modules[c].fns[i]), at: c === id ? 'in this unit' : this.short(c), why: this.brief(this.modules[c].fns[i], 90), code: null });
    if (q === WHO) {
      const steps = this.steps(id, at), text = [f.via && `I am started from outside, by ${f.via}.`, callers.length ? `${count(callers.length, 'function calls', 'functions call')} me.` : !f.via && 'I found no call to me in the code, though there may be one that can\'t be read from it.', steps.length ? `I call on ${steps.length}.` : 'I call on nobody else here.'].filter(Boolean).join(' ');
      return { text, groups: [...this.group('They call on me', callers.map(person), null, 'in'), ...this.group('I call on them', steps.map((s) => person([s.id, s.fn])), null, 'out')] };
    }
    const reach = this.above(id, isType ? [at, ...methods.map(([, i]) => i)] : [at]), doors = this.doors([...new Set([f.via, ...reach.doors].filter(Boolean))]);
    if (!reach.fns) return { text: f.via ? `${f.via} would stop working. Nothing else in the code calls me.` : 'I know of nobody who calls me, so I can\'t say. Search for my name before you take me out.', code };
    return { text: `${count(reach.fns, 'function needs me', 'functions need me')}, directly or through others${reach.modules.size ? `, in ${count(reach.modules.size, 'other unit')}` : ', all in this unit'}.${doors ? ` From outside you would notice it at ${doors}.` : ''}`, code };
  }

  // ---- a runner between two buildings ----
  askRunner({ from, to }, q) {
    const r = this.reason(from, to), a = this.short(from), b = this.short(to);
    if (q === JOB) return { text: r.n ? `I am responsible for the way from ${a} to ${b}. There, ${r.main}, and I carry the call.${r.n > 1 ? ` There ${r.n > 2 ? `are ${r.n - 1} more calls` : 'is one more call'} like it.` : ''}` : `I am responsible for the way from ${a} to ${b}. The first ${r.text.replace('imports it', 'imports the second')}, and I bring it back.`, code: r.code };
    return { text: 'Only the two I run between.', groups: this.group('My two ends', [this.asPerson(from, 'I set out from here', r.code), this.asPerson(to, 'I am sent here', null)]) };
  }

  // ---- landmark keepers, borough leads, guides and the crew ----
  /** How boroughs lean on each other: the calls, or else the imports, that cross the line. */
  neighbours(borough) {
    if (!this.across) {
      this.across = new Map();
      for (const [id, m] of Object.entries(this.modules)) for (const to of m.out) {
        const a = this.district(id).borough, b = this.district(to).borough;
        if (a === b) continue;
        const key = `${a}|${b}`, now = this.across.get(key) ?? { a, b, imports: 0, best: null }, calls = this.edges.get(`${id}|${to}`)?.length ?? 0;
        now.imports += 1; if (!now.best || calls > now.best.calls) now.best = { id, to, calls };
        this.across.set(key, now);
      }
    }
    const all = [...this.across.values()].sort((x, y) => y.imports - x.imports);
    return { on: all.filter((e) => e.b === borough), by: all.filter((e) => e.a === borough) };
  }
  askPerson(ref, q) {
    const p = this.person(ref), said = p.talk.find((t) => t.q === q), ward = this.boroughs.get(p.borough), mine = ward?.districts.flatMap((d) => this.districts.get(d).modules) ?? [];
    if (said) return { text: q !== JOB || /^I(['’]m)?\s/.test(said.a) ? said.a : `I am responsible for ${ref.kind === 'cast' ? `${p.of}. ` : 'this: '}${said.a}`, code: said.code };
    const size = mine.length ? `That is ${count(mine.length, 'unit')} in ${count(ward.districts.length, 'district')}: ${listed(ward.districts.map((d) => this.districts.get(d).label))}.` : '';
    if (q === PLACE || (q === JOB && p.leads)) return { text: `${q === JOB ? 'I am responsible for ' : ''}${ward.name}. ${ward.about} ${size}`.replaceAll('  ', ' ').trim() };
    if (q === JOB) return { text: `I am responsible for ${p.of} here.` };
    if (q === HOW) {
      const busy = [...mine].sort((a, b) => this.modules[b].in.length - this.modules[a].in.length)[0], big = [...mine].sort((a, b) => this.modules[b].lines - this.modules[a].lines)[0], libs = ward.uses.slice(0, 4).map(([lib, n]) => `${lib} (${count(n, 'unit')})`);
      const text = `${libs.length ? `From outside we use ${listed(libs)}.` : 'We use nothing from outside.'}${this.modules[busy].in.length ? ` The one most others depend on is ${this.short(busy)}, with ${this.modules[busy].in.length}.` : ''} The largest is ${this.short(big)}, with ${count(this.modules[big].lines, 'line')}.`;
      return { text, groups: this.group('Where to start', [...new Set([busy, big])].map((id) => this.asPerson(id, this.brief(this.modules[id]), null))) };
    }
    const colleague = ({ kind, id, why, code }) => { const { who, of } = kind === 'module' ? { who: this.short(id), of: this.district(id).label } : this.who(kind === 'borough' ? { kind: 'cast', id: this.lead(id).id } : { kind, id }); return { ref: { kind, id }, name: who, at: kind === 'borough' ? this.boroughs.get(id).name : of, why, code }; };
    const direct = p.with.map(colleague), known = new Set(direct.map((d) => d.ref.id)), groups = this.group(p.leads && !direct.length ? '' : 'Every day', direct);
    if (ref.kind === 'cast') {
      const others = this.named('cast', ref.id).filter((o) => !known.has(o.ref.id)); groups.push(...this.group('They come to me', others));
      const users = Object.entries(this.modules).filter(([id, m]) => !known.has(id) && m.libs?.some((l) => p.serves.includes(l))).sort((a, b) => b[1].in.length - a[1].in.length).map(([id, m]) => this.asPerson(id, `uses the ${listed(m.libs.filter((l) => p.serves.includes(l)))} library`, null));
      groups.push(...this.group('They use what I keep', users, null, 'in'));
    }
    if (p.leads) {
      const { on, by } = this.neighbours(p.borough), line = (e, other) => ({ ref: { kind: 'borough', id: other }, name: this.boroughs.get(other).name, at: this.lead(other)?.name ?? '', why: `${count(e.imports, 'import')}, such as ${this.short(e.best.id)} using ${this.short(e.best.to)}`, code: null });
      groups.push(...this.group('Boroughs that depend on us', on.filter((e) => this.lead(e.a)).map((e) => line(e, e.a)), null, 'in'), ...this.group('Boroughs we depend on', by.filter((e) => this.lead(e.b)).map((e) => line(e, e.b)), null, 'out'));
    }
    if (groups.length) return { text: 'These are the ones I deal with. Pick one and I\'ll take you there.', groups };
    // Nobody is named, so the code has to say it: whom someone at a building works beside, or what a lead has in their own borough.
    if (p.module) return { text: `I work at ${this.short(p.module)}, so with its keeper, and with whoever it deals with.`, groups: [...this.group('In this unit', [this.asPerson(p.module, this.brief(this.modules[p.module]), null)]), ...this.askModule(p.module, WHO).groups.map((g) => ({ ...g, title: { 'They call on me': 'They call on this unit', 'I call on them': 'This unit calls on them' }[g.title] ?? 'Keepers it deals with' }))] };
    if (p.leads && mine.length) {
      const { on, by } = this.neighbours(p.borough), busiest = [...mine].sort((a, b) => this.modules[b].in.length - this.modules[a].in.length);
      return { text: `${on.length + by.length ? '' : 'No other borough imports anything of ours, and we import nothing of theirs. '}I work with the keepers in my own borough.`, groups: this.group('In my borough', busiest.map((id) => this.asPerson(id, this.modules[id].in.length ? `${count(this.modules[id].in.length, 'other depends', 'others depend')} on it` : 'nobody else imports it', null))) };
    }
    return { text: 'I can\'t name anyone in particular. I found nobody in the code who works with me directly.', groups };
  }
}
