// What the people in the city can say about a change that is only planned. plan.py compared Claude's plan with the code. Nothing here draws
// anything; planning.js does that.
//
// Two things are told apart all the time: what the plan says, which is Claude's idea, and what the code says, which is so today.
import { Changes } from './changes.js';
import { count, ended, listed, nameOf, some } from './jobs.js';

export const WOULD = 'What would this change for you?', OVERALL = 'What is this plan for, and what would it change overall?';
const DOES = { new: 'to build', changed: 'to change', gone: 'to take down' };

export class Plan extends Changes {
  constructor(world, jobs) { super(world, jobs); this.plan = world.change.plan; this.noun = 'plan'; }
  get standing() { return `A plan${this.plan.version > 1 ? `, version ${this.plan.version}` : ''}. None of this is built.`; }
  /** Nobody has written any lines, so there are none to show. */
  code() { return null; }
  begins(ref) { return ref.kind === 'guide' ? null : WOULD; }
  ask(ref) { return { q: WOULD, groups: [], code: null, ...this.answer(ref) }; }
  /** What isn't there yet can only say what the plan says. Everyone else still knows their job as it is today. */
  questions(ref, usual) {
    if (ref.kind === 'guide') return usual;
    const none = (ref.kind === 'module' && this.unbuilt(ref.id)) || (ref.kind === 'fn' && this.unbuilt(ref.id, ref.fn)) || (ref.kind === 'run' && !this.world.modules[ref.from].out.includes(ref.to));
    return none ? [WOULD] : [WOULD, ...usual];
  }
  /** Whether a building, or a function in one, is only planned. */
  unbuilt(id, i = null) { return this.modules[id]?.status === 'new' || (i !== null && Boolean(this.world.modules[id].fns[i]?.planned)); }
  today(id, i = null) { if (this.unbuilt(id, i)) return null; const m = this.world.modules[id], f = i === null || i < 0 ? { a: 1, b: m.lines } : m.fns[i]; return { module: id, a: f.a, b: f.b }; }
  people(title, ids) { return this.jobs.group(title, ids.map((id) => this.jobs.asPerson(id, DOES[this.status(id)] ?? 'relies on a change', this.today(id)))); }

  /** Buildings that use something the plan takes away, and that it says nothing about. */
  get forgotten() { return Object.keys(this.touched).filter((id) => !this.leaves(id) && this.touched[id].some((t) => t.lost)); }
  leaves(id) { return this.modules[id]?.status === 'gone'; }

  summary() {
    const { plan, change } = this, short = (id) => this.jobs.short(id), lines = [plan.summary];
    const built = Object.entries(DOES).flatMap(([s, text]) => { const ids = this.of(s); return ids.length ? [`${ids.length} ${text} (${some(ids.map(short), 4)})`] : []; });
    lines.push(built.length ? `Buildings: ${listed(built)}.` : 'No building in this city would change.');
    const routes = [['new', 'new'], ['changed', 'changed'], ['gone', 'removed']].flatMap(([s, text]) => { const n = change.routes.filter((r) => r.status === s).length; return n ? [`${n} ${text}`] : []; });
    if (routes.length) lines.push(`Routes between them: ${listed(routes)}.`);
    const near = Object.keys(this.touched).filter((id) => this.status(id) === 'near').length;
    if (near) lines.push(`${count(near, 'building')} the plan doesn’t touch ${near === 1 ? 'relies' : 'rely'} on something that would change.`);
    if (change.elsewhere.length) lines.push(`Files without a building: ${some(change.elsewhere.map((f) => f.path), 4)}.`);
    const lost = this.forgotten; if (lost.length) lines.push(`Look out: ${some(lost.map(short), 3)} still ${lost.length === 1 ? 'uses' : 'use'} something that the plan takes away.`);
    if (plan.questions.length) lines.push(`I have ${count(plan.questions.length, 'question')} for you, on the left.`);
    return lines.join('\n');
  }

  askBorough(borough) {
    const ward = this.jobs.boroughs.get(borough), mine = ward.districts.flatMap((d) => this.jobs.districts.get(d).modules), hit = this.stops.filter((id) => mine.includes(id)), near = mine.filter((id) => this.status(id) === 'near');
    if (!hit.length && !near.length) return { text: 'Nothing here. The plan doesn’t touch our buildings, and none of them rely on one that it does, as far as the code shows.' };
    const does = Object.entries(DOES).flatMap(([s, text]) => { const n = hit.filter((id) => this.status(id) === s).length; return n ? [`${n} ${text}`] : []; });
    return { text: `${does.length ? `In our borough the plan has ${listed(does)}.` : 'The plan doesn’t touch our own buildings.'}${near.length ? ` ${count(near.length, 'building relies', 'buildings rely')} on something that would change.` : ''}`, groups: [...this.people('Planned here', hit), ...this.people('Not in the plan, but affected', near)] };
  }

  askModule(id) {
    const m = this.modules[id]; if (!m) return this.unchanged(id);
    const short = (k) => this.jobs.short(k), ends = (side, status) => this.change.routes.filter((r) => r[side] === id && r.status === status).map((r) => short(r[side === 'from' ? 'to' : 'from'])), lines = [];
    const say = (list, text) => { if (list.length) lines.push(text(some(list, 4), list.length)); };
    const others = this.jobs.group('They rely on what would change here', this.leaning(id).map(([other, t]) => this.person(other, t.fn, this.chain(other, t))));
    if (m.status === 'gone') {
      const lost = Object.entries(this.touched).filter(([, all]) => all.some((t) => t.lost)).map(([k]) => k).filter((k) => this.world.modules[k].out.includes(id));
      lines.push(`The plan takes my building down. ${ended(m.why)}`); say(ends('to', 'gone'), (l, n) => `${l} ${n === 1 ? 'uses' : 'use'} me today.`);
      return { text: lines.join(' '), code: this.today(id), groups: this.people('The plan doesn’t say what they do without me', lost) };
    }
    lines.push(m.status === 'new' ? `I am only planned. Nothing stands here yet. ${ended(m.why)}` : m.found ? 'The plan doesn’t list me, but it gives or takes me a route, so I would have to change.' : ended(m.why));
    say(ends('from', 'new'), (l) => `I would start using ${l}.`); say(ends('from', 'gone'), (l) => `I would stop using ${l}.`);
    say(ends('to', 'new'), (l) => (m.status === 'new' ? `${l} would use me.` : `${l} would start using me.`)); say(ends('to', 'gone'), (l) => `${l} would stop using me.`);
    if (m.status === 'new' && !ends('to', 'new').length) lines.push('The plan doesn’t say that any other building uses me.');
    const fns = m.status === 'new' ? this.world.modules[id].fns.map((f, i) => ({ i, status: 'new', why: f.d })) : m.fns, own = this.touched[id] ?? [];
    // with more than a few, a number says nothing that the list below does not
    if (own.length && own.length < 5) lines.push(`${count(own.length, 'function in here isn’t', 'functions in here aren’t')} in the plan but ${own.length === 1 ? 'relies' : 'rely'} on something that would change.`);
    const word = { new: 'new', changed: 'to change', gone: 'to take out' };
    const mates = fns.map((f) => ({ ref: f.i === undefined ? { kind: 'module', id } : { kind: 'fn', id, fn: f.i }, name: f.name ?? this.name(id, f.i), at: word[f.status], why: f.why, code: f.i === undefined ? null : this.today(id, f.i) }));
    return { text: lines.join(' '), code: this.today(id), groups: [...this.jobs.group('Planned in here', mates), ...this.jobs.group('In here, not in the plan, but affected', own.map((t) => this.person(id, t.fn, this.chain(id, t)))), ...others] };
  }
  unchanged(id) {
    const all = this.touched[id]; if (!all) return { text: 'Nothing. The plan leaves me as I am, and doesn’t touch anything I call, as far as the code shows.' };
    const lost = all.find((t) => t.lost), t = lost ?? [...all].sort((a, b) => a.steps - b.steps)[0], who = t.fn < 0 ? 'I' : this.name(id, t.fn);
    return { text: `${lost ? 'The plan says nothing about me, and it should.' : 'The plan leaves my own code as it is, but it reaches me.'} Today ${who} ${this.chain(id, t, t.fn < 0 ? 'call' : 'calls')}.${all.length > 1 ? ` ${count(all.length - 1, 'more function')} in here ${all.length === 2 ? 'is' : 'are'} affected too.` : ''}`, code: this.today(id, t.fn), groups: this.jobs.group('Affected in here', all.map((o) => this.person(id, o.fn, this.chain(id, o)))) };
  }
  /** As for a pull request, but nothing has changed yet. */
  chain(id, t, me) { return super.chain(id, t, me).replace('which is taken away', 'which the plan takes away').replace('and that is taken away', 'and the plan takes that away').replace(/, which changes$/, ', which would change').replace(/, and that changes$/, ', and that would change'); }

  askFunction(id, i) {
    const m = this.modules[id], f = m?.fns.find((g) => g.i === i), entry = this.world.modules[id].fns[i], code = this.today(id, i);
    const leaning = Object.entries(this.touched).flatMap(([other, all]) => all.filter((t) => t.end?.[0] === id && t.end[1] === i).map((t) => this.person(other, t.fn, this.chain(other, t)))), groups = this.jobs.group('They rely on me, and aren’t in the plan', leaning);
    if (m?.status === 'gone') return { text: 'The plan takes me out, together with the whole building.', code };
    if (this.unbuilt(id, i)) return { text: `I am only planned. ${ended(entry.d)}` };
    if (f) return { text: `${{ gone: 'The plan takes me out. ' }[f.status] ?? ''}${ended(f.why)}`, code, groups };
    const t = this.relies(id, i);
    if (t) return { text: `The plan leaves my own code as it is, but today I ${this.chain(id, t, 'call')}.${t.lost ? ' It should say what I do then.' : ''}`, code };
    return { text: m ? `The plan changes this building, but doesn’t say anything about me.` : 'Nothing. The plan leaves me as I am, and everyone I call too, as far as the code shows.', code };
  }

  askRoute(from, to) {
    const r = this.route(from, to), a = this.jobs.short(from), b = this.jobs.short(to); if (!r) return { text: `The way from ${a} to ${b} would stay as it is.` };
    const groups = this.jobs.group('The two ends', [from, to].map((id) => this.jobs.asPerson(id, DOES[this.status(id)] ?? 'not in the plan', this.today(id)))), why = ended(r.why), found = r.answers.length ? ` In the code, ${a} uses ${some(r.answers, 4)}, which would change.` : '';
    if (r.status === 'new') return { text: `This route is only planned. ${a} would start using ${b}. ${why}`.trim(), groups };
    if (r.status === 'gone') return { text: `${a} uses ${b} today, and would stop. ${why || `The plan takes ${this.leaves(to) ? b : a} down.`}`, groups };
    return { text: `${a} uses ${b} today, and would go on using it. ${why}${found}`.trim(), groups };
  }

  /** The plan in words, for Claude, when somebody asks about it. */
  told() {
    const lines = Object.entries(this.modules).map(([id, m]) => `${id}, ${DOES[m.status]}: ${m.why}${(m.status === 'new' ? this.world.modules[id].fns.map((f) => ` ${nameOf(f)}: ${f.d}`) : m.fns.map((f) => ` ${f.name ?? this.name(id, f.i)} (${f.status}): ${f.why}`)).join('')}`);
    const routes = this.change.routes.filter((r) => !r.found).map((r) => `${r.from} to ${r.to} (${r.status}): ${r.why}`), other = this.change.elsewhere.map((f) => `${f.path} (${f.status}): ${f.said}`);
    return [`What was asked for: ${this.plan.asks.join(' Then: ')}`, `The plan: ${this.plan.summary}`, ...lines, ...other, ...(routes.length ? ['Routes:', ...routes] : []), ...this.plan.questions.map((q) => `Open question: ${q.question} Assumed: ${q.assumed}`)].join('\n');
  }
}

/** Markdown as pieces to show: { kind: 'h1' to 'h4', 'p', 'pre', 'li' or 'row', text, deep, mark }. Only what a specification uses. */
export function blocks(text) {
  const out = []; let code = null;
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) { if (code) { out.push({ kind: 'pre', text: code.join('\n') }); code = null; } else code = []; continue; }
    if (code) { code.push(line); continue; }
    if (!line.trim()) { out.push(null); continue; }
    const head = line.match(/^(#{1,4})\s+(.*?)\s*#*$/), item = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/), last = out.at(-1);
    if (head) out.push({ kind: `h${head[1].length}`, text: head[2] });
    else if (item) { const [, box, rest] = item[3].match(/^\[([ xX])\]\s+(.*)$/) ?? [null, null, item[3]]; out.push({ kind: 'li', text: rest, deep: Math.min(4, Math.floor(item[1].replaceAll('\t', '  ').length / 2)), mark: box ? (box === ' ' ? '☐' : '☑') : /\d/.test(item[2]) ? item[2] : '•' }); }
    else if (/^\s*\|.*\|\s*$/.test(line)) { const cells = line.trim().slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim()); if (!cells.every((c) => /^:?-+:?$/.test(c))) out.push({ kind: 'row', cells }); }
    else if (last && (last.kind === 'p' || last.kind === 'li')) last.text += ` ${line.trim()}`;
    else out.push({ kind: 'p', text: line.trim() });
  }
  if (code) out.push({ kind: 'pre', text: code.join('\n') });
  return out.filter(Boolean);
}
/** A line of text as [what, text] pieces: 'code', 'strong' or 'plain'. */
export function spans(text) {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).filter(Boolean).map((s) => (/^`[^`]+`$/.test(s) ? ['code', s.slice(1, -1)] : /^\*\*[^*]+\*\*$/.test(s) ? ['strong', s.slice(2, -2)] : ['plain', s]));
}
