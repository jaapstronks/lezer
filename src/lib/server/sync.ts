// GET /api/sync (docs/reference/datamodel.md § Sync): every row with a higher seq than the
// client saw, tombstones included, in seq order, a page at a time.
import { db } from './db.ts';
import { BERICHT_KOLOMMEN, type Annotatie, type Bericht } from './annotaties.ts';
import { BLADWIJZER_SYNC_SELECT, type Bladwijzer } from './bladwijzers.ts';
import { POSITIE_SYNC_SELECT, type Positie } from './posities.ts';

export interface SyncBoek {
  id: string;
  titel: string;
  auteur: string;
  taal: string;
  bytes: number;
  secties: number;
  geimporteerd_op: string;
  bijgewerkt_op: string;
  verwijderd_op: string | null;
  seq: number;
}

export interface SyncPagina {
  seq: number;
  meer: boolean;
  reset?: true;
  boeken: SyncBoek[];
  annotaties: Annotatie[];
  berichten: Bericht[];
  /** Reading position per device and book (LZ-5). */
  posities: Positie[];
  /** Bookmarks (LZ-26). */
  bladwijzers: Bladwijzer[];
}

const teller = (sleutel: string): number =>
  Number(
    (db().prepare('SELECT waarde FROM meta WHERE sleutel = ?').get(sleutel) as { waarde: number })
      .waarde,
  );

export function sync(sinds: number, limiet: number): SyncPagina {
  const leeg = { boeken: [], annotaties: [], berichten: [], posities: [], bladwijzers: [] };
  // Tombstones before this point are gone: a client that last looked earlier starts over.
  if (sinds > 0 && sinds < teller('opgeruimd_tot_seq'))
    return { seq: 0, meer: true, reset: true, ...leeg };
  const d = db();
  const n = limiet + 1;
  const boeken = d
    .prepare(
      `SELECT id, titel, auteur, taal, bytes, secties, geimporteerd_op, bijgewerkt_op,
         verwijderd_op, seq FROM boeken WHERE seq > ? ORDER BY seq LIMIT ?`,
    )
    .all(sinds, n) as unknown as SyncBoek[];
  const annotaties = d
    .prepare(
      `SELECT id, boek_id, sectie_idx, cfi, citaat_exact, citaat_voor, citaat_na, kleur, noot,
         auteur, gemaakt_op, bijgewerkt_op, verwijderd_op, seq
       FROM annotaties WHERE seq > ? ORDER BY seq LIMIT ?`,
    )
    .all(sinds, n) as unknown as (Omit<Annotatie, 'citaat'> & {
    citaat_exact: string;
    citaat_voor: string;
    citaat_na: string;
  })[];
  const berichten = d
    .prepare(`SELECT ${BERICHT_KOLOMMEN} FROM berichten WHERE seq > ? ORDER BY seq LIMIT ?`)
    .all(sinds, n) as unknown as Bericht[];
  const posities = d.prepare(POSITIE_SYNC_SELECT).all(sinds, n) as unknown as Positie[];
  const bladwijzers = d.prepare(BLADWIJZER_SYNC_SELECT).all(sinds, n) as unknown as Bladwijzer[];

  // The lowest `limiet` seqs over the five tables; the page ends at the last one of those.
  const alle = [...boeken, ...annotaties, ...berichten, ...posities, ...bladwijzers]
    .map((r) => r.seq)
    .sort((a, b) => a - b);
  const meer = alle.length > limiet;
  const tot = meer ? alle[limiet - 1]! : teller('seq');
  const binnen = <T extends { seq: number }>(rijen: T[]) => rijen.filter((r) => r.seq <= tot);
  return {
    seq: tot,
    meer,
    boeken: binnen(boeken),
    annotaties: binnen(annotaties).map(({ citaat_exact, citaat_voor, citaat_na, ...rest }) => ({
      ...rest,
      citaat: { exact: citaat_exact, voor: citaat_voor, na: citaat_na },
    })),
    berichten: binnen(berichten),
    posities: binnen(posities),
    bladwijzers: binnen(bladwijzers),
  };
}
