// A change that is only planned, in the city: asking Claude for the plan, walking round in it, altering it and having the specification written.
// The frames, routes and lists are those of a pull request (works.js). plans.js knows what people say, plan.py worked it out.
import { ask } from './asking.js';
import { count } from './jobs.js';
import { blocks, OVERALL, spans } from './plans.js';
import { Works } from './works.js';

const post = (body, signal) => (path) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
const NEEDS = 'Changes can only be planned when the city is started with python3 serve.py.', OWN = 'Claude reads the code with your own Claude Code, which can take some minutes. Nothing in the repository is changed.';
const day = (on) => new Date(on).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export class Planned extends Works {
  constructor(world) { super(world); this.answers = new Map(); this.drawQuestions(); }
  get sign() { return { new: 'to build', gone: 'to take down', changed: 'to change', near: 'relies on a change' }; }
  get waySign() { return { new: 'new route', gone: 'to cut', changed: 'to change' }; }
  size() { return ''; }
  buttons() {
    const { el } = this; this.bToday = el('button', { textContent: 'Today', title: 'See these buildings as they are now, without the plan', ariaPressed: 'false', onclick: () => this.showToday(this.group.visible) });
    return [...super.buttons(), this.bToday, el('button', { textContent: 'Change the plan', onclick: () => this.revise() }), el('button', { textContent: 'Specification', onclick: () => this.spec() })];
  }
  /** What the plan leaves open, and what didn't agree with the code, above the lists. */
  drawQuestions() {
    const { el, $, changes } = this, { plan } = changes, lost = changes.forgotten, notes = [...plan.mended, ...lost.map((id) => `${id} uses ${changes.touched[id].find((t) => t.lost).lost}, which the plan takes away, but the plan doesn’t say what happens to it.`)], parts = [];
    if (plan.questions.length) parts.push(el('details', { open: true, className: 'asked' }, el('summary', {}, 'Claude asks ', el('span', { textContent: plan.questions.length })), ...plan.questions.map((q) => el('div', { role: 'group', ariaLabel: q.question }, el('p', { textContent: q.question }), el('p', { className: 'small', textContent: `The plan assumes: ${q.assumed}` }),
      el('div', { className: 'row' }, ...q.options.map((o) => el('button', { textContent: o, ariaPressed: 'false', onclick: (e) => { const on = this.answers.get(q.question) !== o; for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', 'false'); if (on) { this.answers.set(q.question, o); e.currentTarget.setAttribute('aria-pressed', 'true'); } else this.answers.delete(q.question); this.bAnswer.hidden = !this.answers.size; } }))))),
      this.bAnswer = el('button', { className: 'go', hidden: true, textContent: 'Change the plan to fit', onclick: () => this.revise([...this.answers].map(([q, a]) => `${q} ${a}`).join('\n')) })));
    if (notes.length) parts.push(el('details', { open: true, className: 'asked' }, el('summary', {}, 'Doesn’t agree with the code ', el('span', { textContent: notes.length })), ...notes.map((text) => el('p', { className: 'small', textContent: text })), el('div', { className: 'row' }, el('button', { textContent: 'Have Claude settle this', onclick: () => this.revise('Put right what didn’t agree with the code.') }))));
    $('works').querySelector('.all').before(...parts);
  }
  /** Everything as it is now, from above. The plan comes back when you walk. */
  showToday(on) {
    if (on) this.above();
    this.group.visible = !on; if (this.ghosts) this.ghosts.visible = !on;
    this.bToday.textContent = on ? 'As planned' : 'Today'; this.bToday.setAttribute('aria-pressed', String(on));
  }
  tick() { if (!this.group.visible && !this.look.over) this.showToday(false); }

  summary() {
    const { change } = this.changes, text = this.changes.summary(), about = { ref: { kind: 'change' }, said: { q: OVERALL, text } }; if (this.changes.stops.length) this.above();
    this.talk({ who: 'Claude Agent', of: `planned this for you${change.plan.version > 1 ? `, version ${change.plan.version}` : ''}. None of it is built`, title: change.title, text, about, options: [
      this.changes.stops.length > 0 && [this.at < 0 ? 'Show me round' : 'Next stop', () => this.next(), true], ['Change the plan', () => this.revise()], ['Specification', () => this.spec()], ['Ask Claude about it', () => this.askClaude(about)], ['Look around', () => this.shut('talk')]] });
  }
  /** What the plan says about a file that has no building. */
  tellFile(f) { this.talk({ who: 'Claude Agent', of: 'from the plan', title: f.path, text: `${f.said}${f.why === 'plain' ? '' : ` ${this.changes.without.find((g) => g.why === f.why)?.text ?? ''}`}`, about: { ref: { kind: 'change' }, said: { q: f.path, text: f.said } }, options: [['Goodbye', () => this.shut('talk')]] }); }
  revise(words = '') { this.plans({ id: this.changes.change.id, title: this.changes.change.title, words }); }
  /** Take what Claude just said into the plan. */
  takeIn({ q, text }) { this.revise(`Take this into the plan. I asked: “${q}” You answered: “${text}”`.slice(0, 7900)); }
  spec() { showSpec({ $: this.$, el: this.el, city: this.city, change: this.changes.change, shut: this.shut }); }
}

/** Claude at work on something long: what it is doing now, and a way to stop it. Resolves to its last word, or null if it was stopped. */
async function follow({ el, box, body, path, words }) {
  const stop = new AbortController(), now = el('p', { textContent: words }), since = Date.now(), clock = el('p', { className: 'small' });
  const tick = setInterval(() => { const s = Math.round((Date.now() - since) / 1000); clock.textContent = s < 60 ? `${s} seconds so far` : `${count(Math.floor(s / 60), 'minute')} so far`; }, 1000);
  box.replaceChildren(now, clock, el('div', { className: 'row' }, el('button', { textContent: 'Stop', onclick: () => stop.abort() }))); box.ariaBusy = 'true'; box.stop = () => stop.abort();
  let last = null;
  await ask(body, (news) => { if (news.kind === 'looking') now.textContent = `${news.text}…`; else if (news.kind === 'text') now.textContent = 'Writing…'; else last = news; }, stop.signal, (_, given) => post(body, given.signal)(path));
  clearInterval(tick); box.ariaBusy = 'false'; box.stop = null;
  return stop.signal.aborted ? null : last;
}

/** Ask for a change, or go back to a plan made earlier. With `id`, alter that plan. go(id) opens it. */
export async function openPlans({ $, el, city, current, go, id = null, title = '', words = '' }) {
  const box = $('plans').querySelector('div'), again = (more) => openPlans({ $, el, city, current, go, id, title, words, ...more });
  if (box.stop) return;                                                  // still at work on the last one
  $('plans').querySelector('h2').textContent = id ? 'Change the plan' : 'Plan a change';
  const wish = el('textarea', { value: words, rows: id ? 5 : 4, maxLength: 8000, placeholder: id ? 'What should be different in the plan?' : 'Such as: let people pay in more than one currency', ariaLabel: id ? 'What should be different in the plan?' : 'What would you like to change?' });
  const send = async () => {
    const text = wish.value.trim(); if (!text) { wish.focus(); return; }
    const last = await follow({ el, box, body: { city, ask: text, ...(id && { id }) }, path: 'plan', words: 'Claude is starting…' });
    if (last?.kind === 'done' && last.id) { if (!$('plans').hidden) go(last.id); else again({ words: '' }); return; }
    await again({ words: text }); if (last) box.prepend(el('p', { className: 'told', role: 'alert', textContent: last.text === NEEDS || last.text.startsWith('I can only look') ? NEEDS : last.text }));
  };
  wish.onkeydown = (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } };
  const form = el('form', { onsubmit: (e) => { e.preventDefault(); send(); } }, ...(id ? [el('p', { textContent: title })] : [el('p', { textContent: 'Say what you need. Claude works out what would have to change, and you can walk round it before anything is built.' })]), wish, el('div', { className: 'row' }, el('button', { className: 'go', textContent: id ? 'Change it' : 'Plan it' })), el('p', { className: 'small', textContent: OWN }));
  box.replaceChildren(form); wish.focus({ preventScroll: true });
  if (id) return;
  const list = el('div', { className: 'earlier' }); box.append(list);
  try {
    const r = await fetch(`plans?city=${encodeURIComponent(city)}`); if (!r.ok) throw new Error();
    const { plans } = await r.json(); if (!plans.length) return;
    list.replaceChildren(el('h3', { textContent: 'Earlier plans' }), ...plans.map((p) => el('button', { ariaCurrent: current === p.id ? 'true' : null, onclick: async () => {
      list.replaceChildren(el('p', { textContent: `Comparing “${p.title}” with the code as it is now…` }));
      try { const done = await post({ city, id: p.id })('plans'), said = await done.json(); if (done.ok) { go(p.id); return; } list.replaceChildren(el('p', { textContent: said.text })); } catch { list.replaceChildren(el('p', { textContent: 'I can’t hear anything back. Is serve.py still running?' })); }
    } }, el('b', { textContent: p.title }), el('small', { textContent: `${day(p.on)}${p.version > 1 ? `, version ${p.version}` : ''}${p.spec ? ', with a specification' : ''}` }))));
  } catch { list.replaceChildren(el('p', { textContent: NEEDS })); }
}

const inline = (el, text) => spans(text).map(([what, t]) => (what === 'plain' ? t : el(what, { textContent: t })));
/** Markdown on the page. Everything goes in as text, never as HTML. */
function written(el, text) {
  const out = []; let table = null;
  for (const b of blocks(text)) {
    if (b.kind === 'row') { if (!table) out.push(el('div', { className: 'table' }, table = el('table'))); table.append(el('tr', {}, ...b.cells.map((c) => el(table.children.length ? 'td' : 'th', {}, ...inline(el, c))))); continue; }
    table = null;
    if (b.kind === 'li') out.push(el('p', { className: 'item_', style: `margin-left:${b.deep * 22}px` }, el('span', { textContent: b.mark }), el('span', {}, ...inline(el, b.text))));
    else out.push(b.kind === 'pre' ? el('pre', { textContent: b.text }) : el(b.kind, {}, ...inline(el, b.text)));
  }
  return out;
}

/** The specification made from a plan: written when it is first asked for, and kept. */
async function showSpec({ $, el, city, change, shut }) {
  const box = $('spec').querySelector('div'); if (!$('talk').hidden) shut('talk'); $('spec').hidden = false; if (box.stop) return;
  const write = async () => {
    const last = await follow({ el, box, body: { city, id: change.id }, path: 'spec', words: 'Claude is starting…' });
    if (last?.kind === 'done' && last.spec) { show(last.spec); return; }
    box.replaceChildren(el('p', { textContent: last ? last.text : 'Stopped. Nothing was written.' }), el('div', { className: 'row' }, el('button', { textContent: 'Try again', className: 'go', onclick: write })));
  };
  const show = (spec) => {
    const copy = el('button', { textContent: 'Copy', className: 'go', onclick: async () => { await navigator.clipboard.writeText(spec.text); copy.textContent = 'Copied'; } });
    const save = el('button', { textContent: 'Save as a file', onclick: () => { const a = el('a', { href: URL.createObjectURL(new Blob([spec.text], { type: 'text/markdown' })), download: `${change.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'specification'}.md` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); } });
    const old = spec.version < change.plan.version;
    box.replaceChildren(el('div', { className: 'row' }, copy, save, el('button', { textContent: 'Write it again', className: old ? 'go' : '', onclick: write })),
      ...(old ? [el('p', { className: 'told', textContent: `This was written for version ${spec.version} of the plan, which is now at version ${change.plan.version}.` })] : []),
      ...(spec.strangers.length ? [el('p', { className: 'told', textContent: `It names files that are neither in the code nor in the plan: ${spec.strangers.join(', ')}.` })] : []), el('article', { tabIndex: 0 }, ...written(el, spec.text)));
    $('spec').scrollTop = 0; copy.focus({ preventScroll: true });
  };
  box.replaceChildren(el('p', { textContent: 'Looking for it…' }));
  const kept = await fetch(`data/${city}/plans/${change.id}.json`).then((r) => (r.ok ? r.json() : null), () => null);
  if (kept?.spec) { show(kept.spec); return; }
  box.replaceChildren(el('p', { textContent: 'Claude can turn this plan into a specification that a developer or a coding agent can build from. It looks in the code again for the details.' }), el('p', { className: 'small', textContent: OWN }), el('div', { className: 'row' }, el('button', { textContent: 'Write it', className: 'go', onclick: write })));
  box.querySelector('button').focus({ preventScroll: true });
}
