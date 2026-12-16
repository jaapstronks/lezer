// A consistent copy of the SQLite store while the server keeps running: VACUUM INTO reads one
// snapshot (WAL included) and writes a compact, self-contained file. deploy/backup.sh calls this
// through deploy/snapshot.ts; the books themselves are files and are copied as they are.
import { DatabaseSync } from 'node:sqlite';

/** Writes a snapshot of `bron` to `doel`. Refuses a `doel` that already holds data. */
export function snapshot(bron: string, doel: string): void {
  const db = new DatabaseSync(bron, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    db.prepare('VACUUM INTO ?').run(doel);
  } finally {
    db.close();
  }
}
