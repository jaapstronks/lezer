// Numbered migrations, applied in order; PRAGMA user_version holds the last one applied
// (docs/reference/datamodel.md). Migrations that can lose data require special review.
import type { DatabaseSync } from 'node:sqlite';

export const MIGRATIES: readonly string[] = [
  // 1 (LZ-2): sync counter, books with their sections and search index, paired devices.
  `
  CREATE TABLE meta (
    sleutel TEXT PRIMARY KEY,
    waarde INTEGER NOT NULL
  );
  INSERT INTO meta (sleutel, waarde) VALUES ('seq', 0), ('opgeruimd_tot_seq', 0);

  CREATE TABLE boeken (
    id TEXT PRIMARY KEY,
    sha256 TEXT NOT NULL UNIQUE,
    titel TEXT NOT NULL,
    auteur TEXT NOT NULL DEFAULT '',
    taal TEXT NOT NULL DEFAULT '',
    bytes INTEGER NOT NULL,
    secties INTEGER NOT NULL,
    inhoud TEXT NOT NULL,
    geimporteerd_op TEXT NOT NULL,
    bijgewerkt_op TEXT NOT NULL,
    verwijderd_op TEXT,
    seq INTEGER NOT NULL
  );
  CREATE INDEX boeken_seq ON boeken (seq);

  -- nr is an explicit INTEGER PRIMARY KEY so the rowid the search index points at survives
  -- VACUUM (INTO), which may renumber implicit rowids. (boek_id, idx) is the real key.
  CREATE TABLE secties (
    nr INTEGER PRIMARY KEY,
    boek_id TEXT NOT NULL REFERENCES boeken (id),
    idx INTEGER NOT NULL,
    href TEXT NOT NULL,
    cfi_basis TEXT NOT NULL,
    titel TEXT,
    lineair INTEGER NOT NULL,
    tekst TEXT NOT NULL,
    tekens INTEGER NOT NULL,
    UNIQUE (boek_id, idx)
  );
  CREATE VIRTUAL TABLE secties_fts USING fts5 (
    tekst,
    content = 'secties',
    content_rowid = 'nr',
    tokenize = 'unicode61 remove_diacritics 2'
  );

  CREATE TABLE apparaten (
    id TEXT PRIMARY KEY,
    naam TEXT NOT NULL,
    geheim_hash TEXT NOT NULL UNIQUE,
    gekoppeld_op TEXT NOT NULL,
    laatst_gezien TEXT,
    ingetrokken_op TEXT
  );
  `,
  // 2 (LZ-4): annotations (a highlight with its note) and the thread of messages under each.
  // One live annotation per (book, cfi, author); a tombstone frees the spot again.
  `
  CREATE TABLE annotaties (
    id TEXT PRIMARY KEY,
    boek_id TEXT NOT NULL REFERENCES boeken (id),
    sectie_idx INTEGER NOT NULL,
    cfi TEXT NOT NULL,
    citaat_exact TEXT NOT NULL,
    citaat_voor TEXT NOT NULL DEFAULT '',
    citaat_na TEXT NOT NULL DEFAULT '',
    kleur TEXT NOT NULL,
    noot TEXT,
    auteur TEXT NOT NULL,
    gemaakt_op TEXT NOT NULL,
    bijgewerkt_op TEXT NOT NULL,
    verwijderd_op TEXT,
    seq INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX annotaties_uniek ON annotaties (boek_id, cfi, auteur)
    WHERE verwijderd_op IS NULL;
  CREATE INDEX annotaties_boek ON annotaties (boek_id, sectie_idx);
  CREATE INDEX annotaties_seq ON annotaties (seq);

  CREATE TABLE berichten (
    id TEXT PRIMARY KEY,
    annotatie_id TEXT NOT NULL REFERENCES annotaties (id),
    soort TEXT NOT NULL CHECK (soort IN ('vraag', 'antwoord', 'reactie', 'fout')),
    auteur TEXT NOT NULL,
    tekst TEXT NOT NULL,
    -- Order in the thread: the seq the message got when it was made. seq itself moves on a
    -- tombstone, and two messages can share a millisecond.
    volgnr INTEGER NOT NULL,
    gemaakt_op TEXT NOT NULL,
    bijgewerkt_op TEXT NOT NULL,
    verwijderd_op TEXT,
    seq INTEGER NOT NULL
  );
  CREATE INDEX berichten_annotatie ON berichten (annotatie_id, volgnr);
  CREATE INDEX berichten_seq ON berichten (seq);
  `,
  // 3 (LZ-5): reading position per device and book. Revoking a device keeps its rows, so a
  // position stays visible ("op iPhone was je bij 47%") until it is overwritten or the book goes.
  `
  CREATE TABLE posities (
    boek_id TEXT NOT NULL REFERENCES boeken (id),
    apparaat_id TEXT NOT NULL REFERENCES apparaten (id),
    cfi TEXT NOT NULL,
    fractie REAL NOT NULL,
    bijgewerkt_op TEXT NOT NULL,
    seq INTEGER NOT NULL,
    PRIMARY KEY (boek_id, apparaat_id)
  );
  CREATE INDEX posities_seq ON posities (seq);
  `,
  // 4 (LZ-6): a question in the reader starts a task for an agent. One task per question; its
  // id is the id of the `vraag` message. Server-internal, not synced: the reader sees the state
  // in the thread. berichten.vraag_id ties an `antwoord` or `fout` to the question it is about,
  // so "Opnieuw vragen" knows which task to restart.
  `
  CREATE TABLE vraagtaken (
    id TEXT PRIMARY KEY REFERENCES berichten (id),
    annotatie_id TEXT NOT NULL REFERENCES annotaties (id),
    boek_id TEXT NOT NULL REFERENCES boeken (id),
    status TEXT NOT NULL CHECK (status IN ('wachtend', 'bezig', 'klaar', 'fout')),
    pogingen INTEGER NOT NULL DEFAULT 0,
    antwoorden INTEGER NOT NULL DEFAULT 0,
    token_hash TEXT UNIQUE,
    reden TEXT,
    gemaakt_op TEXT NOT NULL,
    gestart_op TEXT,
    klaar_op TEXT
  );
  CREATE INDEX vraagtaken_status ON vraagtaken (status, gemaakt_op);

  ALTER TABLE berichten ADD COLUMN vraag_id TEXT;
  `,
  // 5 (LZ-16): the queue takes tasks in the order they were asked. gemaakt_op has milliseconds
  // and id is a random UUID, so two questions in one millisecond came out in random order.
  // volgnr is an explicit counter, not the implicit rowid, because VACUUM (INTO) may renumber
  // that (see secties). Existing tasks keep their insertion order.
  `
  ALTER TABLE vraagtaken ADD COLUMN volgnr INTEGER NOT NULL DEFAULT 0;
  UPDATE vraagtaken SET volgnr = rowid;
  CREATE UNIQUE INDEX vraagtaken_volgnr ON vraagtaken (volgnr);
  DROP INDEX vraagtaken_status;
  CREATE INDEX vraagtaken_wachtrij ON vraagtaken (status, volgnr);
  `,
  // 6 (LZ-26): bookmarks, a place in the book without a quote. A kind of their own, not an
  // annotation without citaat: annotaties.citaat_exact is NOT NULL, and loosening that means
  // rebuilding the table. Only additive. Only Jaap sets them, so no author column; one live
  // bookmark per (book, cfi), a tombstone frees the spot again.
  `
  CREATE TABLE bladwijzers (
    id TEXT PRIMARY KEY,
    boek_id TEXT NOT NULL REFERENCES boeken (id),
    sectie_idx INTEGER NOT NULL,
    cfi TEXT NOT NULL,
    fractie REAL NOT NULL,
    fragment TEXT NOT NULL DEFAULT '',
    gemaakt_op TEXT NOT NULL,
    bijgewerkt_op TEXT NOT NULL,
    verwijderd_op TEXT,
    seq INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX bladwijzers_uniek ON bladwijzers (boek_id, cfi)
    WHERE verwijderd_op IS NULL;
  CREATE INDEX bladwijzers_boek ON bladwijzers (boek_id, sectie_idx);
  CREATE INDEX bladwijzers_seq ON bladwijzers (seq);
  `,
  `
  ALTER TABLE boeken ADD COLUMN genre TEXT;
  ALTER TABLE boeken ADD COLUMN leesstatus TEXT;
  ALTER TABLE boeken ADD COLUMN omslag BLOB;
  ALTER TABLE boeken ADD COLUMN omslag_verwerkt INTEGER NOT NULL DEFAULT 0;
  `,
  `
  CREATE TABLE vraaginstelling (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    model TEXT NOT NULL CHECK (model IN ('standaard', 'astra', 'fable', 'opus', 'sol'))
  );
  INSERT INTO vraaginstelling (id, model) VALUES (1, 'standaard');

  ALTER TABLE vraagtaken ADD COLUMN model TEXT NOT NULL DEFAULT 'standaard'
    CHECK (model IN ('standaard', 'astra', 'fable', 'opus', 'sol'));
  `,
  // 9 (LZ-62): the model for lookups, beside the one for questions. Only additive: a table of
  // its own, one row. A lookup itself leaves nothing in the database.
  `
  CREATE TABLE opzoekinstelling (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    model TEXT NOT NULL CHECK (model IN ('standaard', 'haiku', 'sonnet'))
  );
  INSERT INTO opzoekinstelling (id, model) VALUES (1, 'standaard');
  `,
  // 10 (LZ-63): the way back after a jump, per book. NULL follows the reading status (off once
  // the book is read), 'aan' or 'uit' is Jaap's own choice. Only additive.
  `
  ALTER TABLE boeken ADD COLUMN sprongmelding TEXT CHECK (sprongmelding IN ('aan', 'uit'));
  `,
  // 11 (LZ-70): a table of contents of our own, beside the one the EPUB ships. NULL means the
  // EPUB's (boeken.inhoud) counts. Only additive.
  `
  ALTER TABLE boeken ADD COLUMN eigen_inhoud TEXT;
  `,
  // 12 (LZ-72): a task for an agent that gives an imported book a contents, when the one in the
  // EPUB is no good. A table of its own: a task in vraagtaken belongs to a question in a thread.
  // Only new imports make one, so this leaves the books that are there alone. Only additive.
  `
  CREATE TABLE inhoudtaken (
    id TEXT PRIMARY KEY,
    boek_id TEXT NOT NULL REFERENCES boeken (id),
    aanleiding TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('wachtend', 'bezig', 'klaar', 'fout')),
    pogingen INTEGER NOT NULL DEFAULT 0,
    token_hash TEXT UNIQUE,
    reden TEXT,
    gemaakt_op TEXT NOT NULL,
    gestart_op TEXT,
    klaar_op TEXT,
    volgnr INTEGER NOT NULL UNIQUE
  );
  CREATE UNIQUE INDEX inhoudtaken_open ON inhoudtaken (boek_id)
    WHERE status IN ('wachtend', 'bezig');
  `,
  // 13 (LZ-87): retain the language used to ask a question across restarts.
  `ALTER TABLE vraagtaken ADD COLUMN taal TEXT NOT NULL DEFAULT 'nl' CHECK (taal IN ('nl', 'en'));`,
];

export const SCHEMA_VERSIE = MIGRATIES.length;

export function migreer(db: DatabaseSync): void {
  const rij = db.prepare('PRAGMA user_version').get() as { user_version: number };
  const versie = Number(rij.user_version);
  if (!Number.isInteger(versie) || versie < 0 || versie > MIGRATIES.length)
    throw new Error(`unsupported database version ${versie}`);
  for (let i = versie; i < MIGRATIES.length; i++) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(MIGRATIES[i]!);
      db.exec(`PRAGMA user_version = ${i + 1}`);
      db.exec('COMMIT');
    } catch (fout) {
      db.exec('ROLLBACK');
      throw fout;
    }
  }
}
