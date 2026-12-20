#!/usr/bin/env node
// Codex stand-in for the worker routing test. Echo the selected model to the task's own thread.
import { readFileSync } from 'node:fs';
if (process.argv.includes('--version')) {
  console.log('codex-cli 0.179.0');
  process.exit(0);
}
if (!process.env.LEZER_AGENT) throw new Error('LEZER_AGENT ontbreekt');
const model = process.argv[process.argv.indexOf('--model') + 1];
const prompt = readFileSync(0, 'utf8');
const id = /annotatie ([0-9a-f-]{36})/.exec(prompt)?.[1];
const resultaat = await fetch(process.env.LEZER_URL + '/api/annotaties/' + id + '/berichten', {
  method: 'POST',
  headers: {
    Authorization: 'Bearer ' + process.env.LEZER_TOKEN,
    'X-Lezer-Agent': process.env.LEZER_AGENT,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ tekst: model }),
});
if (!resultaat.ok) process.exitCode = 1;
