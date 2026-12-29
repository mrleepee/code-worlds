// The history of a city, merge by merge, and what the people in it can say about their building's past. timeline.py read it from git.
// Nothing here draws anything; timebar.js does that.
import { CHANGE, Changes } from './changes.js';
import { count, listed } from './jobs.js';

export const HISTORY = 'What has happened to this building?', OURS = 'What has happened in this borough?';
const day = (text) => new Date(text).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const QUIET = ['words', 'unread'];                                    // changes that don't count as altering a building

export class Timeline {
  constructor(world) { this.world = world; this.steps = world.timeline.steps; this.lives = world.timeline.lives; this.older = world.timeline.older; }
  get last() { return this.steps.length - 1; }
  /** Where a commit is in the timeline, or the latest if it isn't there. */
  find(commit) { const i = this.steps.findIndex((s) => commit && s.commit.startsWith(commit)); return i < 0 ? this.last : i; }
  past(id, at) { return (this.lives[id] ?? []).filter((l) => l.at <= at); }
  /** How a building is after a step, or null if it doesn't stand. One that is taken away can still be seen in the step that does it. */
  then(id, at) {
    const life = this.past(id, at).at(-1); if (!life) return null;
    const now = life.at === at; return life.status === 'gone' && !now ? null : { ...life, now };
  }
  /** The step nearest to this one in which a building stands. */
  nearest(id, at) {
    for (let far = 0; far < this.steps.length; far++) for (const i of [at - far, at + far]) if (i >= 0 && i <= this.last && this.then(id, i) && this.then(id, i).status !== 'gone') return i;
    return at;
  }
  /** What a merge is called: its number, or else the start of its commit. */
  name(at) { const { number, commit } = this.steps[at]; return number ? `#${number}` : `commit ${commit.slice(0, 7)}`; }
  day(at) { return day(this.steps[at].on); }
  /** What a merge built, altered and took down, in a few words. */
  sum(at) {
    const s = this.steps[at], parts = [s.new && `built ${s.new}`, s.changed && `changed ${s.changed}`, s.gone && `took down ${s.gone}`].filter(Boolean);
    return parts.length ? `${listed(parts)} ${parts.at(-1).endsWith(' 1') ? 'building' : 'buildings'}` : 'changed no building';
  }
}

/** What goes in a step although neither version could be read, as a change has it. */
const lost = ({ lives }, at) => Object.fromEntries(Object.entries(lives).flatMap(([id, life]) => life.filter((l) => l.at === at && l.status === 'gone').map((l) => [id, { ...l, fns: [] }])));

/** One merge of the timeline, seen as a change. The people know what happened to their building up to then, and nothing later. */
export class Moment extends Changes {
  constructor(timeline, jobs, at, change) { super({ ...timeline.world, change: { ...change, modules: { ...lost(timeline, at), ...change.modules } } }, jobs); this.timeline = timeline; this.at = at; this.noun = 'merge'; }
  get standing() { return this.change.state === 'committed' ? `Committed on ${day(this.change.on)}` : super.standing; }
  begins(ref) { return ref.kind === 'run' ? CHANGE : ref.kind === 'module' ? HISTORY : OURS; }
  questions(ref) { return [this.begins(ref)]; }
  ask(ref) {
    if (ref.kind === 'run') return super.ask(ref);
    if (ref.kind === 'module') return { q: HISTORY, groups: [], code: this.code(ref.id), ...this.tell(ref.id) };
    const p = this.jobs.person(ref); return { q: OURS, groups: [], code: null, ...(p?.leads ? this.tellBorough(p.borough) : { text: 'I can’t tell. The timeline follows the buildings, so ask at their doors.' }) };
  }

  /** What this merge did to a building, and then how it came to be what it is. */
  tell(id) {
    const { timeline: t, at } = this, all = t.past(id, at), now = t.then(id, at);
    if (!now) return { text: all.length ? `This building was taken down in ${t.name(all.at(-1).at)}.` : 'This building isn’t there yet.' };
    const m = this.modules[id], size = m?.plus === undefined ? '' : `, with ${count(m.plus, 'line')} put in and ${m.minus} taken out`, lines = [];
    if (!m) lines.push(this.touched[id] ? 'This merge leaves my code as it is, but changes something I rely on.' : 'This merge leaves me as I am.');
    else if (m.status === 'gone') lines.push(`This merge takes me down.${m.now ? ` What was in here goes to ${this.jobs.short(m.now)}.` : ''}`);
    else if (m.status === 'unread' || m.unread) lines.push('This merge changes my code, but one of the two versions can’t be read, so I can’t say more.');
    else if (m.status === 'new') lines.push(m.was ? `This merge moves me here. I used to be ${m.was}.` : `This merge builds me, with ${count(now.lines, 'line')}.`);
    else if (m.status === 'words') lines.push('This merge changes only words in here: comments, descriptions or layout.');
    else lines.push(`This merge changes me${size}.`);
    const begun = all.findLast((l) => l.status === 'new' || l.status === 'stood'), since = all.slice(all.indexOf(begun) + 1).filter((l) => l.status === 'changed'), before = all.slice(0, all.indexOf(begun));
    if (begun?.status === 'stood') lines.push('I was here before this timeline begins.'); else if (begun && begun.at !== at) lines.push(`I was built in ${t.name(begun.at)}, on ${t.day(begun.at)}.`);
    if (before.some((l) => l.status === 'gone')) lines.push('A building of this name stood here earlier, and was taken down.');
    if (begun && begun.at !== at) {
      const earlier = since.filter((l) => l.at < at).length;
      if (m?.status !== 'gone' || earlier) lines.push(earlier ? `${since.length > earlier ? 'Before this, ' : 'Since then, '}${count(earlier, 'merge has', 'merges have')} changed me.` : since.length ? 'Nothing had changed me before.' : 'Nothing has changed me since.');
      if (now.status !== 'gone' && begun.lines !== now.lines) lines.push(`I had ${count(begun.lines, 'line')} then, and have ${now.lines.toLocaleString('en-GB')} now.`);
    }
    const seen = all.filter((l) => l.at >= 0 && !QUIET.includes(l.status)).toReversed();
    return { text: lines.join(' '), groups: seen.length > 1 || (seen.length && seen[0].at !== at) ? this.jobs.group('The merges that shaped this building, latest first', seen.map((l) => ({
      ref: { kind: 'step', at: l.at }, name: `${t.name(l.at)} ${t.steps[l.at].title}`, at: '', why: `${{ new: 'built me', gone: 'took me down', changed: 'changed me' }[l.status]} on ${t.day(l.at)}${l.plus === undefined ? '' : `, +${l.plus} −${l.minus}`}`, code: this.lines(id, l) }))) : [] };
  }
  lines(id, life) { return life.diff ? { diff: life.diff, path: `${this.world.root === '.' ? '' : `${this.world.root}/`}${id}` } : null; }

  tellBorough(borough) {
    const { timeline: t, at } = this, ids = this.jobs.boroughs.get(borough).districts.flatMap((d) => this.jobs.districts.get(d).modules), here = ids.filter((id) => t.then(id, at) && t.then(id, at).status !== 'gone');
    const hit = ids.filter((id) => this.modules[id] && !QUIET.includes(this.modules[id].status)), kinds = [['new', 'builds'], ['changed', 'changes'], ['gone', 'takes down']].flatMap(([s, verb]) => { const n = hit.filter((id) => this.modules[id].status === s).length; return n ? [`${verb} ${n}`] : []; });
    const first = Math.min(...ids.flatMap((id) => (this.timeline.lives[id] ?? []).map((l) => l.at)));
    const age = first > at ? 'Nobody has built here yet.' : `${here.length ? `We have ${count(here.length, 'building')} now` : 'Nothing stands here now'}${first >= 0 ? `. The first came with ${t.name(first)}, on ${t.day(first)}.` : ', and there were some before this timeline begins.'}`;
    return { text: `${age} ${kinds.length ? `Here this merge ${listed(kinds)}.` : 'This merge changes none of our buildings.'}`, groups: this.people('What it does here', hit) };
  }

  summary() {
    const lines = super.summary().split('\n'), { done } = this.change;
    if (!this.said && done?.length && !(done.length === 1 && done[0] === this.change.title)) lines.splice(1, 0, `In it: ${done.slice(0, 6).map((d) => `“${d}”`).join(', ')}${done.length > 6 ? ` and ${done.length - 6} more` : ''}.`);
    return lines.join('\n');
  }
}
