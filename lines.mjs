// Prints every line of a city that gets a voice, for speak.py:  node lines.mjs data/<city>/world.json [the same of its pull requests]
import { readFileSync } from 'node:fs';
import { Jobs } from './jobs.js';
import { script } from './voices.js';

const lines = new Map();
for (const file of process.argv.slice(2)) for (const line of script(new Jobs(JSON.parse(readFileSync(file, 'utf8'))))) lines.set(line.key, line);
process.stdout.write(JSON.stringify([...lines.values()]));
