// What happens to the work when a service stops. No drawing here: main.js shows it and
// sim.test.mjs checks it. The project's "traffic" says which lever plays which role, what
// each step of a job needs, and what the code does when something is missing. A role nobody
// plays never fails: a project without a queue hands work straight to whoever does it.
// With "queueInMemory" the queue is part of the program that does the work, and is lost with it.
export const ENDS = ['done', 'gaps', 'failed', 'forgotten', 'away'];
const REDO = ['forgotten', 'failed', 'gaps', 'stuck'];
const RULES = {                                    // one city second counts as a minute
  every: 9,          // a new arrival
  walk: 16,          // from the quay to the desk
  job: 12,           // one piece of work, start to finish
  workers: 2,        // how many are worked on at once
  pass: 0,           // how long a login lasts without the login service
  check: null,       // how often stuck work is looked for. null: never
  stale: 40,         // how old it must be to count as stuck
  comesBack: null,   // when work cut off with its worker is queued again. null: never
};
const WORDS = {
  noFront: 'was turned away: nobody was at the desk', noLogin: 'was turned away: its owner could not sign in',
  noStore: 'was turned away: the desk could not save it', noQueue: 'was saved, but could not be queued',
  noStoreWaiting: 'was given up: the database could not be reached', noStoreWorking: 'failed halfway: the database was gone',
  cutOff: 'stopped halfway', died: 'died halfway, and the failure could not be written down',
  lost: 'was lost with the program that held it', back: 'came back to the queue', found: 'was found stuck and marked as failed', done: 'finished', gaps: 'finished with gaps',
};

export class Sim {
  constructor(services, traffic) {
    this.traffic = traffic ?? null;
    this.roles = traffic?.roles ?? {};
    this.steps = traffic?.steps ?? [];
    this.item = traffic?.item ?? 'Item';
    this.words = { ...WORDS, ...traffic?.words };
    this.rules = { ...RULES, ...traffic?.rules };
    this.storeDown = { arriving: 'away', waiting: 'failed', working: 'failed', ...traffic?.storeDown };
    this.up = Object.fromEntries(services.map((s) => [s, true]));
    this.since = {};
    this.time = 0; this.count = 0;
    this.next = traffic ? 2 : Infinity; this.checkAt = this.rules.check ?? Infinity;
    this.papers = []; this.queue = []; this.log = [];
    this.jobs = Array.from({ length: traffic ? this.rules.workers : 0 }, () => null);
  }

  /** Is whoever plays this role running? */
  has(role) { return this.up[this.roles[role]] ?? true; }
  /** Without workers of its own, the work is done by the service that took it in. */
  get hands() { return this.roles.workers ? 'workers' : 'front'; }

  note(text) { this.log.unshift({ text, time: this.time }); this.log.length = Math.min(this.log.length, 40); }
  end(paper, state, why) { paper.state = state; paper.why = why; paper.ended = this.time; this.note(`${this.item} ${paper.id} ${why}`); }

  set(service, on) {
    if (this.up[service] === on) return;
    this.up[service] = on;
    this.since[service] = this.time;
    if (service === this.roles[this.hands] && !on) {
      const { comesBack } = this.rules;
      this.jobs.forEach((paper, i) => {
        if (!paper) return;
        this.jobs[i] = null;
        paper.state = 'stuck'; paper.back = comesBack === null ? null : paper.taken + comesBack;
        this.note(`${this.item} ${paper.id} ${this.words.cutOff}`);
      });
      if (this.traffic?.queueInMemory) for (const paper of this.queue.splice(0)) this.end(paper, 'forgotten', this.words.lost);
    }
  }

  /** Someone at the desk with something to hand in. */
  arrive(paper) {
    const { words } = this;
    if (!this.has('front')) return this.end(paper, 'away', words.noFront);
    if (!this.has('login') && this.time - this.since[this.roles.login] > this.rules.pass) return this.end(paper, 'away', words.noLogin);
    if (!this.has('store') && this.storeDown.arriving) return this.end(paper, this.storeDown.arriving, words.noStore);
    const missing = this.traffic.arrive?.find((step) => !this.up[step.needs]);
    if (missing) return this.end(paper, missing.end, missing.why);
    if (!this.has('queue')) return this.end(paper, this.traffic.queueDown ?? 'away', words.noQueue);
    paper.state = 'waiting'; this.queue.push(paper);
  }

  take(slot) {
    const paper = this.queue.shift();
    if (!this.has('store')) return this.end(paper, this.storeDown.waiting, this.words.noStoreWaiting);
    Object.assign(paper, { state: 'working', taken: this.time, gaps: [], did: 0, back: null });
    this.jobs[slot] = paper;
  }

  work(slot, dt) {
    const paper = this.jobs[slot], before = paper.did, { words, storeDown } = this;
    paper.did = Math.min(1, before + dt / this.rules.job);
    if (!this.has('store')) {
      this.jobs[slot] = null;
      if (storeDown.working !== 'stuck') return this.end(paper, storeDown.working, words.noStoreWorking);
      paper.state = 'stuck';
      return this.note(`${this.item} ${paper.id} ${words.died}`);
    }
    for (const step of this.steps) {               // "until" is needed all the way there, "at" only in passing
      const now = step.until ? paper.did < step.until : before < step.at && paper.did >= step.at;
      if (!now || this.up[step.needs]) continue;
      if (step.fail) { this.jobs[slot] = null; return this.end(paper, 'failed', step.fail); }
      if (!paper.gaps.includes(step.gap)) paper.gaps.push(step.gap);
    }
    if (paper.did < 1) return;
    this.jobs[slot] = null;
    if (paper.gaps.length) this.end(paper, 'gaps', `${words.gaps}: ${paper.gaps.join(', ')}`); else this.end(paper, 'done', words.done);
  }

  /** A regular job that looks for stuck work. It needs the clock, the queue, the workers and the database itself. */
  check() {
    if (!['clock', 'queue', this.hands, 'store'].every((role) => this.has(role))) return;
    for (const p of this.papers) if (p.state === 'stuck' && this.time - p.taken > this.rules.stale) this.end(p, 'failed', this.words.found);
  }

  get canReprocess() { return ['front', 'store', 'queue'].every((role) => this.has(role)) && this.papers.some((p) => REDO.includes(p.state)); }
  /** What a person has to do afterwards: send each one through again. */
  reprocess() {
    if (!this.canReprocess) return 0;
    const list = this.papers.filter((p) => REDO.includes(p.state));
    for (const p of list) { p.state = 'waiting'; p.back = null; p.why = null; this.queue.push(p); }
    this.note(`${list.length} sent through again by hand`);
    return list.length;
  }

  step(dt) {
    this.time += dt;
    if (this.time >= this.next) { this.next += this.rules.every; this.papers.push({ id: ++this.count, state: 'arriving', born: this.time }); }
    for (const p of this.papers) {
      if (p.state === 'arriving' && this.time - p.born >= this.rules.walk) this.arrive(p);
      if (p.back && this.time >= p.back && this.has('queue') && ['stuck', 'failed'].includes(p.state)) { p.back = null; p.state = 'waiting'; this.queue.push(p); this.note(`${this.item} ${p.id} ${this.words.back}`); }
    }
    for (let i = 0; i < this.jobs.length; i++) {
      if (this.jobs[i]) this.work(i, dt);
      if (!this.jobs[i] && this.has(this.hands) && this.has('queue') && this.queue.length) this.take(i);
    }
    if (this.time >= this.checkAt) { this.checkAt += this.rules.check; this.check(); }
    const old = this.papers.length - 400;            // forget the oldest settled ones
    if (old > 0) { let drop = old; this.papers = this.papers.filter((p) => !(drop > 0 && ['done', 'away'].includes(p.state) && drop--)); }
  }

  get tally() {
    const t = { arriving: 0, waiting: 0, working: 0, stuck: 0, done: 0, gaps: 0, failed: 0, forgotten: 0, away: 0 };
    for (const p of this.papers) t[p.state]++;
    return t;
  }
}
