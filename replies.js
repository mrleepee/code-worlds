// Answers in the chat from someone whom Claude plays: a test user, or your own other window while you are not at it.
// They only answer what you typed in a page of your own, because each answer uses your Claude Code and may tell about your code.
import { ask } from './asking.js';

export const LONGEST = 100;                                                   // seconds to wait for an answer

/** Who answers what you wrote in a room: whoever you name, or whoever is nearest when there is nobody real to do it. `playable` are { id, first }, nearest first, and `present` the numbers of everyone else here. */
export function answering(text, room, { playable, present }) {
  const inside = room.id === 0 ? present : room.members.filter((id) => present.includes(id)), can = playable.filter((p) => inside.includes(p.id)), plain = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const named = can.filter((p, i) => new RegExp(`(?<![\\p{L}\\p{N}])${plain(p.first)}(?![\\p{L}\\p{N}])`, 'iu').test(text) && can.findIndex((q) => q.first === p.first) === i);
  return named.length ? named : can.length && inside.every((id) => can.some((p) => p.id === id)) ? can.slice(0, 1) : [];
}

export class Replies {
  /** `body` gives what serve.py is told besides the messages, `say` writes in the chat, `who` is the secret by which the meeting knows them, and `tell` hears { room, on } when they begin and stop writing and { room, text } when it fails. */
  constructor({ first, body, say, tell, who }) { Object.assign(this, { first, body, say, tell, who, asked: [], sessions: new Map(), stop: new AbortController() }); }     // a conversation for each room, so that nothing said in private comes up in another
  hear(room, text) {
    const as = this.who(); if (!as || this.over) return;
    if (as !== this.as) { this.as = as; this.sessions.clear(); }        // in another meeting, the same number is another room
    this.asked.push({ room, text, as }); this.tell({ room, on: true }); if (!this.busy) this.answer();
  }
  /** Nobody waits for them any longer. */
  end() { this.over = true; this.stop.abort(); for (const room of new Set([this.at, ...this.asked.map((l) => l.room)])) if (room !== undefined) this.tell({ room, on: false }); this.asked = []; }
  async answer() {
    this.busy = true;
    while (this.asked.length && !this.over) {
      const { room, as } = this.asked[0], these = (l) => l.room === room && l.as === as, lines = this.asked.filter(these).slice(-20), here = () => !this.over && this.who() === as; this.asked = this.asked.filter((l) => !these(l)); let said = {};
      if (!here()) continue;
      const late = AbortSignal.timeout(LONGEST * 1000); this.at = room; this.tell({ room, on: true });
      try { await ask({ ...this.body(), chat: lines.map((l) => l.text), session: this.sessions.get(room) ?? null }, (news) => { if (news.kind === 'done' || news.kind === 'error') said = news; }, AbortSignal.any([this.stop.signal, late]), (_, how) => fetch('visitor', how)); } catch { said = {}; }
      this.at = undefined; if (this.over) return;
      if (!here()) continue;                                           // an answer is only for the meeting that it was asked in
      const good = said.kind === 'done' && said.text; if (good) this.sessions.set(room, said.session ?? null); else this.sessions.delete(room);
      if (good && !await this.say(room, said.text, here) && here()) this.tell({ room, text: `${this.first} answered, but it didn’t get through to the chat.` });
      if (!good) this.tell({ room, text: `${this.first} can’t answer now. ${late.aborted ? 'Claude took too long. Write again to try once more.' : said.text ?? 'Claude had nothing to say. Write again to try once more.'}` });
      if (here() && !this.asked.some(these)) this.tell({ room, on: false });
    }
    this.busy = false;
  }
}
