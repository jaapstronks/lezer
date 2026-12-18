import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { parseEnv } from 'node:util';

const script = resolve('scripts/setup-local.ts');

test('setup adds only missing local tokens and keeps all other settings', () => {
  const map = mkdtempSync(join(tmpdir(), 'lezer-setup-'));
  try {
    const pad = join(map, '.env');
    const agent = 'a'.repeat(32);
    const inhoud = `# My settings\nPORT=6123\nLEZER_AGENT_TOKEN='${agent}'\nLEZER_PAIR_TOKEN=""\nLEZER_VRAAG_MODEL=sonnet\n`;
    writeFileSync(pad, inhoud, { mode: 0o600 });
    const run = () => spawnSync(process.execPath, [script], { cwd: map, encoding: 'utf8' });
    const eerste = run();
    assert.equal(eerste.status, 0);
    const nieuw = readFileSync(pad, 'utf8');
    const env = parseEnv(nieuw);
    assert(nieuw.startsWith(inhoud), 'Existing lines changed');
    assert(env.LEZER_AGENT_TOKEN === agent, 'Existing agent token changed');
    assert(env.LEZER_PAIR_TOKEN && env.LEZER_PAIR_TOKEN.length >= 32, 'No valid pairing token');
    assert(env.LEZER_PAIR_TOKEN !== agent, 'Tokens must be different');
    assert(!(eerste.stdout + eerste.stderr).includes(env.LEZER_PAIR_TOKEN), 'Token in output');
    assert.equal(run().status, 0);
    assert(readFileSync(pad, 'utf8') === nieuw, 'Second run changed the file');
  } finally {
    rmSync(map, { recursive: true, force: true });
  }
});
