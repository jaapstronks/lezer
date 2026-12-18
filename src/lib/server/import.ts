// Importing an EPUB: dedupe on sha256, read it (epub.ts), write the file and the rows.
// The file lands in boeken/<sha256>.epub via a temporary name and a rename, so a half-written
// file never carries the final name. A book whose contents is no good gets a task for an agent in
// the same transaction (LZ-72).
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.ts';
import { boekenMap, db, nu, transactie, volgendeSeq } from './db.ts';
import { leesEpub, type EpubGrenzen } from './epub.ts';
import { boekMetId, type Boek } from './boeken.ts';
import { beoordeelInhoud } from './inhoudtaak/beoordeling.ts';
import { maakInhoudtaak } from './inhoudtaak/taken.ts';
import { wekWerker } from './vraag/wekker.ts';

export interface ImportUitkomst {
  boek: Boek;
  /** false when the same file (sha256) was already in the library. */
  nieuw: boolean;
}

export async function importeer(bytes: Uint8Array, grenzen?: EpubGrenzen): Promise<ImportUitkomst> {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const bestaand = zoekSha(sha256);
  if (bestaand && bestaand.verwijderd_op === null)
    return { boek: boekMetId(bestaand.id)!, nieuw: false };

  // Read before anything is written: an EPUB that fails here leaves no trace.
  const gelezen = await leesEpub(bytes, grenzen);
  const aanleiding = config().modellen.inhoud ? beoordeelInhoud(gelezen) : null;

  const pad = join(boekenMap(), `${sha256}.epub`);
  if (!existsSync(pad)) {
    const tijdelijk = `${pad}.${randomUUID()}.tmp`;
    writeFileSync(tijdelijk, bytes, { mode: 0o600 });
    renameSync(tijdelijk, pad);
  }

  // Synchronous, so the second look at sha256 and the write cannot interleave with another import.
  const [id, nieuw] = transactie((d): [string, boolean] => {
    const rij = zoekSha(sha256);
    if (rij && rij.verwijderd_op === null) return [rij.id, false];
    const tijd = nu();
    const seq = volgendeSeq(d);
    // A deleted book comes back with its id, so annotations made before stay with it.
    if (rij) {
      d.prepare(
        'UPDATE boeken SET verwijderd_op = NULL, bijgewerkt_op = ?, seq = ? WHERE id = ?',
      ).run(tijd, seq, rij.id);
      if (aanleiding) maakInhoudtaak(d, rij.id, aanleiding);
      return [rij.id, true];
    }
    const nieuwId = randomUUID();
    d.prepare(
      `INSERT INTO boeken (id, sha256, titel, auteur, taal, bytes, secties, inhoud,
         geimporteerd_op, bijgewerkt_op, seq, genre, omslag, omslag_verwerkt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    ).run(
      nieuwId,
      sha256,
      gelezen.titel,
      gelezen.auteur,
      gelezen.taal,
      bytes.byteLength,
      gelezen.secties.length,
      JSON.stringify(gelezen.inhoud),
      tijd,
      tijd,
      seq,
      gelezen.genre,
      gelezen.omslag,
    );
    const sectie = d.prepare(
      `INSERT INTO secties (boek_id, idx, href, cfi_basis, titel, lineair, tekst, tekens)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING nr`,
    );
    const zoek = d.prepare('INSERT INTO secties_fts (rowid, tekst) VALUES (?, ?)');
    for (const s of gelezen.secties) {
      const { nr } = sectie.get(
        nieuwId,
        s.idx,
        s.href,
        s.cfi_basis,
        s.titel,
        s.lineair ? 1 : 0,
        s.tekst,
        s.tekst.length,
      ) as { nr: number };
      zoek.run(nr, s.tekst);
    }
    if (aanleiding) maakInhoudtaak(d, nieuwId, aanleiding);
    return [nieuwId, true];
  });
  if (nieuw && aanleiding) wekWerker();
  return { boek: boekMetId(id)!, nieuw };
}

function zoekSha(sha256: string): { id: string; verwijderd_op: string | null } | undefined {
  return db().prepare('SELECT id, verwijderd_op FROM boeken WHERE sha256 = ?').get(sha256) as
    { id: string; verwijderd_op: string | null } | undefined;
}
