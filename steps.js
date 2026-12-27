// The first steps: what someone new is shown in the city, one thing at a time, ticked off as they do it.
// To add one, put it in the list below and call did('its id') in main.js where it happens. Keys go in [brackets].

/** The steps for a city. `person` is who to talk to first and `example` a building worth looking up; either may be missing. */
export function firstSteps({ person, example }) {
  return [
    { id: 'walk', title: 'Walk', how: '[W] [A] [S] [D], or click where you want to go. Drag to look around.' },
    { id: 'talk', title: 'Ask someone what they do', how: person ? `Follow the pink dots to the ${person} and press [E].` : 'Walk up to anyone and press [E].' },
    { id: 'find', title: 'Look up a building', how: example ? `Press [/], type ${example} and pick it from the list. You are taken there.` : 'Press [/], type a name and pick it from the list. You are taken there.' },
    ...(example ? [{ id: 'links', title: 'See what depends on it', how: `At ${example}, press [C]. Teal lines go to what it uses. Pink lines go to what uses it.` }] : []),
    { id: 'ask', title: 'Ask Claude anything else', how: 'Press [Q] and type a question. Claude reads the code to answer it.' },
  ];
}

/** Which steps are done. `saved` is what `keep` gave last time. */
export class Progress {
  constructor(steps, saved = null) {
    this.steps = steps; this.over = saved === 'over';
    this.done = new Set((this.over ? '' : saved ?? '').split(',').filter((id) => steps.some((s) => s.id === id)));
  }
  /** Returns whether that was news. */
  did(id) {
    if (this.over || this.done.has(id) || !this.steps.some((s) => s.id === id)) return false;
    this.done.add(id); return true;
  }
  get now() { return this.over ? null : this.steps.find((s) => !this.done.has(s.id)) ?? null; }
  get finished() { return !this.over && !this.now; }
  get keep() { return this.over || this.finished ? 'over' : [...this.done].join(','); }
  close() { this.over = true; }
  again() { this.over = false; this.done.clear(); }
}

/** A line of help as [text, isKey] pieces. */
export const pieces = (how) => how.split(/\[(.+?)\]/).map((text, i) => [text, i % 2 === 1]).filter(([text]) => text);
