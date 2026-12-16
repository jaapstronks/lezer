// The one SQLite connection of the server process (the only writer, docs/reference/datamodel.md).
import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.ts';
import { meldWijziging } from './live.ts';
import { migreer } from './schema.ts';

let verbinding: DatabaseSync | undefined;
// The seq the running transaction took last; after COMMIT the open readers hear of it (LZ-8).
let genomen = 0;

export function boekenMap(): string {
  return join(config().data, 'boeken');
}

export function db(): DatabaseSync {
  if (verbinding) return verbinding;
  const data = config().data;
  mkdirSync(join(data, 'boeken'), { recursive: true, mode: 0o700 });
  const pad = join(data, 'lezer.sqlite');
  const nieuw = new DatabaseSync(pad);
  chmodSync(pad, 0o600);
  nieuw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000');
  migreer(nieuw);
  verbinding = nieuw;
  return nieuw;
}

/** Tests only: close the connection so the next db() opens LEZER_DATA afresh. */
export function sluitDb(): void {
  verbinding?.close();
  verbinding = undefined;
}

/**
 * Runs `werk` in one IMMEDIATE transaction. Synchronous on purpose: nothing interleaves. When
 * the transaction took a seq, every open reader gets `wijziging` once it is committed (LZ-8).
 */
export function transactie<T>(werk: (d: DatabaseSync) => T): T {
  const d = db();
  d.exec('BEGIN IMMEDIATE');
  genomen = 0;
  let uit: T;
  try {
    uit = werk(d);
    d.exec('COMMIT');
  } catch (fout) {
    d.exec('ROLLBACK');
    genomen = 0;
    throw fout;
  }
  const seq = genomen;
  genomen = 0;
  if (seq) meldWijziging(seq);
  return uit;
}

/** Next sync sequence number; call inside the transaction of the write it numbers. */
export function volgendeSeq(d: DatabaseSync): number {
  const rij = d
    .prepare("UPDATE meta SET waarde = waarde + 1 WHERE sleutel = 'seq' RETURNING waarde")
    .get() as { waarde: number };
  genomen = Number(rij.waarde);
  return genomen;
}

export const nu = (): string => new Date().toISOString();
