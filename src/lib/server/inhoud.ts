// A table of contents of our own for a book (LZ-70, docs/reference/datamodel.md § boeken). The
// EPUB's stays in `boeken.inhoud`; this one, when set, goes before it everywhere. An agent sends
// headings in reading order, each with a level and the words of its place; the server anchors
// them with the code that anchors a mark, and takes the whole list or none of it.
import { fouten } from '../../i18n/nl.ts';
import { vouw, type Citaat } from '../anker.ts';
import { GRENZEN } from '../grenzen.ts';
import { collapse, compare } from '../vendor/foliate-js/epubcfi.js';
import { boektekst, veranker } from './annotaties.ts';
import { vereisBoek, type Boek } from './boeken.ts';
import { db, nu, transactie, volgendeSeq } from './db.ts';
import { sectietitels, type InhoudItem } from './epub.ts';
import { ApiFout, ongeldig } from './http.ts';
import { rondAf } from './inhoudtaak/taken.ts';

interface Kop {
  titel: string;
  niveau: number;
  /** The title itself, unless the caller named other words for the place. */
  citaat: Citaat;
  sectie: number | undefined;
}

/** One refused heading: its number in the list (from 1) and why. */
interface Kopfout {
  nr: number;
  titel: string;
  code: string;
  bericht: string;
  details?: Record<string, unknown>;
}

const VELDEN_MAX = 25;

export function leesKoppen(body: unknown): Kop[] {
  const lijst = (body as { koppen?: unknown } | null)?.koppen;
  if (!Array.isArray(lijst) || !lijst.length)
    throw ongeldig({ koppen: 'lijst met minstens één kop' });
  if (lijst.length > GRENZEN.eigenInhoudKoppen)
    throw ongeldig({ koppen: `max ${GRENZEN.eigenInhoudKoppen} koppen` });
  const fout: Record<string, string> = {};
  const uit: Kop[] = [];
  let vorig = 0;
  for (const [i, ruw] of lijst.entries()) {
    if (Object.keys(fout).length >= VELDEN_MAX) break;
    const waar = `koppen[${i}]`;
    if (typeof ruw !== 'object' || ruw === null || Array.isArray(ruw)) {
      fout[waar] = 'object met titel en niveau';
      continue;
    }
    const kop = ruw as Record<string, unknown>;
    const tekst = (veld: string, max: number): string | undefined => {
      const waarde = kop[veld];
      if (waarde === undefined || waarde === null) return undefined;
      if (typeof waarde !== 'string') fout[`${waar}.${veld}`] = 'tekst';
      else if (waarde.length > max) fout[`${waar}.${veld}`] = `max ${max} tekens`;
      else return waarde;
      return undefined;
    };
    const titel = tekst('titel', GRENZEN.inhoudTitelTekens)?.replace(/\s+/g, ' ').trim() ?? '';
    if (!titel && !fout[`${waar}.titel`]) fout[`${waar}.titel`] = 'verplicht';
    const niveau = kop.niveau ?? 1;
    if (
      typeof niveau !== 'number' ||
      !Number.isInteger(niveau) ||
      niveau < 1 ||
      niveau > GRENZEN.eigenInhoudNiveaus
    )
      fout[`${waar}.niveau`] = `geheel getal van 1 tot en met ${GRENZEN.eigenInhoudNiveaus}`;
    else {
      if (niveau > vorig + 1)
        fout[`${waar}.niveau`] = `hooguit ${vorig + 1} na een kop van niveau ${vorig}`;
      vorig = niveau;
    }
    const sectie = kop.sectie ?? undefined;
    if (sectie !== undefined && (!Number.isSafeInteger(sectie) || (sectie as number) < 0))
      fout[`${waar}.sectie`] = 'geheel getal van 0 of meer';
    const exact = tekst('citaat', GRENZEN.citaatTekens) ?? titel;
    if (exact && !vouw(exact)) fout[`${waar}.citaat`] = 'leeg';
    uit.push({
      titel,
      niveau: niveau as number,
      citaat: {
        exact,
        voor: tekst('voor', GRENZEN.contextTekens),
        na: tekst('na', GRENZEN.contextTekens),
      },
      sectie: sectie as number | undefined,
    });
  }
  if (Object.keys(fout).length) throw ongeldig(fout);
  return uit;
}

/** The flat list as a tree; leesKoppen made sure no level is skipped. */
function boom(koppen: { kop: Kop; idx: number; cfi: string }[]): InhoudItem[] {
  const wortel: InhoudItem[] = [];
  const pad: InhoudItem[][] = [wortel];
  for (const { kop, idx, cfi } of koppen) {
    const item: InhoudItem = { titel: kop.titel, sectie_idx: idx, cfi, kinderen: [] };
    pad.length = kop.niveau;
    pad.at(-1)!.push(item);
    pad.push(item.kinderen);
  }
  return wortel;
}

/** Section titles follow the contents in use; a section it does not name keeps the EPUB's. */
function schrijf(boekId: string, eigen: InhoudItem[] | null, taakId?: string): void {
  transactie((d) => {
    vereisBoek(boekId);
    if (taakId) rondAf(d, taakId, boekId);
    const { inhoud } = d.prepare('SELECT inhoud FROM boeken WHERE id = ?').get(boekId) as {
      inhoud: string;
    };
    const titels = new Map([
      ...sectietitels(JSON.parse(inhoud) as InhoudItem[]),
      ...sectietitels(eigen ?? []),
    ]);
    d.prepare('UPDATE boeken SET eigen_inhoud = ?, bijgewerkt_op = ?, seq = ? WHERE id = ?').run(
      eigen && JSON.stringify(eigen),
      nu(),
      volgendeSeq(d),
      boekId,
    );
    const zet = d.prepare('UPDATE secties SET titel = ? WHERE boek_id = ? AND idx = ?');
    const secties = d.prepare('SELECT idx FROM secties WHERE boek_id = ?').all(boekId) as {
      idx: number;
    }[];
    for (const { idx } of secties) zet.run(titels.get(idx) ?? null, boekId, idx);
  });
}

/**
 * Anchors every heading and stores the list, replacing an earlier one. One heading that is not
 * found, occurs more than once or starts before the previous one refuses the whole list, and the
 * answer names every such heading. With `taakId` the contents task of this book sends it (LZ-72):
 * storing the list closes the task, and a task that was closed meanwhile stores nothing.
 */
export async function zetInhoud(boekId: string, koppen: Kop[], taakId?: string): Promise<Boek> {
  vereisBoek(boekId);
  const tekst = boektekst(boekId);
  const geankerd: { kop: Kop; idx: number; cfi: string }[] = [];
  const mis: Kopfout[] = [];
  for (const [i, kop] of koppen.entries()) {
    // Anchoring is mostly synchronous; let other requests in between on a long list.
    if (i % 20 === 19) await new Promise((klaar) => setImmediate(klaar));
    const weiger = (code: string, bericht: string, details?: Record<string, unknown>) =>
      mis.push({ nr: i + 1, titel: kop.titel, code, bericht, ...(details && { details }) });
    try {
      const { idx, cfi } = await veranker(
        { boek: boekId, sectie: kop.sectie, citaat: kop.citaat },
        tekst,
      );
      const vorige = geankerd.at(-1);
      // Only where they start: "Deel een: De start" and "Deel een" may share a place (LZ-74).
      if (vorige && compare(collapse(cfi), collapse(vorige.cfi)) < 0)
        weiger('volgorde', fouten.inhoudVolgorde);
      geankerd.push({ kop, idx, cfi });
    } catch (fout) {
      if (!(fout instanceof ApiFout)) throw fout;
      weiger(fout.code, fout.bericht, fout.details);
    }
  }
  if (mis.length)
    throw new ApiFout('inhoud_geweigerd', fouten.inhoudGeweigerd(mis.length, koppen.length), {
      aantal: mis.length,
      koppen: mis.slice(0, GRENZEN.eigenInhoudFouten),
    });
  schrijf(boekId, boom(geankerd), taakId);
  return vereisBoek(boekId);
}

/** Back to the EPUB's own contents. */
export function wisInhoud(boekId: string): Boek {
  schrijf(boekId, null);
  return vereisBoek(boekId);
}
