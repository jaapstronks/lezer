// Bookmarks (LZ-26, docs/reference/datamodel.md § bladwijzers): a place in the book, set by Jaap
// on the page he is on, without a quote. Synced like annotations (seq, tombstone, last writer
// wins, client ids for the offline queue); agents read them and never set them.
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { fouten } from '../../i18n/nl.ts';
import { GRENZEN } from '../grenzen.ts';
import { compare } from '../vendor/foliate-js/epubcfi.js';
import type { Houder } from './auth.ts';
import { klokVan, tijdVeld } from './annotaties.ts';
import { vereisBoek } from './boeken.ts';
import { db, nu, transactie, volgendeSeq } from './db.ts';
import { ApiFout, ongeldig } from './http.ts';

export interface Bladwijzer {
  id: string;
  boek_id: string;
  sectie_idx: number;
  cfi: string;
  /** 0..1, where in the book: "47%". */
  fractie: number;
  /** The opening words of the page, for the list; may be empty. */
  fragment: string;
  gemaakt_op: string;
  bijgewerkt_op: string;
  verwijderd_op: string | null;
  seq: number;
}

export interface NieuweBladwijzer {
  id?: string | undefined;
  boek: string;
  sectie: number;
  cfi: string;
  fractie: number;
  fragment: string;
  bijgewerkt_op?: string | undefined;
}

export const BLADWIJZER_KOLOMMEN = `id, boek_id, sectie_idx, cfi, fractie, fragment, gemaakt_op,
  bijgewerkt_op, verwijderd_op, seq`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CFI = /^epubcfi\(.+\)$/s;

export function leesNieuweBladwijzer(body: unknown): NieuweBladwijzer {
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    throw ongeldig({ body: 'JSON-object' });
  const bron = body as Record<string, unknown>;
  const fout: Record<string, string> = {};
  const { id, boek, sectie, cfi, fractie } = bron;
  if (id !== undefined && (typeof id !== 'string' || !UUID.test(id)))
    fout.id = 'uuid in kleine letters';
  if (typeof boek !== 'string' || !UUID.test(boek)) fout.boek = 'uuid van een boek';
  if (!Number.isSafeInteger(sectie) || (sectie as number) < 0)
    fout.sectie = 'geheel getal van 0 of meer';
  if (typeof cfi !== 'string' || !CFI.test(cfi) || cfi.length > GRENZEN.cfiTekens)
    fout.cfi = `epubcfi(...), max ${GRENZEN.cfiTekens} tekens`;
  if (typeof fractie !== 'number' || !Number.isFinite(fractie) || fractie < 0 || fractie > 1)
    fout.fractie = 'getal van 0 tot en met 1';
  let fragment = '';
  if (bron.fragment !== undefined && bron.fragment !== null) {
    if (typeof bron.fragment !== 'string') fout.fragment = 'tekst';
    else if (bron.fragment.length > GRENZEN.fragmentTekens)
      fout.fragment = `max ${GRENZEN.fragmentTekens} tekens`;
    else fragment = bron.fragment.replace(/\s+/g, ' ').trim();
  }
  const tijd = tijdVeld(bron.bijgewerkt_op, 'bijgewerkt_op', fout);
  if (Object.keys(fout).length) throw ongeldig(fout);
  return {
    id: id as string | undefined,
    boek: boek as string,
    sectie: sectie as number,
    cfi: cfi as string,
    fractie: fractie as number,
    fragment,
    ...(tijd ? { bijgewerkt_op: tijd } : {}),
  };
}

function rij(id: string, d: DatabaseSync = db()): Bladwijzer | undefined {
  return d.prepare(`SELECT ${BLADWIJZER_KOLOMMEN} FROM bladwijzers WHERE id = ?`).get(id) as
    Bladwijzer | undefined;
}

/** The live bookmarks of a book, in reading order. */
export function bladwijzersVan(boekId: string): Bladwijzer[] {
  vereisBoek(boekId);
  const rijen = db()
    .prepare(
      `SELECT ${BLADWIJZER_KOLOMMEN} FROM bladwijzers WHERE boek_id = ? AND verwijderd_op IS NULL`,
    )
    .all(boekId) as unknown as Bladwijzer[];
  const cfi = (a: Bladwijzer, b: Bladwijzer) => {
    try {
      return compare(a.cfi, b.cfi);
    } catch {
      return 0;
    }
  };
  return rijen.sort((a, b) => a.sectie_idx - b.sectie_idx || cfi(a, b) || a.id.localeCompare(b.id));
}

/**
 * Sets a bookmark. The same id again (a retry, the offline queue) gives the existing one,
 * untouched; so does a second bookmark on the same place. 201 only for a new one.
 */
export function maakBladwijzer(
  houder: Extract<Houder, { soort: 'apparaat' }>,
  invoer: NieuweBladwijzer,
): { bladwijzer: Bladwijzer; nieuw: boolean } {
  const boek = vereisBoek(invoer.boek);
  if (invoer.sectie >= boek.secties)
    throw new ApiFout('niet_gevonden', fouten.sectieNietGevonden(boek.secties));
  const klok = klokVan(houder, invoer.bijgewerkt_op);
  const [id, nieuw] = transactie((d): [string, boolean] => {
    if (invoer.id) {
      const bestaand = rij(invoer.id, d);
      if (bestaand) {
        if (bestaand.boek_id !== invoer.boek)
          throw new ApiFout('ongeldig', fouten.idBezet, { velden: { id: 'bezet' } });
        return [bestaand.id, false];
      }
    }
    const zelfdePlek = d
      .prepare('SELECT id FROM bladwijzers WHERE boek_id = ? AND cfi = ? AND verwijderd_op IS NULL')
      .get(invoer.boek, invoer.cfi) as { id: string } | undefined;
    if (zelfdePlek) return [zelfdePlek.id, false];
    const id = invoer.id ?? randomUUID();
    const tijd = nu();
    d.prepare(
      `INSERT INTO bladwijzers (${BLADWIJZER_KOLOMMEN}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    ).run(
      id,
      invoer.boek,
      invoer.sectie,
      invoer.cfi,
      invoer.fractie,
      invoer.fragment,
      tijd,
      klok ?? tijd,
      volgendeSeq(d),
    );
    return [id, true];
  });
  return { bladwijzer: rij(id)!, nieuw };
}

/** A tombstone. A device's queued delete with a clock older than the stored one is 409. */
export function verwijderBladwijzer(
  houder: Extract<Houder, { soort: 'apparaat' }>,
  id: string,
  bijgewerkt?: string,
): void {
  transactie((d) => {
    const huidig = rij(id, d);
    if (!huidig || huidig.verwijderd_op !== null)
      throw new ApiFout('niet_gevonden', fouten.bladwijzerNietGevonden);
    const klok = klokVan(houder, bijgewerkt);
    if (klok && Date.parse(klok) < Date.parse(huidig.bijgewerkt_op))
      throw new ApiFout('verouderd', fouten.verouderd, { huidig });
    const tijd = nu();
    d.prepare(
      'UPDATE bladwijzers SET verwijderd_op = ?, bijgewerkt_op = ?, seq = ? WHERE id = ?',
    ).run(tijd, klok ?? tijd, volgendeSeq(d), id);
  });
}

export const BLADWIJZER_SYNC_SELECT = `SELECT ${BLADWIJZER_KOLOMMEN} FROM bladwijzers
  WHERE seq > ? ORDER BY seq LIMIT ?`;
