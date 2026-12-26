// Prints every line of a city that gets a voice, for speak.py:  node lines.mjs data/<city>/world.json
import { readFileSync } from 'node:fs';
import { Jobs } from './jobs.js';
import { script } from './voices.js';

process.stdout.write(JSON.stringify(script(new Jobs(JSON.parse(readFileSync(process.argv[2], 'utf8'))))));
