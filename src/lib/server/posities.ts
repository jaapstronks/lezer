// Reading position per device and book (docs/reference/datamodel.md § posities). Only a paired
// device has one; the reader offers "verder waar je was" from the newest one of another device.
import { fouten } from '../../i18n/nl.ts';
import { GRENZEN } from '../grenzen.ts';
import type { Houder } from './auth.ts';
import { klokVan, tijdVeld } from './annotaties.ts';
import { vereisBoek } from './boeken.ts';
import { db, nu, transactie, volgendeSeq } from './db.ts';
import { ApiFout, ongeldig } from './http.ts';

export interface Positie {
  boek_id: string;
  apparaat_id: string;
  apparaat_naam: string;
  cfi: string;
  fractie: number;
  bijgewerkt_op: string;
  seq: number;
}

export interface NieuwePositie {
  cfi: string;
  fractie: number;
  bijgewerkt_op?: string;
}

const CFI = /^epubcfi\(.+\)$/s;

export function leesPositie(body: unknown): NieuwePositie {
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    throw ongeldig({ body: 'JSON-object' });
  const bron = body as Record<string, unknown>;
  const fout: Record<string, string> = {};
  const { cfi, fractie } = bron;
  if (typeof cfi !== 'string' || !CFI.test(cfi) || cfi.length > GRENZEN.cfiTekens)
    fout.cfi = `epubcfi(...), max ${GRENZEN.cfiTekens} tekens`;
  if (typeof fractie !== 'number' || !Number.isFinite(fractie) || fractie < 0 || fractie > 1)
    fout.fractie = 'getal van 0 tot en met 1';
  const tijd = tijdVeld(bron.bijgewerkt_op, 'bijgewerkt_op', fout);
  if (Object.keys(fout).length) throw ongeldig(fout);
  return {
    cfi: cfi as string,
    fractie: fractie as number,
    ...(tijd ? { bijgewerkt_op: tijd } : {}),
  };
}

const SELECT = `SELECT p.boek_id, p.apparaat_id, a.naam AS apparaat_naam, p.cfi, p.fractie,
    p.bijgewerkt_op, p.seq
  FROM posities p JOIN apparaten a ON a.id = p.apparaat_id`;

function positie(boekId: string, apparaatId: string): Positie | undefined {
  return db()
    .prepare(`${SELECT} WHERE p.boek_id = ? AND p.apparaat_id = ?`)
    .get(boekId, apparaatId) as Positie | undefined;
}

/**
 * Stores this device's position in the book. The reader writes online without a clock (the
 * server's counts); a clock it does send is judged like an annotation's: never ahead of the
 * server, and older than the stored one is 409 `verouderd`.
 */
export function zetPositie(
  houder: Extract<Houder, { soort: 'apparaat' }>,
  boekId: string,
  invoer: NieuwePositie,
): Positie {
  vereisBoek(boekId);
  const klok = klokVan(houder, invoer.bijgewerkt_op) ?? nu();
  transactie((d) => {
    const huidig = positie(boekId, houder.id);
    if (huidig && Date.parse(klok) < Date.parse(huidig.bijgewerkt_op))
      throw new ApiFout('verouderd', fouten.verouderd, { huidig });
    d.prepare(
      `INSERT INTO posities (boek_id, apparaat_id, cfi, fractie, bijgewerkt_op, seq)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (boek_id, apparaat_id) DO UPDATE SET
         cfi = excluded.cfi, fractie = excluded.fractie,
         bijgewerkt_op = excluded.bijgewerkt_op, seq = excluded.seq`,
    ).run(boekId, houder.id, invoer.cfi, invoer.fractie, klok, volgendeSeq(d));
  });
  return positie(boekId, houder.id)!;
}

/** Every device's position in this book, newest first. */
export function positiesVan(boekId: string): Positie[] {
  vereisBoek(boekId);
  return db()
    .prepare(`${SELECT} WHERE p.boek_id = ? ORDER BY p.bijgewerkt_op DESC, p.seq DESC`)
    .all(boekId) as unknown as Positie[];
}

export const POSITIE_SYNC_SELECT = `${SELECT} WHERE p.seq > ? ORDER BY p.seq LIMIT ?`;
