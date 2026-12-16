// Is the table of contents an EPUB ships any use (LZ-72)? Fixed rules on what the import read,
// so the same book always gets the same verdict. Tuned on a small real library: three
// shipped nothing useful (only a licence; parts of 80.000 characters and up), the others must
// stay as they are. When in doubt the contents is good: a book with it is never touched.
import { GRENZEN } from '../../grenzen.ts';
import type { GelezenBoek, InhoudItem } from '../epub.ts';

/** Why a contents is no good; stored with the task and said in its prompt. */
export type Aanleiding = 'leeg' | 'alleen_voorwerk' | 'lange_stukken';

type Boekdelen = Pick<GelezenBoek, 'titel' | 'auteur' | 'inhoud'> & {
  secties: Pick<GelezenBoek['secties'][number], 'idx' | 'lineair' | 'tekst'>[];
};

/** Lower case, accents and punctuation (also the ™ of Gutenberg™) gone, single spaces around words. */
const woorden = (tekst: string): string =>
  ` ${tekst
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

// Whole labels, after woorden(): the pages every publisher puts around the text.
const VOORWERK = new Set(
  [
    ...['omslag', 'kaft', 'cover', 'front cover', 'back cover', 'umschlag', 'couverture'],
    ...['titelpagina', 'titelblad', 'title page', 'half title', 'half title page', 'titelseite'],
    ...['titel', 'title', 'page de titre'],
    ...['inhoud', 'inhoudsopgave', 'contents', 'table of contents', 'toc', 'inhalt'],
    ...['inhaltsverzeichnis', 'table des matieres', 'sommaire'],
    ...['colofon', 'colophon', 'copyright', 'copyright page', 'impressum', 'rechten'],
    ...['licentie', 'license', 'licence', 'the license', 'the licence', 'lizenz'],
  ].map(woorden),
);
const LICENTIE = / project gutenberg /;
const DOOR = /^ (by|door|von|van|par|de) /;

/** A title page, cover, contents page, colophon or licence: no place in the text itself. */
function isVoorwerk(label: string, boek: Pick<Boekdelen, 'titel' | 'auteur'>): boolean {
  const w = woorden(label);
  return (
    VOORWERK.has(w) ||
    LICENTIE.test(w) ||
    woorden(boek.titel).includes(w) ||
    woorden(boek.auteur).includes(w.replace(DOOR, ' '))
  );
}

/** The entries a reader can use: with a title and a place in the book. */
function bruikbaar(items: InhoudItem[]): { titel: string; idx: number }[] {
  return items.flatMap((i) => [
    ...(i.sectie_idx !== null && i.titel.trim() ? [{ titel: i.titel, idx: i.sectie_idx }] : []),
    ...bruikbaar(i.kinderen),
  ]);
}

/**
 * The text between two headings, in characters, over the linear sections. The EPUB's contents
 * names a section and not the place in it, so headings in one section count as evenly spread,
 * the first at its start. A section without a heading belongs to the heading before it.
 */
function stukken(secties: Boekdelen['secties'], perSectie: Map<number, number>): number[] {
  const uit: number[] = [];
  let open = 0;
  for (const s of secties) {
    const koppen = perSectie.get(s.idx) ?? 0;
    if (!koppen) {
      open += s.tekst.length;
      continue;
    }
    const deel = s.tekst.length / koppen;
    uit.push(open, ...Array<number>(koppen - 1).fill(deel));
    open = deel;
  }
  return [...uit, open];
}

/** null: good, leave it alone. */
export function beoordeelInhoud(boek: Boekdelen): Aanleiding | null {
  const lineair = boek.secties.filter((s) => s.lineair);
  const totaal = lineair.reduce((som, s) => som + s.tekst.length, 0);
  if (totaal < GRENZEN.inhoudtaakMinTekens) return null;
  const items = bruikbaar(boek.inhoud);
  if (!items.length) return 'leeg';
  if (items.every((i) => isVoorwerk(i.titel, boek))) return 'alleen_voorwerk';
  const perSectie = new Map<number, number>();
  for (const { idx } of items) perSectie.set(idx, (perSectie.get(idx) ?? 0) + 1);
  const lang = stukken(lineair, perSectie)
    .filter((tekens) => tekens > GRENZEN.inhoudStukTekens)
    .reduce((som, tekens) => som + tekens, 0);
  return lang > totaal / 2 ? 'lange_stukken' : null;
}
