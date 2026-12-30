// What was said in the rooms you are in, and what you haven't read. chat.py is the other end. Nothing here draws anything.
const whole = (n) => Number.isSafeInteger(n) && n >= 0, KEEP = 300;

export class Chat {
  constructor() { this.reset(null); }
  reset(id) { Object.assign(this, { id, since: 0, rooms: new Map(), lines: new Map(), names: new Map(), unread: new Map(), seen: new Set(), fresh: true, top: 0 }); }

  /** Take in what the meeting told. Returns the lines that are new, without your own and without what was said before you came. The meeting may be run by anyone, so odd things are left out. */
  take(said) {
    if (said.id !== this.id) { const began = this.id !== null; this.reset(said.id); if (began) return []; }           // someone new to this meeting: hear it all from the start
    for (const [n, name] of Object.entries(said.names ?? {})) if (typeof name === 'string') this.names.set(Number(n), name.slice(0, 30));
    const had = this.rooms; this.rooms = new Map(); let again = false;
    for (const r of Array.isArray(said.rooms) ? said.rooms : []) {
      if (!whole(r?.id) || typeof r.name !== 'string' || !Array.isArray(r.members)) continue;
      const room = { id: r.id, name: r.name.slice(0, 40), open: r.open === true, in: r.in === true, members: r.members.filter(whole) }; this.rooms.set(r.id, room);
      if (room.in && !had.get(r.id)?.in && !this.fresh) again = true;    // what was said there before has lower numbers
    }
    const news = [], { top } = this;                                   // a lower number that comes now was said in a room before you joined it
    for (const l of Array.isArray(said.lines) ? said.lines : []) {
      if (!whole(l?.n) || !whole(l.room) || !whole(l.by) || typeof l.text !== 'string' || !Number.isFinite(l.on) || this.seen.has(l.n)) continue;
      const line = { n: l.n, room: l.room, by: l.by, text: l.text.slice(0, 1500), on: l.on }, all = this.lines.get(l.room) ?? []; this.seen.add(l.n); this.since = Math.max(this.since, l.n); this.top = Math.max(this.top, l.n);
      all.push(line); all.sort((a, b) => a.n - b.n); if (all.length > KEEP) all.shift(); this.lines.set(l.room, all);
      if (line.by !== this.id && !this.fresh && line.n > top) { news.push(line); this.unread.set(l.room, (this.unread.get(l.room) ?? 0) + 1); }
    }
    if (again) this.since = 0;
    this.fresh = false;
    for (const id of [...this.lines.keys()]) if (!this.rooms.get(id)?.in) { this.lines.delete(id); this.unread.delete(id); this.seen = new Set([...this.lines.values()].flat().map((l) => l.n)); }
    return news;
  }
  read(room) { this.unread.delete(room); }
  get waiting() { return [...this.unread.values()].reduce((sum, n) => sum + n, 0); }
  said(room) { return this.lines.get(room) ?? []; }
  who(id) { return id === this.id ? 'You' : this.names.get(id) ?? 'Someone who left'; }
  title(room) {
    if (!room) return ''; if (room.id === 0) return 'Everyone';
    if (room.name) return room.open ? `# ${room.name}` : room.name;
    return room.members.filter((m) => m !== this.id).map((m) => this.who(m)).join(', ') || 'Only you';
  }
  /** The private room with just this person, if there is one. */
  with(id) { return [...this.rooms.values()].find((r) => r.in && !r.open && !r.name && r.members.length === 2 && r.members.includes(id)); }
}

/** What you wrote in this page, by which a test user knows your words. The meeting says who wrote a line, and whoever runs it could say that it was you. */
export class Written {
  constructor() { this.all = []; }
  add(room, text) { this.all.push({ room, text }); if (this.all.length > 100) this.all.shift(); }
  /** The one that a line is, unless it is in `used`. Only letters and digits count, because the meeting tidies the rest. */
  find(line, used) { const bare = (text) => text.replace(/[^\p{L}\p{N}]/gu, ''); return this.all.find((w) => w.room === line.room && !used.has(w) && bare(w.text) === bare(line.text)); }
}

/** Whether a test user should answer: when the one who plays them wrote to them, and not to a crowd without naming them. */
export function meant(line, room, { owner, tester, name, present }) {
  if (line.by !== owner || !room?.in) return false;
  if (room.members.length === 2 && room.members.includes(tester)) return true;
  return new RegExp(`\\b${name}\\b`, 'i').test(line.text) || (room.id === 0 && present === 1);
}
