// Answers in the chat from someone whom Claude plays: a test user, or your own other window while you are not at it.
// They only answer what you typed in a page of your own, because each answer uses your Claude Code and may tell about your code.
import { ask } from './asking.js';

const LONGEST = 100;                                                   // seconds to wait for an answer

/** Who answers what you wrote in a room: whoever you name, or whoever is nearest when there is nobody real to do it. `playable` are { id, first }, nearest first, and `present` the numbers of everyone else here. */
export function answering(text, room, { playable, present }) {
  const inside = room.id === 0 ? present : room.members.filter((id) => present.includes(id)), can = playable.filter((p) => inside.includes(p.id)), plain = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const named = can.filter((p, i) => new RegExp(`(?<![\\p{L}\\p{N}])${plain(p.first)}(?![\\p{L}\\p{N}])`, 'iu').test(text) && can.findIndex((q) => q.first === p.first) === i);
  return named.length ? named : can.length && inside.every((id) => can.some((p) => p.id === id)) ? can.slice(0, 1) : [];
}

export class Replies {
  /** `body` gives what serve.py is told besides the messages, `say` writes in the chat, `tell` hears { room, on } when they begin and stop writing and { room, text } when it fails, and `back` is whether they are there themselves after all. */
  constructor({ first, body, say, tell, back = () => false }) { Object.assign(this, { first, body, say, tell, back, asked: [], sessions: new Map(), stop: new AbortController() }); }     // a conversation for each room, so that nothing said in private comes up in another
  hear(room, text) { this.asked.push({ room, text }); this.tell({ room, on: true }); if (!this.busy) this.answer(); }
  end() { this.over = true; this.stop.abort(); }
  async answer() {
    this.busy = true;
    while (this.asked.length && !this.over) {
      const { room } = this.asked[0], lines = this.asked.filter((l) => l.room === room).slice(-20); this.asked = this.asked.filter((l) => l.room !== room); let said = {};
      const late = AbortSignal.timeout(LONGEST * 1000);
      try { await ask({ ...this.body(), chat: lines.map((l) => l.text), session: this.sessions.get(room) ?? null }, (news) => { if (news.kind === 'done' || news.kind === 'error') said = news; }, AbortSignal.any([this.stop.signal, late]), (_, how) => fetch('visitor', how)); } catch { said = {}; }
      if (this.over) return;
      const good = said.kind === 'done' && said.text; if (good) this.sessions.set(room, said.session ?? null); else this.sessions.delete(room);
      if (good && !this.back() && !await this.say(room, said.text)) this.tell({ room, text: `${this.first} answered, but it didn’t get through to the chat.` });
      if (!good) this.tell({ room, text: `${this.first} can’t answer now. ${late.aborted ? 'Claude took too long. Write again to try once more.' : said.text ?? 'Claude had nothing to say. Write again to try once more.'}` });
      if (!this.asked.some((l) => l.room === room)) this.tell({ room, on: false });
    }
    this.busy = false;
  }
}
