#!/usr/bin/env node
// A fake claude-notify for the question worker's tests (LZ-6): appends its arguments to
// $HOME/notify.jsonl.
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

appendFileSync(
  join(process.env.HOME ?? '.', 'notify.jsonl'),
  `${JSON.stringify(process.argv.slice(2))}\n`,
);
