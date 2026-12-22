// Reading the library: list, one book with its contents, section text per page, search,
// and deleting (a tombstone, docs/reference/datamodel.md § Sync).
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fouten } from './taal.ts';
import { zonderWitruimte } from '../anker.ts';
import type { BibliotheekTreffer } from '../bibliotheekzoeken.ts';
import { GRENZEN } from '../grenzen.ts';
import { boekenMap, db, nu, transactie, volgendeSeq } from './db.ts';
import type { InhoudItem } from './epub.ts';
import { ApiFout } from './http.ts';

export interface BoekKort {
  id: string;
  titel: string;
  auteur: string;
  secties: number;
  bijgewerkt_op: string;
}

export interface Boek extends BoekKort {
  taal: string;
  bytes: number;
  geimporteerd_op: string;
  /** The contents in use: our own (LZ-70) when the book has one, otherwise the EPUB's. */
  inhoud: InhoudItem[];
  inhoud_bron: 'epub' | 'eigen';
  /** Note the name: `secties` is the count, as in the list; this is the list of sections. */
  sectielijst: { idx: number; titel: string | null; tekens: number; lineair: boolean }[];
}

interface BoekRij {
  id: string;
  sha256: string;
  titel: string;
  auteur: string;
  taal: string;
  bytes: number;
  secties: number;
  inhoud: string;
  eigen_inhoud: string | null;
  geimporteerd_op: string;
  bijgewerkt_op: string;
}

export function boekenLijst(): BoekKort[] {
  return db()
    .prepare(
      `SELECT id, titel, auteur, secties, bijgewerkt_op FROM boeken
       WHERE verwijderd_op IS NULL ORDER BY titel COLLATE NOCASE, id`,
    )
    .all() as unknown as BoekKort[];
}

export function prullenbak(): BoekKort[] {
  return db()
    .prepare(
      `SELECT id, titel, auteur, secties, bijgewerkt_op FROM boeken
       WHERE verwijderd_op IS NOT NULL ORDER BY seq DESC`,
    )
    .all() as unknown as BoekKort[];
}

function boekRij(id: string): BoekRij | undefined {
  return db()
    .prepare(
      `SELECT id, sha256, titel, auteur, taal, bytes, secties, inhoud, eigen_inhoud, geimporteerd_op,
         bijgewerkt_op FROM boeken WHERE id = ? AND verwijderd_op IS NULL`,
    )
    .get(id) as BoekRij | undefined;
}

export function boekMetId(id: string): Boek | undefined {
  const rij = boekRij(id);
  if (!rij) return undefined;
  const secties = db()
    .prepare('SELECT idx, titel, tekens, lineair FROM secties WHERE boek_id = ? ORDER BY idx')
    .all(id) as { idx: number; titel: string | null; tekens: number; lineair: number }[];
  return {
    id: rij.id,
    titel: rij.titel,
    auteur: rij.auteur,
    taal: rij.taal,
    bytes: rij.bytes,
    secties: rij.secties,
    geimporteerd_op: rij.geimporteerd_op,
    bijgewerkt_op: rij.bijgewerkt_op,
    inhoud: JSON.parse(rij.eigen_inhoud ?? rij.inhoud) as InhoudItem[],
    inhoud_bron: rij.eigen_inhoud === null ? 'epub' : 'eigen',
    sectielijst: secties.map((s) => ({
      idx: s.idx,
      titel: s.titel,
      tekens: s.tekens,
      lineair: s.lineair === 1,
    })),
  };
}

/** The book as the API shows it: `secties` is the list of sections, as api.md says. */
export function boekVoorApi(boek: Boek) {
  const { sectielijst, ...rest } = boek;
  return { ...rest, secties: sectielijst };
}

export function vereisBoek(id: string): Boek {
  const boek = boekMetId(id);
  if (!boek) throw new ApiFout('niet_gevonden', fouten.boekNietGevonden);
  return boek;
}

export function boekBestand(id: string): { pad: string; sha256: string } {
  const rij = boekRij(id);
  if (!rij) throw new ApiFout('niet_gevonden', fouten.boekNietGevonden);
  return { pad: join(boekenMap(), `${rij.sha256}.epub`), sha256: rij.sha256 };
}

export function verwijderBoek(id: string): void {
  transactie((d) => {
    if (!boekRij(id)) throw new ApiFout('niet_gevonden', fouten.boekNietGevonden);
    const tijd = nu();
    d.prepare('UPDATE boeken SET verwijderd_op = ?, bijgewerkt_op = ?, seq = ? WHERE id = ?').run(
      tijd,
      tijd,
      volgendeSeq(d),
      id,
    );
  });
}

/** Restore only a tombstone. A failed update rolls back the sync counter too. */
export function herstelBoek(id: string): void {
  transactie((d) => {
    const { changes } = d
      .prepare(
        `UPDATE boeken SET verwijderd_op = NULL, bijgewerkt_op = ?, seq = ?
       WHERE id = ? AND verwijderd_op IS NOT NULL`,
      )
      .run(nu(), volgendeSeq(d), id);
    if (!changes) throw new ApiFout('niet_gevonden', fouten.nietInPrullenbak);
  });
}

export interface Pagina {
  tekst: string;
  vanaf: number;
  tot: number;
  tekens: number;
  volgende: number | null;
}

/**
 * One page of `tekst` from `vanaf`, at most `lengte` characters, cut back to the last
 * whitespace so no word is split (a hard cut only when the page holds no whitespace at all).
 * Pages join up exactly: tekst.slice(vanaf, tot) of each, in order, is the whole text.
 */
export function pagineer(tekst: string, vanaf: number, lengte: number): Pagina {
  const tekens = tekst.length;
  let tot = Math.min(tekens, vanaf + lengte);
  if (tot < tekens && !/\s/.test(tekst[tot]!)) {
    let knip = tot - 1;
    while (knip > vanaf && !/\s/.test(tekst[knip]!)) knip--;
    if (knip > vanaf) tot = knip;
  }
  // Never split a surrogate pair on a hard cut.
  const code = tekst.charCodeAt(tot - 1);
  if (tot < tekens && tot - 1 > vanaf && code >= 0xd800 && code <= 0xdbff) tot--;
  return {
    tekst: tekst.slice(vanaf, tot),
    vanaf,
    tot,
    tekens,
    volgende: tot < tekens ? tot : null,
  };
}

export function sectieTekst(boekId: string, idx: number, vanaf: number, lengte: number): Pagina {
  const boek = vereisBoek(boekId);
  const rij = db()
    .prepare('SELECT tekst FROM secties WHERE boek_id = ? AND idx = ?')
    .get(boekId, idx) as { tekst: string } | undefined;
  if (!rij) throw new ApiFout('niet_gevonden', fouten.sectieNietGevonden(boek.secties));
  if (vanaf > rij.tekst.length)
    throw new ApiFout('ongeldig', fouten.vanafVoorbijEinde(rij.tekst.length), {
      velden: { vanaf: `max ${rij.tekst.length}` },
    });
  return pagineer(rij.tekst, vanaf, Math.min(lengte, GRENZEN.leesMax));
}

/**
 * Every word of the query as a quoted FTS5 term, so the query language (AND, NEAR, *, column
 * filters) never reaches SQLite from a caller: plain words, all of them must occur.
 */
export function ftsVraag(q: string): string {
  return q
    .split(/\s+/)
    .filter(Boolean)
    .map((woord) => `"${woord.replaceAll('"', '""')}"`)
    .join(' ');
}

export function zoek(q: string, boekId?: string): BibliotheekTreffer[] {
  const vraag = ftsVraag(q);
  if (!vraag) throw new ApiFout('ongeldig', fouten.zoekLeeg, { velden: { q: 'verplicht' } });
  if (boekId) vereisBoek(boekId);
  // Distinct markers let us align the snippet against the stored text without treating
  // literal asterisks or ellipses from the book as FTS markers.
  const merk = randomUUID();
  const open = `[${merk}`;
  const sluit = `${merk}]`;
  const afbreking = `…${merk}…`;
  const rijen = db()
    .prepare(
      `SELECT s.boek_id AS boek_id, b.titel AS boek_titel, s.idx AS sectie_idx,
         s.titel AS sectie_titel,
         snippet(secties_fts, 0, :open, :sluit, :afbreking, 16) AS fragment,
         s.tekst
       FROM secties_fts
       JOIN secties s ON s.nr = secties_fts.rowid
       JOIN boeken b ON b.id = s.boek_id AND b.verwijderd_op IS NULL
       WHERE secties_fts MATCH ? AND (? IS NULL OR s.boek_id = ?)
       ORDER BY rank LIMIT ?`,
    )
    .iterate(
      { open, sluit, afbreking },
      vraag,
      boekId ?? null,
      boekId ?? null,
      GRENZEN.zoekTreffers,
    ) as Iterable<BibliotheekTreffer & { tekst: string }>;

  const zonderMarkering = (tekst: string) => tekst.replaceAll(open, '').replaceAll(sluit, '');
  return Array.from(rijen, ({ fragment, tekst, ...treffer }) => {
    const gemarkeerd = fragment.replaceAll(afbreking, '');
    const passage = zonderMarkering(gemarkeerd);
    const plek = tekst.indexOf(passage);
    const begin = gemarkeerd.indexOf(open);
    const eind = gemarkeerd.indexOf(sluit, begin + open.length);
    let anker = null;
    if (plek >= 0 && begin >= 0 && eind >= 0) {
      const vanaf = zonderWitruimte(tekst.slice(0, plek + begin)).length;
      const tot = vanaf + zonderWitruimte(gemarkeerd.slice(begin + open.length, eind)).length;
      if (tot > vanaf) anker = { vanaf, tot };
    }
    return {
      ...treffer,
      fragment: fragment.replaceAll(open, '**').replaceAll(sluit, '**').replaceAll(afbreking, '…'),
      anker,
    };
  });
}
