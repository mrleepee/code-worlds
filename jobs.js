// What everyone in the city knows about their job. All of it comes from world.json, and nothing here draws anything.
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

// Everyone begins with "I ..." or "I am responsible for ...". introduce.py has Claude write those lines. Without them, this turns a description into one.
const DOES = new Set(`accept add adjust aggregate analyse analyze annotate append apply ask assemble assert assess assign attach await batch begin bind bring build bump cache calculate call cancel capture carry catch check choose chunk classify clean clear close collapse collect combine
compare compile compute configure confirm connect construct consume convert copy count create cut decide decode decorate dedupe deduplicate define delete derive describe deserialize detect determine disable discard dispatch display divide download draw drop dump embed emit enable encode enforce enrich ensure enqueue
escape estimate evaluate examine exchange execute expand export expose extend extract fail feed fetch fill filter find finish fix flag flatten flush follow force format forward gather generate get give go grab group guess guard handle hash hide hold identify ignore import increment index infer initialise initialize inject insert inspect install invalidate invoke issue iterate join keep
label launch lay leave let link list listen load locate lock log look lower make map mark match measure merge migrate mount move normalise normalize notify obtain open order pack pad paint parse pass patch perform persist pick place play poll populate post prepare print probe process produce promote provide prune publish pull purge push put query queue raise rank read rebuild receive recompute reconstruct record recover redact redirect reduce refresh register reject release reload remove rename render
repair repeat replace report request reset resolve restore resume retrieve retry return reuse revoke rewrite roll rotate route run sample sanitise sanitize save say scan schedule score search seed select send serialise serialize serve set settle setup shift show shut sign skip sleep slice sort spawn split start stop store stream strip submit subtract summarise summarize swap sync take tell test tokenise tokenize total trace track train transform translate traverse trigger trim truncate try turn unlock unpack update upgrade upload upsert use validate verify visit wait walk warn watch work wrap write yield
act adapt advance alias allow alter anchor approximate archive associate attempt authenticate authorise authorize avoid back block borrow broadcast change clamp clone coerce commit complete consider constrain contain continue contribute control coordinate correct cover customise customize declare delegate deliver demonstrate deny do document drive drain encapsulate enter establish expect expire explain factor finalise finalize forget fall function grant guarantee guide hint honour hook imply implement indicate inform inherit instantiate instruct instrument intercept interpolate interpret intersect introduce involve limit maintain manage manipulate mask mimic mix mock model modify monitor multiply name negate negotiate offer operate optimise optimize output override own pop poke prefer prefix prevent propagate protect prove quote reach reconcile refer reflect refuse regenerate rely remember reorder represent require resize respond revert reverse rewind satisfy see separate share simulate specify spell stage state store stringify subclass substitute supply support suppress suspend switch tag terminate toggle treat undo unwrap wire align dispose erase redefine reinitialise reinitialize rollback shorten shrink`.split(/\s+/));
const THING = new Set('about against are as at by for from in is of on or per used was when where which who with'.split(' ')); // after one of these, "Result of ..." and "Score for ..." are things, not something one does
const FINDS = new Set('assert check confirm determine detect ensure expect guarantee indicate prove report require say show signal tell test validate verify'.split(' ')); // "Check that ..." is something one does, and "Record that ..." a thing
const BOTH = new Set('attempt batch cache call change charge check chunk claim count display draw filter flag format guard guess hash index issue label list lock log map match measure model mount order pack pad patch place plan process query queue record report request roll route sample scan schedule score search sign stream support swap test trace track train transform trigger upgrade use walk warp watch wrap'.split(' ')); // a thing too: "Test client" and "Cache key", but "Cache the key" and "Cache results"
const SMALL = new Set('a all an any each every how one the these this those two what when where whether which who whose why'.split(' '));
const NAMED = new Set([...SMALL, 'both', 'if', 'it', 'its', 'no', 'some', 'that', 'their', 'them', 'to']);
const verbOf = (word) => [word, word.replace(/s$/, ''), word.replace(/es$/, ''), word.replace(/ies$/, 'y')].find((w) => DOES.has(w));
/** What a description says, as its owner would begin: "Return the total." is "I return the total." and "The total." is "I am responsible for this: the total." */
export function mine(text) {
  if (!text || /^I(['’]m)?\s/.test(text)) return text;
  const given = text.match(/^Given ([^.,]+), ([a-z]+) ([^.]+)\.([^]*)$/);
  if (given && verbOf(given[2])) return `I ${verbOf(given[2])} ${given[3]}, given ${given[1]}.${given[4]}`;
  const how = text.match(/^([A-Z][a-z]+ly)\s+(?=[a-z])/)?.[1].toLowerCase(), adverb = how && how !== 'only' && !DOES.has(how) ? text.match(/^\S+\s+/)[0] : '';
  const [, first, rest] = text.slice(adverb.length).match(/^(\S+)\s*([^]*)$/), word = first.toLowerCase(), next = rest.match(/^[\w-]+/)?.[0].toLowerCase() ?? '';
  if (/^(raised|used|called)$/.test(word) && /^(by|if|to|when|for|as|in)$/.test(next)) return `I am ${word} ${rest}`;
  const verb = !rest || !/^[A-Za-z]+$/.test(first) || (first.length > 1 && first === first.toUpperCase()) ? null : verbOf(word), then = rest.match(/^(?:and|or) ([a-z]+)/)?.[1];
  const does = verb && (next === 'that' ? FINDS.has(verb) : next === 'for' ? /^(ask|check|look|prepare|search|wait|watch)$/.test(verb) : next === 'and' || next === 'or' ? then && verbOf(then) : !THING.has(next) && (verb !== word || !BOTH.has(verb) || !next || NAMED.has(next) || /[^s]s$/.test(next)));
  if (!does) return `I am responsible for this: ${!adverb && SMALL.has(word) ? word : adverb + first}${rest && ` ${rest}`}`;
  // "Loads the app and returns it": what follows in the same sentence is done by the same one
  const [, one, after] = rest.match(/^([^]*?(?:\.\s|$))([^]*)$/), same = verb === word ? one : one.replace(/((?:^|, |\s)(?:and |or |then |but )|, )([a-z]+s)(?= (?:a|an|all|any|each|every|if|it|its|no|one|the|their|them|these|this|to|whether)\b)/g, (all, join, w) => (DOES.has(w) || !verbOf(w) ? all : join + verbOf(w)));
  return `I ${adverb.toLowerCase()}${verb} ${same}${after}`;
}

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
  group(title, people, all = null) { return people.length ? [{ title, more: Math.max(0, people.length - MOST), all, people: people.slice(0, MOST) }] : []; }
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
  /** A line that introduce.py had a model write, which one, and what it was written from, so that nobody takes it for the authors' own words. */
  written([text, from, by = 'Claude']) {
    const who = /^claude/i.test(by) ? by : `${by}, a model on the computer that built this city,`;
    return { text, note: from === 'doc' ? `The description in the code, reworded by ${who.replace(/,$/, '')}` : `Written by ${who} from the code. The authors left no description` };
  }
  askModule(id, q) {
    const m = this.modules[id], front = this.front(id);
    if (q === JOB) {
      const code = m.doc ? null : m.job?.code ?? null, own = m.doc ? ended(opening(m.doc)) : m.job?.a;
      if (m.says) return { ...this.written(m.says), code };
      const plain = `I am responsible for ${this.short(id)}. ${m.fns.length ? `In here ${m.fns.length === 1 ? 'is' : 'are'} ${count(m.fns.length, 'function or class', 'functions and classes')}, and the one asked for most is ${nameOf(front[0].f)}.` : 'There are no functions here. Whatever this file does, it does as soon as it is loaded.'}`;
      return { text: own ? mine(own) : plain, code };
    }
    if (q === HOW) {
      const known = front.filter((r) => r.by), routes = m.fns.filter((f) => f.via), methods = m.fns.filter((f) => f.k !== 'class').length;
      if (!m.fns.length) return { text: `There are no functions here, only ${count(m.lines, 'line')} that run when the file is loaded.`, code: { module: id, a: 1, b: m.lines } };
      const top = known[0] ?? front[0], steps = this.steps(id, top.i), lines = [];
      lines.push(known.length ? `Others mostly come here for ${listed(known.slice(0, 3).map((r) => nameOf(r.f)))}.` : routes.length ? `Nobody else in the code calls my functions by name. They are started from outside, by ${this.doors(routes.map((f) => f.via))}.` : 'I found no calls into this building from anywhere else.');
      if (top.f.d) lines.push(`${nameOf(top.f)}: ${ended(opening(top.f.d, 200))}`);
      lines.push(steps.length ? `Reading down its code, it calls ${this.spoken(steps)}.` : top.f.k === 'class' ? `It has ${count(m.fns.filter((f) => f.o === top.f.n).length, 'method')}.` : 'It does that without calling on anyone else that I can see.');
      if (methods > 1) lines.push(`${count(methods, 'function')} work in here. Go in and ask them.`);
      return { text: lines.join(' '), code: this.place(id, top.i), groups: this.group('Ask one of them', front.filter((r) => r.f.k !== 'class').slice(0, MOST).map((r) => ({ ref: { kind: 'fn', id, fn: r.i }, name: nameOf(r.f), at: '', why: r.by ? `called from ${count(r.by, 'other building')}` : r.f.via ? `started by ${r.f.via}` : count(r.f.b - r.f.a + 1, 'line'), code: null }))) };
    }
    if (q === WHO) {
      const callers = m.in.map((c) => [c, this.reason(c, id)]).sort((a, b) => b[1].n - a[1].n), called = m.out.map((c) => [c, this.reason(id, c)]).sort((a, b) => b[1].n - a[1].n);
      const keepers = [...this.named('module', id), ...this.servers(m.libs ?? [])].filter((p, i, all) => all.findIndex((o) => o.ref.id === p.ref.id) === i);
      const text = m.in.length + m.out.length ? `${m.in.length ? count(m.in.length, 'building calls on me', 'buildings call on me') : 'No other building calls on me'}, and ${m.out.length ? `I call on ${m.out.length}` : 'I call on none'}. ${m.in.length + m.out.length > 1 ? 'Those I deal with most come first.' : ''}`.trim()
        : `No other building here imports me, and I import none.${m.libs?.length ? ` I use ${listed(m.libs.slice(0, 4))}, from outside the city.` : ''}`;
      return { text, groups: [...this.group('They call on me', callers.map(([c, r]) => this.asPerson(c, r.text, r.code)), id), ...this.group('I call on them', called.map(([c, r]) => this.asPerson(c, r.text.startsWith('takes') || r.text === 'imports it' ? r.text.replace('takes', 'I take').replace('imports it', 'I import it') : r.text, r.code)), id), ...this.group('Keepers I deal with', keepers)] };
    }
    const reach = this.above(id, [...m.fns.keys()]);
    if (!m.in.length) {
      const doors = this.doors(m.fns.map((f) => f.via).filter(Boolean));
      return { text: doors ? `Nothing else in the code imports me, but ${doors} would stop working.` : `Nothing else in the package imports me, so no other building would notice. ${m.exported ? 'I am meant to be run or imported from outside, so whoever does that would.' : 'I may still be run directly, by a person or a script.'}` };
    }
    const far = new Set([...m.in, ...reach.modules]).size, doors = this.doors(reach.doors);
    return { text: `${some(m.in.map((c) => this.short(c)), 4)} would break first, because they import me.${far > m.in.length ? ` Follow the calls back from there and it is ${far} of the ${Object.keys(this.modules).length} buildings.` : ''}${doors ? ` From outside you would notice it at ${doors}.` : ''} ${m.tests ? `${count(m.tests, 'test file')} would tell you.` : 'No test imports me, so no test would tell you.'}`, groups: [] };
  }

  // ---- someone at a workbench ----
  takes(f) { const p = f.p ?? []; return `${p.length ? `I take ${some(p, 6)}` : 'I take nothing'}${f.r && f.r !== 'None' && f.r !== '()' ? `, and give back ${f.r}` : ''}.`; }
  askFunction(id, at, q) {
    const m = this.modules[id], f = m.fns[at], code = this.place(id, at), isType = f.k === 'class', methods = m.fns.map((g, i) => [g, i]).filter(([g]) => g.o === f.n);
    const callers = this.callers.get(`${id}|${at}`) ?? [];
    if (q === JOB) return f.says ? { ...this.written(f.says), code } : { text: mine(ended(opening(f.d))) || `I am responsible for ${nameOf(f)}. ${isType ? `I am a ${f.w ?? 'class'} with ${count(methods.length, 'method')}.` : this.takes(f)}`, code };
    if (q === HOW) {
      const steps = this.steps(id, at), size = `It is ${count(f.b - f.a + 1, 'line')} of code.`;
      if (isType) return { text: `${methods.length ? `My work is done by ${count(methods.length, 'method')}: ${some(methods.map(([g]) => g.n), 6)}.` : 'I have no methods. I only hold values together.'} ${size}`, code };
      return { text: `${this.takes(f)} ${steps.length ? `Reading down the code, I call ${this.spoken(steps)}.` : 'I call no other function in the city that I can be sure of.'} ${size}`, code };
    }
    const person = ([c, i]) => (i < 0 ? this.asPerson(c, 'calls me when it is loaded', null) : { ref: { kind: 'fn', id: c, fn: i }, name: nameOf(this.modules[c].fns[i]), at: c === id ? 'in this building' : this.short(c), why: opening(this.modules[c].fns[i].d, 90), code: null });
    if (q === WHO) {
      const steps = this.steps(id, at), text = [f.via && `I am started from outside, by ${f.via}.`, callers.length ? `${count(callers.length, 'function calls', 'functions call')} me.` : !f.via && 'I found no call to me in the code, though there may be one that can\'t be read from it.', steps.length ? `I call on ${steps.length}.` : 'I call on nobody else here.'].filter(Boolean).join(' ');
      return { text, groups: [...this.group('They call on me', callers.map(person)), ...this.group('I call on them', steps.map((s) => person([s.id, s.fn])))] };
    }
    const reach = this.above(id, isType ? [at, ...methods.map(([, i]) => i)] : [at]), doors = this.doors([...new Set([f.via, ...reach.doors].filter(Boolean))]);
    if (!reach.fns) return { text: f.via ? `${f.via} would stop working. Nothing else in the code calls me.` : 'I know of nobody who calls me, so I can\'t say. Search for my name before you take me out.', code };
    return { text: `${count(reach.fns, 'function needs me', 'functions need me')}, directly or through others${reach.modules.size ? `, in ${count(reach.modules.size, 'other building')}` : ', all in this building'}.${doors ? ` From outside you would notice it at ${doors}.` : ''}`, code };
  }

  // ---- a runner between two buildings ----
  askRunner({ from, to }, q) {
    const r = this.reason(from, to), a = this.short(from), b = this.short(to);
    if (q === JOB) return { text: r.n ? `I am responsible for the way from ${a} to ${b}. There, ${r.main}, and I carry the call.${r.n > 1 ? ` There ${r.n > 2 ? `are ${r.n - 1} more calls` : 'is one more call'} like it.` : ''}` : `I am responsible for the way from ${a} to ${b}. The first ${r.text.replace('imports it', 'imports the second')}, and I bring it back.`, code: r.code };
    return { text: 'Only the two buildings I run between.', groups: this.group('My two ends', [this.asPerson(from, 'I set out from here', r.code), this.asPerson(to, 'I am sent here', null)]) };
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
    const size = mine.length ? `That is ${count(mine.length, 'building')} in ${count(ward.districts.length, 'district')}: ${listed(ward.districts.map((d) => this.districts.get(d).label))}.` : '';
    if (q === PLACE || (q === JOB && p.leads)) return { text: `${q === JOB ? 'I am responsible for ' : ''}${ward.name}. ${ward.about} ${size}`.replaceAll('  ', ' ').trim() };
    if (q === JOB) return { text: `I am responsible for ${p.of} here.` };
    if (q === HOW) {
      const busy = [...mine].sort((a, b) => this.modules[b].in.length - this.modules[a].in.length)[0], big = [...mine].sort((a, b) => this.modules[b].lines - this.modules[a].lines)[0], libs = ward.uses.slice(0, 4).map(([lib, n]) => `${lib} (${count(n, 'building')})`);
      const text = `${libs.length ? `From outside the city we use ${listed(libs)}.` : 'We use nothing from outside the city.'}${this.modules[busy].in.length ? ` The building most others depend on is ${this.short(busy)}, with ${this.modules[busy].in.length}.` : ''} The largest is ${this.short(big)}, with ${count(this.modules[big].lines, 'line')}.`;
      return { text, groups: this.group('Where to start', [...new Set([busy, big])].map((id) => this.asPerson(id, opening(this.modules[id].doc || this.modules[id].job?.a, 110), null))) };
    }
    const colleague = ({ kind, id, why, code }) => { const { who, of } = kind === 'module' ? { who: this.short(id), of: this.district(id).label } : this.who(kind === 'borough' ? { kind: 'cast', id: this.lead(id).id } : { kind, id }); return { ref: { kind, id }, name: who, at: kind === 'borough' ? this.boroughs.get(id).name : of, why, code }; };
    const direct = p.with.map(colleague), known = new Set(direct.map((d) => d.ref.id)), groups = this.group(p.leads && !direct.length ? '' : 'Every day', direct);
    if (ref.kind === 'cast') {
      const others = this.named('cast', ref.id).filter((o) => !known.has(o.ref.id)); groups.push(...this.group('They come to me', others));
      const users = Object.entries(this.modules).filter(([id, m]) => !known.has(id) && m.libs?.some((l) => p.serves.includes(l))).sort((a, b) => b[1].in.length - a[1].in.length).map(([id, m]) => this.asPerson(id, `uses the ${listed(m.libs.filter((l) => p.serves.includes(l)))} library`, null));
      groups.push(...this.group('They use what I keep', users));
    }
    if (p.leads) {
      const { on, by } = this.neighbours(p.borough), line = (e, other) => ({ ref: { kind: 'borough', id: other }, name: this.boroughs.get(other).name, at: this.lead(other)?.name ?? '', why: `${count(e.imports, 'import')}, such as ${this.short(e.best.id)} using ${this.short(e.best.to)}`, code: null });
      groups.push(...this.group('Boroughs that depend on us', on.filter((e) => this.lead(e.a)).map((e) => line(e, e.a))), ...this.group('Boroughs we depend on', by.filter((e) => this.lead(e.b)).map((e) => line(e, e.b))));
    }
    if (groups.length) return { text: 'These are the ones I deal with. Pick one and I\'ll take you there.', groups };
    // Nobody is named, so the code has to say it: whom someone at a building works beside, or what a lead has in their own borough.
    if (p.module) return { text: `I work at ${this.short(p.module)}, so with its keeper, and with whoever that building deals with.`, groups: [...this.group('In this building', [this.asPerson(p.module, opening(this.modules[p.module].doc || this.modules[p.module].job?.a, 110), null)]), ...this.askModule(p.module, WHO).groups.map((g) => ({ ...g, title: { 'They call on me': 'They call on this building', 'I call on them': 'This building calls on them' }[g.title] ?? 'Keepers it deals with' }))] };
    if (p.leads && mine.length) {
      const { on, by } = this.neighbours(p.borough), busiest = [...mine].sort((a, b) => this.modules[b].in.length - this.modules[a].in.length);
      return { text: `${on.length + by.length ? '' : 'No other borough imports anything of ours, and we import nothing of theirs. '}I work with the keepers in my own borough. ${mine.length > 1 && this.modules[busiest[0]].in.length ? 'Those that most others depend on come first.' : ''}`.trim(), groups: this.group('In my borough', busiest.map((id) => this.asPerson(id, this.modules[id].in.length ? `${count(this.modules[id].in.length, 'building depends', 'buildings depend')} on it` : 'no other building imports it', null))) };
    }
    return { text: 'I can\'t name anyone in particular. The city found nobody in the code who works with me directly.', groups };
  }
}
