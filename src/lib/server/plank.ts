import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  SPRONGMELDINGEN,
  type Boekgegevens,
  type Plankboek,
  type Sprongmelding,
} from '../plank.ts';
import { boekenMap, db, nu, transactie, volgendeSeq } from './db.ts';
import { vereisBoek } from './boeken.ts';
import { leesTegel } from './epub.ts';
import { ongeldig } from './http.ts';

let verwerking: Promise<void> | undefined;
async function vulTegels(id?: string) {
  const selectie =
    'SELECT id, sha256 FROM boeken WHERE omslag_verwerkt = 0 AND verwijderd_op IS NULL';
  const boeken = id
    ? db()
        .prepare(selectie + ' AND id = ?')
        .all(id)
    : db().prepare(selectie).all();
  const bewaarTegel = db().prepare(
    'UPDATE boeken SET genre = COALESCE(genre, ?), omslag = ?, omslag_verwerkt = 1 ' +
      'WHERE id = ? AND omslag_verwerkt = 0 AND verwijderd_op IS NULL',
  );
  for (const boek of boeken) {
    const bestand = join(boekenMap(), boek.sha256 + '.epub');
    const tegel = await readFile(bestand)
      .then(leesTegel)
      .catch((fout: unknown) => {
        console.warn('Boektegel kon niet worden ingelezen', boek.id, (fout as Error).name);
        return null;
      });
    // Keep the text tile on subsequent requests, using any genre already stored for the book.
    bewaarTegel.run(tegel?.genre ?? null, tegel?.omslag ?? null, boek.id!);
  }
}

const classificatie = `COALESCE(b.genre,'onbekend') AS genre,
  COALESCE(b.leesstatus, CASE WHEN EXISTS (SELECT 1 FROM posities WHERE boek_id=b.id)
    THEN 'bezig' ELSE 'ongelezen' END) AS status`;

export async function boekgegevens(id: string): Promise<Boekgegevens> {
  await vulTegels(id);
  vereisBoek(id);
  return db()
    .prepare(
      `SELECT ${classificatie}, COALESCE(b.sprongmelding,'vanzelf') AS sprongmelding
      FROM boeken b WHERE b.id=?`,
    )
    .get(id) as unknown as Boekgegevens;
}

export async function plank(apparaat: string): Promise<Plankboek[]> {
  verwerking ??= vulTegels().finally(() => {
    verwerking = undefined;
  });
  await verwerking;
  return db()
    .prepare(
      `SELECT b.id, b.titel, b.auteur, b.taal, ${classificatie},
    b.omslag IS NOT NULL AS omslag, p.fractie
    FROM boeken b LEFT JOIN posities p ON p.boek_id=b.id AND p.apparaat_id=?
    WHERE b.verwijderd_op IS NULL
    ORDER BY (SELECT MAX(julianday(alle.bijgewerkt_op)) FROM posities alle WHERE alle.boek_id=b.id) DESC,
      b.titel COLLATE NOCASE, b.id`,
    )
    .all(apparaat) as unknown as Plankboek[];
}

/** One field of a book per request: its genre, its reading status, or the way back (LZ-63). */
export function wijzigTegel(id: string, invoer: unknown) {
  if (!invoer || typeof invoer !== 'object' || Object.keys(invoer).length !== 1)
    throw ongeldig({ body: 'genre, status of sprongmelding' });
  let kolom: 'genre' | 'leesstatus' | 'sprongmelding';
  let waarde: string | null;
  if (
    'genre' in invoer &&
    (invoer.genre === 'fictie' || invoer.genre === 'non-fictie' || invoer.genre === 'onbekend')
  ) {
    kolom = 'genre';
    waarde = invoer.genre;
  } else if ('status' in invoer && (invoer.status === 'gelezen' || invoer.status === 'ongelezen')) {
    kolom = 'leesstatus';
    waarde = invoer.status;
  } else if (
    'sprongmelding' in invoer &&
    SPRONGMELDINGEN.includes(invoer.sprongmelding as Sprongmelding)
  ) {
    kolom = 'sprongmelding';
    // `vanzelf` is no choice of its own: the column goes back to following the status.
    waarde = invoer.sprongmelding === 'vanzelf' ? null : (invoer.sprongmelding as string);
  } else throw ongeldig({ body: 'ongeldig genre, leesstatus of sprongmelding' });
  transactie((d) => {
    vereisBoek(id);
    d.prepare(`UPDATE boeken SET ${kolom} = ?, bijgewerkt_op = ?, seq = ? WHERE id = ?`).run(
      waarde,
      nu(),
      volgendeSeq(d),
      id,
    );
  });
}
