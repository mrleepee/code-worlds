// Lays the tracks of the circuit board beside the page, so that you can walk about meanwhile. It says { ask, gone } first, then { ask, tracks } as they come, and { ask, done } at the end.
import { Router } from './tracks.js';

const ALONG = 60;                                                      // milliseconds of work between two answers
let router = null, todo = [], ask = 0, awake = false;

function work() {
  const until = performance.now() + ALONG, tracks = [];
  while (todo.length && performance.now() < until) { const [to, importers] = todo.shift(); for (const { cells, ...t } of router.lay(to, importers)) tracks.push(t); }
  awake = todo.length > 0; postMessage({ ask, tracks, done: !awake });
  if (awake) setTimeout(work);
}

onmessage = ({ data }) => {
  if (data.blocks) router = new Router(data.blocks, data.bounds);
  if (!data.imports) return;
  const found = router.ask(data.imports); todo = found.todo; ask = data.ask; postMessage({ ask, gone: found.gone });
  if (!awake) { awake = true; setTimeout(work); }
};
