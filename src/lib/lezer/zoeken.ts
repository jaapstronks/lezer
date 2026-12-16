// Searching the open book (LZ-25): foliate's view.search() walks every section of the book file
// the reader already holds (so it works offline for a stored book) and yields, per section,
// the hits with their CFI and a bit of context. This folds that stream into the flat list the
// search sheet shows and the hit bar steps through. The context is book text: data, rendered
// as text, never as HTML. No DOM: tests/zoeken.test.ts runs this in Node.
import { compare } from '../vendor/foliate-js/epubcfi.js';
import type { Zoekitem } from '../vendor/foliate-js/search.js';

/** More hits than this is a query to refine: the list stops, the outlines in the book too. */
export const MAX_TREFFERS = 500;

/** One hit, in reading order. */
export interface Treffer {
  cfi: string;
  voor: string;
  woord: string;
  na: string;
  /** Index into Zoekstand.groepen: the chapter the hit is under. */
  groep: number;
}

export interface Zoekstand {
  /** The query these hits are for, as typed (trimmed). */
  vraag: string;
  /** Chapter labels in order; '' before the first chapter. */
  groepen: string[];
  treffers: Treffer[];
  /** Share of the book searched, 0..1. */
  voortgang: number;
  klaar: boolean;
  /** True when the list stopped at MAX_TREFFERS. */
  afgekapt: boolean;
}

export const nieuweZoekstand = (vraag: string): Zoekstand => ({
  vraag,
  groepen: [],
  treffers: [],
  voortgang: 0,
  klaar: false,
  afgekapt: false,
});

/** Whitespace folded, as foliate already does for the context but not for the match itself. */
const vouw = (s: string) => s.replace(/\s+/g, ' ');

/**
 * The state after one item of view.search(): progress, a section's hits, or 'done'. Returns a
 * new object (the reader keeps it in $state); past MAX_TREFFERS the rest is left out.
 */
export function verwerk(stand: Zoekstand, item: Zoekitem): Zoekstand {
  if (item === 'done') return { ...stand, voortgang: 1, klaar: true };
  if ('progress' in item && typeof item.progress === 'number')
    return { ...stand, voortgang: Math.min(1, Math.max(stand.voortgang, item.progress)) };
  if (!('subitems' in item) || !item.subitems?.length) return stand;
  const ruimte = MAX_TREFFERS - stand.treffers.length;
  if (ruimte <= 0) return { ...stand, afgekapt: true };
  const groep = stand.groepen.length;
  const nieuw = item.subitems.slice(0, ruimte).map(({ cfi, excerpt }): Treffer => ({
    cfi,
    voor: vouw(excerpt.pre),
    woord: vouw(excerpt.match),
    na: vouw(excerpt.post),
    groep,
  }));
  return {
    ...stand,
    groepen: [...stand.groepen, vouw(item.label ?? '').trim()],
    treffers: [...stand.treffers, ...nieuw],
    afgekapt: stand.afgekapt || item.subitems.length > ruimte,
  };
}

/** The hits grouped under their chapter, for the list. */
export function perGroep(stand: Zoekstand): { label: string; treffers: [Treffer, number][] }[] {
  const uit = stand.groepen.map((label) => ({ label, treffers: [] as [Treffer, number][] }));
  stand.treffers.forEach((t, i) => uit[t.groep]?.treffers.push([t, i]));
  return uit.filter((g) => g.treffers.length);
}

/** The next (+1) or previous (-1) hit, round the book: after the last comes the first again. */
export function stap(actief: number | null, aantal: number, richting: 1 | -1): number | null {
  if (aantal <= 0) return null;
  if (actief === null) return richting === 1 ? 0 : aantal - 1;
  return (((actief + richting) % aantal) + aantal) % aantal;
}

/**
 * The first hit after (+1) or the last before (-1) `hier`, the start of the page on screen, in
 * reading order; round the book when there is none. For Volgende before any hit was chosen.
 */
export function vanafHier(
  treffers: readonly Treffer[],
  hier: string | null,
  richting: 1 | -1,
): number | null {
  if (!treffers.length) return null;
  if (!hier) return stap(null, treffers.length, richting);
  const na = (t: Treffer) => {
    try {
      return compare(t.cfi, hier);
    } catch {
      return 1;
    }
  };
  if (richting === 1) {
    const i = treffers.findIndex((t) => na(t) >= 0);
    return i === -1 ? 0 : i;
  }
  const i = treffers.findLastIndex((t) => na(t) < 0);
  return i === -1 ? treffers.length - 1 : i;
}
