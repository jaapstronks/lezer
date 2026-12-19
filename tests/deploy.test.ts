import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';

function temporaryHome(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'lezer-deploy-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const bin = join(home, 'bin');
  mkdirSync(bin);
  // The installer prepends the directory of node to PATH. Keep the fake commands there too.
  symlinkSync(process.execPath, join(bin, 'node'));
  const log = join(home, 'calls');
  const env = {
    HOME: home,
    PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`,
    CALL_LOG: log,
    NODE_BIN: process.execPath,
  };
  const command = (name: string, body: string) =>
    writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`, { mode: 0o700 });
  return { home, log, env, command };
}

test(
  'installer requests the missing tokens before building or starting units',
  { skip: process.platform !== 'linux' },
  (t) => {
    const { home, log, env, command } = temporaryHome(t);
    for (const name of ['npm', 'systemctl', 'sleep']) {
      command(name, `echo '${name}' >> "$CALL_LOG"`);
    }
    const install = () =>
      spawnSync('bash', ['deploy/install.sh'], {
        env: { ...env, ORIGIN: 'https://lezer.example' },
        encoding: 'utf8',
      });
    const settings = join(home, '.config/lezer/env');
    const first = install();
    assert.equal(first.status, 1, first.stderr);
    assert.match(first.stderr, /missing LEZER_AGENT_TOKEN and LEZER_PAIR_TOKEN/);
    assert.match(first.stderr, /rerun deploy\/install.sh/);
    assert.match(readFileSync(settings, 'utf8'), /^LEZER_AGENT_TOKEN=$/m);
    assert.match(readFileSync(settings, 'utf8'), /^LEZER_PAIR_TOKEN=$/m);
    assert.ok(!existsSync(log));

    const agent = 'a'.repeat(32);
    appendFileSync(settings, `\nLEZER_AGENT_TOKEN="${agent}"\nLEZER_PAIR_TOKEN=''\n`);
    const second = install();
    assert.equal(second.status, 1, second.stderr);
    assert.match(second.stderr, /missing LEZER_PAIR_TOKEN/);
    assert.ok(!second.stderr.includes(agent));
    assert.ok(!existsSync(log));

    appendFileSync(settings, `LEZER_PAIR_TOKEN=${'b'.repeat(32)}\n`);
    const third = install();
    assert.equal(third.status, 0, third.stderr);
    assert.match(readFileSync(log, 'utf8'), /^npm\nnpm\nsystemctl\n/m);
    assert.ok(existsSync(join(home, '.config/systemd/user/lezer.service')));
  },
);

for (const notification of ['unset', 'empty', 'custom'] as const) {
  test(`backup without a destination keeps seven days of snapshots and handles ${notification} notify`, (t) => {
    const { home, log, env, command } = temporaryHome(t);
    const data = join(home, 'data');
    const backup = join(data, 'backup');
    mkdirSync(backup, { recursive: true });
    const db = new DatabaseSync(join(data, 'lezer.sqlite'));
    db.exec("CREATE TABLE proef (tekst TEXT); INSERT INTO proef VALUES ('Een proefzin.')");
    db.close();
    const old = join(backup, 'lezer-old.sqlite');
    const recent = join(backup, 'lezer-recent.sqlite');
    const unrelated = join(backup, 'other.sqlite');
    for (const file of [old, recent, unrelated]) {
      writeFileSync(file, 'fixture');
      const age = new Date(Date.now() - (file === recent ? 6 : 8) * 86_400_000);
      utimesSync(file, age, age);
    }
    command('claude-notify', 'echo default >> "$CALL_LOG"');
    command('custom-notify', 'echo custom >> "$CALL_LOG"');
    const notify =
      notification === 'unset'
        ? {}
        : {
            LEZER_NOTIFY_BIN: notification === 'empty' ? '' : join(home, 'bin/custom-notify'),
          };
    const result = spawnSync('bash', ['deploy/backup.sh'], {
      env: { ...env, ...notify, LEZER_DATA: data },
      encoding: 'utf8',
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /staat alleen lokaal/);
    assert.ok(!existsSync(old));
    assert.ok(existsSync(recent));
    assert.ok(existsSync(unrelated));
    const snapshot = readdirSync(backup).filter((name) => /^lezer-\d.*\.sqlite$/.test(name));
    assert.equal(snapshot.length, 1);
    const [name] = snapshot;
    assert.ok(name);
    const copy = new DatabaseSync(join(backup, name), { readOnly: true });
    try {
      assert.equal(copy.prepare('SELECT tekst FROM proef').get()?.tekst, 'Een proefzin.');
    } finally {
      copy.close();
    }
    if (notification === 'empty') assert.ok(!existsSync(log));
    else
      assert.equal(
        readFileSync(log, 'utf8').trim(),
        notification === 'unset' ? 'default' : 'custom',
      );
  });
}

test('a configured remote backup that fails keeps the older local snapshots', (t) => {
  const { home, log, env, command } = temporaryHome(t);
  const data = join(home, 'data');
  const backup = join(data, 'backup');
  mkdirSync(backup, { recursive: true });
  const db = new DatabaseSync(join(data, 'lezer.sqlite'));
  db.exec('CREATE TABLE proef (tekst TEXT)');
  db.close();
  const old = join(backup, 'lezer-old.sqlite');
  writeFileSync(old, 'fixture');
  const age = new Date(Date.now() - 8 * 86_400_000);
  utimesSync(old, age, age);
  command('ssh', 'echo failed >> "$CALL_LOG"; exit 1');
  const result = spawnSync('bash', ['deploy/backup.sh'], {
    env: {
      ...env,
      LEZER_DATA: data,
      LEZER_BACKUP_SSH: 'reader@lezer.example',
      LEZER_BACKUP_DIR: '/backups/lezer',
      LEZER_NOTIFY_BIN: '',
    },
    encoding: 'utf8',
  });
  assert.equal(result.status, 1, result.stderr);
  assert.equal(readFileSync(log, 'utf8').trim(), 'failed');
  assert.ok(existsSync(old));
});
