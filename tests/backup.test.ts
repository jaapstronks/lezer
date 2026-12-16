// LZ-3: the nightly snapshot is a full, consistent copy while the server holds the store open.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { snapshot } from '../src/lib/server/backup.ts';

const map = mkdtempSync(join(tmpdir(), 'lezer-backup-'));
after(() => rmSync(map, { recursive: true, force: true }));

test('a snapshot holds what is still only in the WAL of an open store', () => {
  const bron = join(map, 'lezer.sqlite');
  const open = new DatabaseSync(bron);
  open.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0');
  open.exec('CREATE TABLE boeken (id TEXT PRIMARY KEY, titel TEXT)');
  open.prepare('INSERT INTO boeken VALUES (?, ?)').run('b1', 'Nog niet gecheckpoint');

  const doel = join(map, 'kopie.sqlite');
  snapshot(bron, doel);
  open.close();

  const kopie = new DatabaseSync(doel, { readOnly: true });
  assert.deepEqual(
    { ...kopie.prepare('SELECT titel FROM boeken WHERE id = ?').get('b1') },
    { titel: 'Nog niet gecheckpoint' },
  );
  assert.equal(
    (kopie.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check,
    'ok',
  );
  kopie.close();
});

test('a snapshot never overwrites a file that holds data', () => {
  const bron = join(map, 'lezer.sqlite');
  const doel = join(map, 'bestaand.sqlite');
  writeFileSync(doel, 'niet overschrijven');
  assert.throws(() => snapshot(bron, doel));
});
