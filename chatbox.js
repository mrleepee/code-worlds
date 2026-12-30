// The chat window: the rooms you are in, what is said there, and starting a new one. chat.js keeps track of it all, and together.js holds the line to the meeting.
import { colourOf } from './company.js';
import { LONGEST } from './replies.js';

const clock = (on) => new Date(on * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

const SLOW = 12000;                                                    // milliseconds before the chat says that an answer is taking long

export class ChatBox {
  /** `team` is the Together of this page. */
  constructor(team) {
    Object.assign(this, { team, $: team.$, el: team.el, room: 0, busy: new Map(), notes: new Map(), drafts: new Map() }); const { $, el } = this;
    this.rooms = el('nav', { ariaLabel: 'Rooms' }); this.head = el('div', { className: 'head' }); this.log = el('div', { className: 'log', tabIndex: 0 }); this.log.setAttribute('role', 'log'); this.wait = el('p', { className: 'typing' }); this.foot = el('div');
    this.input = el('input', { type: 'text', maxLength: 1500, autocomplete: 'off', ariaLabel: 'Message' }); this.form = el('form', { onsubmit: (e) => { e.preventDefault(); this.send(); } }, this.input, el('button', { className: 'go', textContent: 'Send' })); this.foot.append(this.form);
    this.log.setAttribute('aria-label', 'Messages'); $('chat').querySelector('div').append(this.rooms, this.head, this.log, this.wait, this.foot);
  }
  get chat() { return this.team.line?.chat; }
  get open() { return !this.$('chat').hidden; }
  /** Really to be seen, and so read. */
  get seen() { return this.open && !document.hidden && this.$('chat').getClientRects().length > 0; }
  show(room = null) {
    const { chat } = this; this.choosing = null; this.go(room ?? (chat?.unread.has(this.room) ? this.room : [...(chat?.unread.keys() ?? [])][0] ?? this.room)); this.$('chat').hidden = false; this.eager = true; this.draw();
  }
  go(room) { this.drafts.set(this.room, this.input.value); this.room = room; this.input.value = this.drafts.get(room) ?? ''; this.shown = this.drawn = this.placed = null; this.choosing = null; }
  async send() {
    const text = this.input.value.trim(), { room } = this; if (!text) return; this.input.value = ''; this.notes.delete(room);
    const { line } = this.team, { status } = await line?.act({ say: text, room }) ?? { status: 0 }; if (status === 200) { this.team.call(line, room, text); return; }
    this.note(room, status === 400 ? 'That wasn’t sent. Wait a moment, then try again.' : 'That wasn’t sent, because I can’t reach the meeting.'); if (this.room === room && !this.input.value) this.input.value = text; else this.drafts.set(room, text);
  }
  /** Something only you see, below the messages. */
  note(room, text) { this.notes.set(room, text); this.draw(); }
  /** Someone whom Claude plays begins or stops writing, or can't answer. */
  answering(id, name, { room, on, text }) {
    if (text) this.notes.set(room, text); else { const all = this.busy.get(room) ?? new Map(); if (on) { all.set(id, { name, since: Date.now() }); this.notes.delete(room); } else all.delete(id); this.busy.set(room, all); }
    this.draw();
  }
  /** Someone whom Claude played has gone, or began afresh, so what they were writing won't come. */
  gone(id) { for (const [room, all] of this.busy) { const was = all.get(id); if (was) { all.delete(id); this.notes.set(room, `${was.name} left before the answer was ready.`); } } }
  /** In another meeting, the same number is another room. */
  forget() { for (const kept of [this.busy, this.notes, this.drafts]) kept.clear(); this.go(0); }
  /** Who is writing, or why nobody will answer yet. */
  waitingFor(room, last) {
    for (const [id, b] of this.busy.get(room.id) ?? []) if (Date.now() - b.since > (LONGEST + 10) * 1000) this.gone(id);
    const busy = [...(this.busy.get(room.id)?.values() ?? [])], { chat, team } = this, names = busy.map((b) => b.name).join(' and ');
    if (busy.length) return `${names} ${busy.length > 1 ? 'are' : 'is'} writing…${busy.some((b) => Date.now() - b.since > SLOW) ? ' Claude is taking its time, and may be reading the code.' : ''}`;
    if (last?.by !== chat.id) return '';
    if (room.id === 0) { const all = [...team.guests.values()]; return !all.length ? 'Nobody else is here to read this.' : all.every((g) => g.told.away && !team.playable(g.id)) ? 'Everyone else is away from the window, and will see this later.' : ''; }
    const others = room.members.filter((m) => m !== chat.id), who = others.length === 1 ? chat.who(others[0]) : 'They', guests = others.map((m) => team.guests.get(m)); if (!others.length || guests.some((g) => g && !g.told.away) || guests.some((g) => g && team.playable(g.id))) return '';
    return guests.some(Boolean) ? `${who} ${others.length === 1 ? 'is' : 'are'} away from the window, and will see this later.` : `${who} ${others.length === 1 ? 'has' : 'have'} left. This stays here in case of coming back.`;
  }

  draw() {
    const { chat, el } = this; if (!this.open) return;
    if (!chat?.rooms.size) { this.drawn = this.shown = this.placed = null; this.rooms.replaceChildren(); this.log.replaceChildren(); this.head.replaceChildren(el('p', { textContent: this.team.meeting ? 'I’m connecting to the others.' : 'You are on your own in this city. Press People to be with the others.' })); this.foot.hidden = true; this.wait.textContent = ''; return; }
    if (this.room !== this.coming && !chat.rooms.has(this.room)) this.go(0); if (chat.rooms.has(this.coming)) this.coming = null;
    const room = chat.rooms.get(this.room); if (this.seen && !this.choosing) chat.read(this.room);
    const state = JSON.stringify([this.room, Boolean(this.choosing), [...chat.rooms.values()].map((r) => [r.id, chat.title(r), r.in, chat.unread.get(r.id)])]);
    if (state !== this.drawn) {
      this.drawn = state; const held = this.rooms.contains(document.activeElement) && document.activeElement.dataset.room;
      const chip = (id, on, run, ...kids) => { const b = el('button', { onclick: run }, ...kids); b.dataset.room = id; b.setAttribute('aria-pressed', on); return b; };
      this.rooms.replaceChildren(...[...chat.rooms.values()].map((r) => { const n = chat.unread.get(r.id); return chip(r.id, r.id === this.room && !this.choosing, () => { this.eager = r.in; this.go(r.id); this.draw(); }, el('span', { textContent: chat.title(r) }), ...(n ? [el('i', { className: 'new', textContent: n, title: 'New messages' })] : [])); }), chip('new', Boolean(this.choosing), () => { this.choosing = this.chooser(); this.placed = null; this.draw(); this.choosing?.querySelector('input').focus(); }, 'New room'));
      if (held) this.rooms.querySelector(`[data-room="${held}"]`)?.focus({ preventScroll: true });
    }
    this.log.hidden = Boolean(this.choosing); this.foot.hidden = Boolean(this.choosing) || !(room?.in || this.room === this.coming);      // a new room takes a moment to be heard of, and can be written in at once
    if (this.eager && !this.foot.hidden) { this.eager = false; this.input.focus({ preventScroll: true }); }
    if (this.choosing) { this.wait.textContent = ''; if (this.placed !== 'new') { this.placed = 'new'; this.head.replaceChildren(this.choosing); } return; }
    this.drawHead(room); if (!room) return;
    const lines = chat.said(this.room), note = this.notes.get(this.room) ?? '', now = `${this.room} ${lines.length} ${lines.at(-1)?.n} ${note} ${lines.map((l) => chat.who(l.by)).join()}`;
    if (now !== this.shown) {
      const { log } = this, down = this.shown === null || log.scrollHeight - log.scrollTop - log.clientHeight < 60; this.shown = now;
      log.replaceChildren(...lines.map((l, i) => {
        const same = lines[i - 1]?.by === l.by && l.on - lines[i - 1].on < 300, name = el('b', { textContent: chat.who(l.by) }); name.style.color = l.by === chat.id ? '' : colourOf(l.by);
        return el('div', { className: l.by === chat.id ? 'mine' : '' }, ...(same ? [] : [el('p', { className: 'by' }, name, el('time', { textContent: clock(l.on) }))]), el('p', { textContent: l.text }));
      }), ...(lines.length || note || !room.in ? [] : [el('p', { className: 'typing', textContent: room.id === 0 ? 'Whatever you write here goes to everyone in the city.' : 'Nothing has been said here yet.' })]), ...(note ? [el('p', { className: 'told', role: 'alert', textContent: note })] : []));
      if (down) log.scrollTop = log.scrollHeight;
    }
    const waits = this.waitingFor(room, lines.at(-1)); if (this.wait.textContent !== waits) this.wait.textContent = waits; this.input.placeholder = `Write to ${chat.title(room).replace(/^Everyone$/, 'everyone')}`;
  }
  /** Who is in the room, and what you can do about it. */
  drawHead(room) {
    const { chat, el, team } = this; if (!room) { if (this.placed !== 'coming') { this.placed = 'coming'; this.head.replaceChildren(el('p', { textContent: 'I’m opening the room.' })); this.log.replaceChildren(); } return; }
    const others = room.members.filter((m) => m !== chat.id), one = !room.open && !room.name && others.length === 1 ? others[0] : null, guest = one && team.guests.get(one);
    const here = room.id === 0 ? [...team.guests.values()].map((g) => g.told.name) : others.map((id) => `${chat.who(id)}${team.guests.has(id) ? '' : ' (not here now)'}`);
    const text = one ? (guest ? team.where(guest) : 'not here now') : room.in ? (here.length ? `You and ${here.join(', ')}` : 'Only you are here') : here.join(', '), kind = JSON.stringify([room.id, room.in, Boolean(guest?.known), chat.title(room)]);
    if (kind !== this.placed) {
      this.placed = kind; const act = (label, wish, then) => el('button', { textContent: label, onclick: async () => { await team.line?.act(wish); then?.(); } });
      this.about = el('small'); this.head.replaceChildren(el('div', {}, el('b', { textContent: chat.title(room) }), this.about), ...(guest?.known ? [el('button', { textContent: 'Go to them', onclick: () => { const g = team.guests.get(one); if (g) team.goTo(g); } })] : []), ...(room.id === 0 || one ? [] : [room.in ? act('Leave room', { quit: room.id }, () => { this.go(0); this.draw(); }) : act('Join room', { join: room.id })]));
    }
    if (this.about.textContent !== text) this.about.textContent = text;
  }
  chooser() {
    const { el, team, chat } = this, name = el('input', { type: 'text', maxLength: 40, autocomplete: 'off' }), all = el('input', { type: 'checkbox' }), problem = el('p', { className: 'told', role: 'alert', hidden: true });
    const picks = [...team.guests.values()].map((g) => { const box = el('input', { type: 'checkbox', value: g.id }); return el('label', { className: 'pick' }, box, g.told.name); });
    return el('form', { className: 'choose', onsubmit: async (e) => {
      e.preventDefault(); const ids = picks.map((p) => p.firstChild).filter((b) => b.checked).map((b) => Number(b.value)), fail = (text) => { problem.textContent = text; problem.hidden = false; };
      if (all.checked && !name.value.trim()) { fail('Give the room a name, so that others can find it.'); return; } if (!all.checked && !ids.length) { fail('Pick at least one person, or let anyone join.'); return; }
      const { status, said } = await this.team.line?.act({ open: name.value.trim(), with: ids, public: all.checked }) ?? {}; if (status !== 200) { fail('That didn’t work. Try again.'); return; }
      this.coming = said.room; this.eager = true; this.go(said.room); this.draw();
    } }, el('label', {}, 'Name of the room', name), ...(picks.length ? [el('fieldset', {}, el('legend', { textContent: 'Who is in it?' }), ...picks)] : [el('p', { textContent: chat && 'Nobody else is here yet.' })]), el('label', { className: 'pick' }, all, 'Let anyone in the city see it and join'), problem, el('div', { className: 'row' }, el('button', { className: 'go', textContent: 'Start the room' }), el('button', { type: 'button', textContent: 'Cancel', onclick: () => { this.go(this.room); this.draw(); } })));
  }
}
