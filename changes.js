// What a pull request changes, and what the people in the city can say about it. compare.py worked it out from the two versions of the
// code. Nothing here draws anything; works.js does that.
//
// A person is a ref, as in jobs.js. ask(ref) gives { q, text, groups, code }. Code that changed is { diff, path, a, b, was }.
import { JOB, count, listed, nameOf, opening, some } from './jobs.js';

export const CHANGE = 'What does this change for you?', SUMMARY = 'What is this pull request for, what does it change overall, and where should I look first?';
export const KINDS = { new: 'New', gone: 'Removed', changed: 'Changed' };
const TEST = /(^|[_./])(tests?|spec)([_./]|$)/;
const LANGUAGE = /^([A-Z]|server-side)/, sort = (n, what) => (LANGUAGE.test(what) ? `${n} in ${what}` : count(n, what));
/** Why a file has no building: `title` for the list, and `text` to explain it. `plain` files hold no code, so nothing is missing. */
const WITHOUT = {
  plain: () => ['Not code, so no building', 'A building shows the functions in a file, and these have none. Their changes are here to read.'],
  unknown: () => ['Code the city can’t read yet', 'The city has no reader for this language, so it can’t show what is in these files.'],
  unset: () => ['Code this city isn’t set to show', 'The city can read this language, but hasn’t been told to. Add it to “language” in city.json and build the city again.'],
  outside: (root) => ['Code outside this city', `The city is drawn from ${root === '.' ? 'one folder' : root}, and these files are somewhere else in the repository.`],
  skipped: () => ['Code in folders the city leaves out', 'These are in folders for tests, for finished builds or for other people’s code.'],
  broken: () => ['Code that can’t be read', 'There is a mistake in how these files are written, or something so new that the city doesn’t know it.'],
  passes: () => ['Files that only pass names on', 'They hold no functions of their own. The routes go straight to the buildings behind them.'],
  large: () => ['Files too large to read', 'These are over 1 MB, or only point at another file.'],
};
const day = (text) => new Date(text).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export class Changes {
  constructor(world, jobs) {
    this.world = world; this.jobs = jobs; this.change = world.change; this.modules = world.change.modules; this.touched = world.change.touched;
    this.routes = new Map(world.change.routes.map((r) => [`${r.from}|${r.to}`, r]));
    this.noun = this.change.number ? 'pull request' : 'change';
  }

  // ---- what there is ----
  /** 'new', 'gone', 'changed' or 'words'; 'near' for a building that stays the same but relies on something that doesn't; or null. */
  status(id) { return this.modules[id]?.status ?? (this.touched[id] ? 'near' : null); }
  of(status) { return Object.keys(this.modules).filter((id) => this.modules[id].status === status); }
  route(from, to) { return this.routes.get(`${from}|${to}`); }
  /** Where runners go: along the routes that are new or changed. */
  out(id) { return this.change.routes.filter((r) => r.from === id && r.status !== 'gone').map((r) => r.to); }
  altered(id, i) { return this.modules[id]?.status === 'new' && !this.modules[id].was ? { i, status: 'new' } : this.modules[id]?.fns.find((f) => f.i === i) ?? null; }
  relies(id, i) { return this.touched[id]?.find((t) => t.fn === i) ?? null; }
  /** Those elsewhere that rely on a change in this building. */
  leaning(id) { return Object.entries(this.touched).filter(([other]) => other !== id).flatMap(([other, all]) => all.filter((t) => t.end?.[0] === id).map((t) => [other, t])); }
  weight(id) { return this.leaning(id).filter(([other]) => !TEST.test(other)).length; }
  /** The buildings to visit: those the most others rely on first, not counting tests, then those that change the most, and tests last. */
  get stops() {
    const rank = (id) => [TEST.test(id) ? 1 : 0, -this.weight(id), -((this.modules[id].plus ?? 0) + (this.modules[id].minus ?? 0))];
    return Object.keys(this.modules).filter((id) => this.modules[id].status !== 'words').map((id) => [rank(id), id]).sort(([a, x], [b, y]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || x.localeCompare(y)).map(([, id]) => id);
  }
  /** The changed lines of a building, or of one function in it. */
  code(id, f = null) {
    const { diff } = this.modules[id] ?? {}; if (!diff) return null;
    const at = f && f.i !== undefined ? this.world.modules[id].fns[f.i] : null;
    return { diff, path: `${this.world.root === '.' ? '' : `${this.world.root}/`}${id}`, ...(at && { a: at.a, b: at.b }), ...(f?.was && { was: f.was }) };
  }
  name(id, i) { return i < 0 ? `the first lines of ${this.jobs.short(id)}` : nameOf(this.world.modules[id].fns[i]); }

  /** The files that have no building, put together by why. Code comes first, because that is what is missing. */
  get without() {
    const order = Object.keys(WITHOUT).toSorted((a, b) => (a === 'plain') - (b === 'plain')), size = (f) => (f.plus ?? 0) + (f.minus ?? 0);
    const all = Map.groupBy(this.change.elsewhere, (f) => (WITHOUT[f.why] ? f.why : 'plain'));
    return order.filter((why) => all.has(why)).map((why) => { const [title, text] = WITHOUT[why](this.world.root); return { why, title, text, files: all.get(why).toSorted((a, b) => size(b) - size(a)) }; });
  }
  /** What kinds of files these are, such as '2 documents' and '1 in Go'. */
  sorts(files) { return [...Map.groupBy(files, (f) => f.is ?? 'other file')].map(([what, all]) => sort(all.length, what)); }

  // ---- Claude's own summary, from what was measured ----
  get standing() {
    const { state, on, draft } = this.change;
    return state === 'merged' ? `Merged on ${day(on)}` : state === 'open' ? `A proposal, not merged${draft ? ', still a draft' : ''}` : state === 'closed' ? 'Closed without being merged' : state === 'committed' ? `Committed on ${day(on)}` : 'A comparison of two versions';
  }
  /** The first thing its author wrote that reads as a sentence. */
  get said() {
    const plain = (this.change.body ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/```[\s\S]*?```/g, '').split(/\n\s*\n/).map((p) => p.trim())
      .find((p) => p && !/^(#|_Requested|🤖|[-*] |\d+\. |\||>|https?:|!\[|<)/u.test(p));
    return plain ? opening(plain.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*`]/g, ''), 320) : '';
  }
  summary() {
    const { change } = this, [first] = this.stops, short = (id) => this.jobs.short(id), all = Object.values(this.touched).flat(), lines = [];
    lines.push(`${change.author ? `By ${change.author}. ` : ''}${this.standing}.${this.said ? ` The author says: “${this.said}”` : ''}`);
    const built = [['new', 'new'], ['changed', 'changed'], ['gone', 'taken down'], ['unread', 'that can’t be read in the new version'], ['words', 'with only its words changed']].flatMap(([s, text]) => { const ids = this.of(s); return ids.length ? [`${ids.length} ${text} (${some(ids.map(short), 4)})`] : []; });
    lines.push(built.length ? `Buildings: ${listed(built)}.` : 'No building in this city changes.');
    const routes = Object.entries(KINDS).flatMap(([s, text]) => { const n = change.routes.filter((r) => r.status === s).length; return n ? [`${n} ${text.toLowerCase()}`] : []; });
    lines.push(routes.length ? `Routes between them: ${listed(routes)}.` : 'No route between them changes.');
    if (all.length) lines.push(`${count(all.length, 'function or class', 'functions and classes')} in ${count(Object.keys(this.touched).length, 'building')} ${all.length === 1 ? 'stays' : 'stay'} the same but ${all.length === 1 ? 'relies' : 'rely'} on something that changes.`);
    const plain = this.without.filter((g) => g.why === 'plain').flatMap((g) => g.files), code = this.without.filter((g) => g.why !== 'plain');
    if (plain.length) lines.push(`Not code, so without a building: ${listed(this.sorts(plain))}.`);
    for (const g of code) lines.push(`${g.title}: ${listed(this.sorts(g.files))}, such as ${g.files[0].path}. ${g.text}`);
    if (first) { const n = this.weight(first); lines.push(`I’d look first at ${short(first)}, ${n ? `because ${count(n, 'function')} elsewhere ${n === 1 ? 'relies' : 'rely'} on what changes there` : 'where the most lines change'}.`); }
    return lines.join('\n');
  }

  // ---- what people say ----
  /** What someone is asked first. */
  begins(ref) { return ref.kind === 'guide' ? null : CHANGE; }
  ask(ref) { return { q: CHANGE, groups: [], code: null, ...this.answer(ref) }; }
  answer(ref) {
    if (ref.kind === 'module') return this.askModule(ref.id);
    if (ref.kind === 'fn') return this.askFunction(ref.id, ref.fn);
    if (ref.kind === 'run') return this.askRoute(ref.from, ref.to);
    const p = ref.kind === 'cast' ? this.jobs.cast.get(ref.id) : null;
    if (p?.module) return this.askModule(p.module);
    if (p?.leads) return this.askBorough(p.borough);
    if (p?.serves?.length) {
      const users = Object.keys(this.modules).filter((id) => this.world.modules[id].libs?.some((l) => p.serves.includes(l)));
      return users.length ? { text: `${count(users.length, 'building that uses what I keep is', 'buildings that use what I keep are')} part of this.`, groups: this.people('They use what I keep', users) } : { text: 'Nothing that I can see. No building that uses what I keep is part of this.' };
    }
    return { text: 'Nothing that I can tell from the code.' };
  }
  /** What can be asked here. A building that is taken down, or a route, has nothing else to say about the new version. */
  questions(ref, usual) {
    if (ref.kind === 'guide') return usual;
    if (ref.kind === 'module' && ['gone', 'unread'].includes(this.modules[ref.id]?.status)) return [CHANGE, usual[0]];
    return ref.kind === 'run' && this.route(ref.from, ref.to)?.status === 'gone' ? [CHANGE] : [CHANGE, ...usual];
  }
  people(title, ids) { return this.jobs.group(title, ids.map((id) => this.jobs.asPerson(id, { near: 'relies on a change', words: 'only words change', gone: 'taken down', unread: 'can’t be read' }[this.status(id)] ?? this.status(id), this.code(id)))); }
  /** Said by those who use a building of which one version can't be read. */
  doubt(id) { const all = (this.change.unsure?.[id] ?? []).map((k) => this.jobs.short(k)); return all.length ? ` I use ${some(all, 3)}, and one version of ${all.length === 1 ? 'it' : 'them'} can’t be read, so I can’t say what that changes for me.` : ''; }

  askBorough(borough) {
    const ward = this.jobs.boroughs.get(borough), mine = ward.districts.flatMap((d) => this.jobs.districts.get(d).modules), hit = this.stops.filter((id) => mine.includes(id)), near = mine.filter((id) => this.status(id) === 'near');
    if (!hit.length) return near.length ? { text: `None of our own code changes, but ${count(near.length, 'building relies', 'buildings rely')} on something that does.`, groups: this.people('Affected here', near) } : { text: 'Nothing here. None of our buildings change, and none rely on one that does, as far as the code shows.' };
    return { text: `${hit.length} of our ${count(mine.length, 'building')} ${hit.length === 1 ? 'is' : 'are'} part of this.${near.length ? ` ${near.length} more ${near.length === 1 ? 'relies' : 'rely'} on something that changes.` : ''}`, groups: [...this.people('Building work here', hit), ...this.people('Not changed, but affected', near)] };
  }

  askModule(id) {
    const m = this.modules[id], short = (k) => this.jobs.short(k), ends = (side, status) => this.change.routes.filter((r) => r[side] === id && r.status === status).map((r) => short(r[side === 'from' ? 'to' : 'from']));
    const leaning = this.leaning(id), others = this.jobs.group('They rely on what changes here', leaning.map(([other, t]) => this.person(other, t.fn, this.chain(other, t))));
    if (!m) return this.unchanged(id);
    if (m.status === 'gone') {
      const callers = ends('to', 'gone');
      return { text: `This ${this.noun} takes my building down.${m.now ? ` What was in here goes to ${short(m.now)}.` : ''} ${callers.length ? `Until now ${some(callers, 5)} called on me.` : 'No other building called on me.'}`, code: this.code(id) };
    }
    if (m.status === 'unread') return { text: 'The new version of my code can’t be read, so I can’t say what changes. What stands here is how I was before.', code: this.code(id) };
    if (m.unread) return { text: 'My code changes, but the old version can’t be read, so I can’t say what is different.', code: this.code(id) };
    if (m.status === 'words') return { text: 'Only words change in here: comments, descriptions or layout. What I do stays the same.', code: this.code(id) };
    const routes = [[ends('from', 'new'), (l) => `I start using ${l}.`], [ends('from', 'gone'), (l) => `I stop using ${l}.`]];
    if (m.status === 'new' && !m.was) {
      const users = ends('to', 'new'), job = this.jobs.brief(this.world.modules[id], 260);
      return { text: [`I am new. Nothing stood here before.`, job, ...routes.flatMap(([l, say]) => (l.length ? [say(some(l, 5))] : [])), users.length ? `${some(users, 5)} will use me.` : 'No other building uses me.'].filter(Boolean).join(' '), code: this.code(id), groups: others };
    }
    const named = (status) => m.fns.filter((f) => f.status === status).map((f) => f.name ?? this.name(id, f.i)), lines = [];
    if (m.was) lines.push(`I used to be ${m.was}.`);
    for (const [status, say] of [['changed', (n, l) => `${count(n, 'function changes', 'functions change')} in here: ${l}.`], ['new', (n, l) => `${count(n, 'is', 'are')} new: ${l}.`], ['gone', (n, l) => `${count(n, 'is', 'are')} taken out: ${l}.`]]) { const l = named(status); if (l.length) lines.push(say(l.length, some(l, 4))); }
    if (m.top === 'changed') lines.push(m.sets ? `Outside my functions, ${some(m.sets, 3)} ${m.sets.length === 1 ? 'is' : 'are'} set to something else.` : lines.length ? 'The lines outside my functions change too.' : 'Only the lines outside my functions change.');
    for (const [l, say] of [...routes, [ends('to', 'new'), (l) => `${l} will start using me.`], [ends('to', 'gone'), (l) => `${l} will stop using me.`]]) if (l.length) lines.push(say(some(l, 4)));
    const inner = this.touched[id]?.length; if (inner) lines.push(`${count(inner, 'more keeps its code but relies', 'more keep their code but rely')} on something that changes.`);
    const order = ['changed', 'gone', 'new'], mates = m.fns.filter((f) => f.status !== 'words').toSorted((x, y) => order.indexOf(x.status) - order.indexOf(y.status)).map((f) => ({ ref: f.i === undefined ? { kind: 'module', id } : { kind: 'fn', id, fn: f.i }, name: f.name ?? this.name(id, f.i), at: '', why: { new: 'new', gone: 'taken out', changed: this.briefly(id, f) }[f.status], code: this.code(id, f) }));
    return { text: lines.join(' ') + this.doubt(id), code: this.code(id), groups: [...this.jobs.group('What changes in here', mates), ...others] };
  }
  /** In a few words, how a function changes, as far as the code tells. */
  briefly(id, f) {
    const now = f.i === undefined ? [] : this.world.modules[id].fns[f.i].p ?? [], more = f.took ? now.filter((p) => !f.took.includes(p)) : [], less = f.took?.filter((p) => !now.includes(p)) ?? [];
    return [more.length && `now given ${listed(more)}`, less.length && `no longer given ${listed(less)}`, f.gave !== undefined && 'gives back something else', f.starts?.length && `now calls ${some(f.starts, 2)}`, f.stops?.length && `no longer calls ${some(f.stops, 2)}`].filter(Boolean).join(', ') || 'changes inside';
  }

  person(id, fn, why) { return fn < 0 ? this.jobs.asPerson(id, why, null) : { ref: { kind: 'fn', id, fn }, name: this.name(id, fn), at: this.jobs.short(id), why, code: null }; }
  /** How a function that stays the same comes to rely on a change: whom it calls, and whom that one calls, down to the change. */
  chain(id, t, me = 'calls') {
    if (t.lost) return `still ${me === 'calls' ? 'calls' : 'call'} ${t.lost}, which is taken away`;
    if (t.on) return `${me === 'calls' ? 'uses' : 'use'} ${t.on}, which changes`;
    const names = []; let at = t;
    while (at?.by && names.length < 6) { names.push(this.name(...at.by)); at = at.by[0] === at.end[0] && at.by[1] === at.end[1] ? null : this.relies(...at.by); }
    return `${me} ${names.join(', which calls ')}, which ${at?.on ? `uses ${at.on}, and that changes` : at?.lost ? `still calls ${at.lost}, and that is taken away` : 'changes'}`;
  }
  unchanged(id) {
    const all = this.touched[id];
    if (all) {
      const lost = all.find((t) => t.lost), t = lost ?? [...all].sort((a, b) => a.steps - b.steps)[0], who = t.fn < 0 ? 'I' : this.name(id, t.fn);
      return { text: `My own code stays the same, but ${who} ${this.chain(id, t, t.fn < 0 ? 'call' : 'calls')}.${all.length > 1 ? ` ${count(all.length - 1, 'more function')} in here ${all.length === 2 ? 'is' : 'are'} affected too.` : ''}${lost ? ' That needs a look.' : ''}`, code: t.end ? this.code(t.end[0], this.altered(...t.end)) : null, groups: this.jobs.group('Affected in here', all.map((o) => this.person(id, o.fn, this.chain(id, o)))) };
    }
    const uses = this.world.modules[id].out.filter((k) => this.modules[k] && this.modules[k].status !== 'words').map((k) => this.jobs.short(k));
    const doubt = this.doubt(id).trim(); if (doubt) return { text: `My own code stays the same. ${doubt}` };
    return { text: uses.length ? `Nothing that I can find. ${some(uses, 3)}, which I use, ${uses.length === 1 ? 'changes' : 'change'}, but not in any part that I can be sure I call.` : 'Nothing. My code stays the same, and so does everything I call, as far as the code shows.' };
  }

  askFunction(id, i) {
    const m = this.modules[id], f = this.altered(id, i), entry = this.world.modules[id].fns[i];
    if (m?.status === 'gone') return { text: `This ${this.noun} takes me out, together with the whole building.`, code: this.code(id) };
    if (m?.status === 'unread' || m?.unread) return { text: this.askModule(id).text, code: this.code(id) };
    const leaning = Object.entries(this.touched).flatMap(([other, all]) => all.filter((t) => t.end?.[0] === id && t.end[1] === i).map((t) => this.person(other, t.fn, this.chain(other, t)))), groups = this.jobs.group('They rely on me, and stay the same', leaning);
    if (f?.status === 'new') return { text: `I am new. ${this.jobs.ask({ kind: 'fn', id, fn: i }, JOB).text}`, code: this.code(id, { ...f, i }), groups };
    if (f?.status === 'words') return { text: 'Only words change: my comments, description or layout. What I do stays the same.', code: this.code(id, f) };
    if (f) {
      const lines = [], now = entry.p ?? [];
      if (f.took) { const more = now.filter((p) => !f.took.includes(p)), less = f.took.filter((p) => !now.includes(p)); lines.push(more.length || less.length ? [more.length && `I am now given ${listed(more)} too.`, less.length && `I am no longer given ${listed(less)}.`].filter(Boolean).join(' ') : 'What I am given comes in another order.'); }
      if (f.gave !== undefined) lines.push(entry.r ? `I now give back ${entry.r}${f.gave ? `, not ${f.gave}` : ''}.` : `I no longer say that I give back ${f.gave}.`);
      if (f.starts) lines.push(`I start calling ${some(f.starts, 4)}.`);
      if (f.stops) lines.push(`I stop calling ${some(f.stops, 4)}.`);
      if (entry.k === 'class') lines.push('My own lines change. Ask my methods about theirs.');
      return { text: `My code changes. ${lines.length ? lines.join(' ') : 'I am given the same things and call the same people, so what is different is inside. The changed lines show it.'}`, code: this.code(id, f), groups };
    }
    const t = this.relies(id, i);
    if (t) return { text: `My own code stays the same, but I ${this.chain(id, t, 'call')}.${t.lost ? ' That needs a look.' : ''}`, code: t.end ? this.code(t.end[0], this.altered(...t.end)) : null };
    if (this.change.unsure?.[id]) return { text: 'My own code stays the same, but this building uses one of which a version can’t be read, so I can’t say whether that matters to me.' };
    return { text: 'Nothing. My code stays the same, and so does everyone I call, as far as the code shows.' };
  }

  // ---- a route between two buildings ----
  askRoute(from, to) {
    const r = this.route(from, to), a = this.jobs.short(from), b = this.jobs.short(to), say = (list, verb = 'calls') => some([...Map.groupBy(list, ([x]) => x)].map(([x, all]) => `${x} ${verb === 'calls' && x.startsWith('its') ? 'call' : verb} ${some(all.map(([, y]) => y), 3)}`), 3);
    if (!r) return { text: `The way from ${a} to ${b} stays as it is.` };
    const ends = this.jobs.group('The two ends', [from, to].map((id) => this.jobs.asPerson(id, { near: 'relies on a change', gone: 'taken down' }[this.status(id)] ?? this.status(id) ?? 'stays the same', this.code(id)))), code = this.code(from) ?? this.code(to);
    const how = (calls, takes) => (calls.length ? ` There ${say(calls)}.` : takes.length ? ` It takes ${some(takes, 4)}.` : ' It imports it, but I can’t see a call.');
    if (r.status === 'new') return { text: `This route is new. ${a} starts using ${b}.${how(r.new, r.takes)}`, code, groups: ends };
    if (r.status === 'gone') return { text: `This route is removed. ${a} stops using ${b}. It is drawn so that you can see what used to be there.${r.gone.length ? ` Until now ${say(r.gone, 'called')}.` : r.drops.length ? ` Until now it took ${some(r.drops, 4)}.` : ''}`, code, groups: ends };
    const lines = [];
    if (r.new.length) lines.push(`New on the way: ${say(r.new)}.`);
    if (r.gone.length) lines.push(`No longer: ${say(r.gone)}.`);
    if (r.asked.length) lines.push(`Asked in a different way: ${say(r.asked)}.`);
    if (r.answers.length) lines.push(`${some(r.answers, 4)} ${r.answers.length === 1 ? 'does its' : 'do their'} work differently.`);
    if (r.takes.length && !r.new.length) lines.push(`It also takes ${some(r.takes, 4)}.`);
    if (r.drops.length && !r.gone.length) lines.push(`It no longer takes ${some(r.drops, 4)}.`);
    return { text: `This route still joins ${a} to ${b}, but something on the way is different. ${lines.join(' ')}`, code, groups: ends };
  }
}

/** The rows of a difference that belong to one function: its new lines, and what was taken out of its old ones. All of them without a function. */
export function rowsOf(rows, { a, b, was } = {}) {
  if (a === undefined && !was) return rows;
  return rows.filter(([sign, old, now]) => (sign === '@' ? false : now !== null ? a !== undefined && now >= a && now <= b : Boolean(was) && old >= was[0] && old <= was[1]));
}
