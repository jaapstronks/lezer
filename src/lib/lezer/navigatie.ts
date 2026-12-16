// The navigation panel of the reader (LZ-23): the book's table of contents and its marks, as
// plain data the panel renders. foliate gives the contents as `book.toc` (label, href, nested
// subitems; view.open gives every item a numeric id) and the place on screen as `tocItem`, one
// of those same items. Marks are sorted in reading order on their CFI, with the comparison the
// server uses (foliate's epubcfi.js). No DOM: tests/navigatie.test.ts runs this in Node.
import { vouw } from '../anker.ts';
import { collapse, compare } from '../vendor/foliate-js/epubcfi.js';

/** An entry of foliate's `book.toc`, as far as the panel reads it. */
export interface TocBron {
  label?: string | null;
  href?: string | null;
  id?: number;
  subitems?: TocBron[] | null;
}

/** An entry of the contents as the panel shows it. */
export interface InhoudItem {
  /** Unique within the book: foliate's id, or the path of positions when there is none. */
  sleutel: string;
  label: string;
  /** Where a tap goes; null for a heading without a target of its own. */
  href: string | null;
  diepte: number;
  kinderen: InhoudItem[];
}

/** The contents as a tree with clean labels; items without label and without children go. */
export function inhoud(toc: readonly TocBron[] | null | undefined, max = 6): InhoudItem[] {
  const loop = (items: readonly TocBron[], diepte: number, pad: string): InhoudItem[] =>
    items.flatMap((item, i) => {
      const sleutel = typeof item.id === 'number' ? `t${item.id}` : `p${pad}${i}`;
      const kinderen =
        item.subitems?.length && diepte < max ? loop(item.subitems, diepte + 1, `${pad}${i}.`) : [];
      const label = (item.label ?? '').replace(/\s+/g, ' ').trim();
      const href = item.href?.trim() || null;
      if (!label && !kinderen.length) return [];
      return [{ sleutel, label: label || '…', href, diepte, kinderen }];
    });
  return loop(toc ?? [], 0, '');
}

/** An entry of a contents of our own (LZ-70), as the server gives it. */
export interface EigenBron {
  titel: string;
  cfi?: string;
  kinderen: EigenBron[];
}

/** A contents of our own as the panel shows it: a tap goes to the heading's CFI. */
export function eigenInhoud(bron: readonly EigenBron[], diepte = 0, pad = ''): InhoudItem[] {
  return bron.map((item, i) => ({
    sleutel: `e${pad}${i}`,
    label: item.titel,
    href: item.cfi ?? null,
    diepte,
    kinderen: eigenInhoud(item.kinderen, diepte + 1, `${pad}${i}.`),
  }));
}

/** An entry with a place of its own in the book, parsed once. */
interface Begin {
  item: InhoudItem;
  cfi: string;
}
const beginnen = new WeakMap<readonly InhoudItem[], Begin[]>();

/**
 * The headings of our own contents with the CFI they start at, in reading order. Kept per tree:
 * the button under the book asks for the current heading on every page turn (LZ-71).
 */
function beginVan(items: readonly InhoudItem[]): Begin[] {
  let lijst = beginnen.get(items);
  if (!lijst) {
    lijst = plat(items).flatMap((item) => {
      try {
        return item.href ? [{ item, cfi: collapse(item.href) }] : [];
      } catch {
        return [];
      }
    });
    beginnen.set(items, lijst);
  }
  return lijst;
}

/**
 * The key of the entry of our own contents the reader is in: the last heading that starts before
 * the end of the page at `cfi`, the rule foliate uses for the book's contents.
 */
export function huidigOpPlek(
  items: readonly InhoudItem[],
  cfi: string | null | undefined,
): string | null {
  if (!cfi) return null;
  try {
    const eind = collapse(cfi, true);
    return beginVan(items).findLast((b) => compare(b.cfi, eind) <= 0)?.item.sleutel ?? null;
  } catch {
    return null;
  }
}

/** The tree in reading order, depth first: parent before its children. */
export function plat(items: readonly InhoudItem[]): InhoudItem[] {
  return items.flatMap((item) => [item, ...plat(item.kinderen)]);
}

/**
 * The key of the entry the reader is in: foliate's `tocItem` of the last relocate. By id when
 * it has one (the same object as in book.toc), otherwise the first entry with its href.
 */
export function huidig(
  items: readonly InhoudItem[],
  tocItem: { id?: number; href?: string | null } | null | undefined,
): string | null {
  if (!tocItem) return null;
  const alle = plat(items);
  if (typeof tocItem.id === 'number') {
    const sleutel = `t${tocItem.id}`;
    if (alle.some((i) => i.sleutel === sleutel)) return sleutel;
  }
  const href = tocItem.href?.trim();
  return (href && alle.find((i) => i.href === href)?.sleutel) || null;
}

/** The keys of the entry and every entry above it, so the panel can mark the whole branch. */
export function tak(items: readonly InhoudItem[], sleutel: string | null): string[] {
  if (!sleutel) return [];
  for (const item of items) {
    if (item.sleutel === sleutel) return [sleutel];
    const onder = tak(item.kinderen, sleutel);
    if (onder.length) return [item.sleutel, ...onder];
  }
  return [];
}

/**
 * Which entries show their children (LZ-71): what Jaap chose in the panel, otherwise the branch
 * he is reading in. A contents with one entry at the top (the book's title over everything)
 * opens that one, since closed it would show a single row.
 */
export function isOpen(
  items: readonly InhoudItem[],
  sleutel: string,
  boven: ReadonlySet<string>,
  keuzes: Readonly<Record<string, boolean>>,
): boolean {
  return (
    keuzes[sleutel] ?? (boven.has(sleutel) || (items.length === 1 && items[0]!.sleutel === sleutel))
  );
}

/**
 * The row that says "hier ben je": the current entry, or the closest entry above it that is
 * closed, so the place stays findable with its branch folded in. `pad` is what tak() gives.
 */
export function zichtbaarHuidig(
  pad: readonly string[],
  open: (sleutel: string) => boolean,
): string | null {
  return pad.find((sleutel) => !open(sleutel)) ?? pad.at(-1) ?? null;
}

/** What the panel needs to order a mark. */
export interface Plaatsbaar {
  id: string;
  sectie_idx: number;
  cfi: string;
  gemaakt_op?: string;
  /** Of a bookmark: the opening words of its page. */
  fragment?: string | undefined;
}

/** Marks in reading order: section, then CFI; a CFI that does not parse goes last in its section. */
export function opLeesvolgorde<T extends Plaatsbaar>(annotaties: readonly T[]): T[] {
  const vergelijk = (a: T, b: T) => {
    try {
      return compare(a.cfi, b.cfi);
    } catch {
      return 0;
    }
  };
  return [...annotaties].sort(
    (a, b) =>
      a.sectie_idx - b.sectie_idx ||
      vergelijk(a, b) ||
      (a.gemaakt_op ?? '').localeCompare(b.gemaakt_op ?? '') ||
      a.id.localeCompare(b.id),
  );
}

/** A text cut to `max` characters on a word boundary, with an ellipsis when it was cut. */
export function kort(tekst: string, max = 140): string {
  const schoon = tekst.replace(/\s+/g, ' ').trim();
  if (schoon.length <= max) return schoon;
  const stuk = schoon.slice(0, max);
  const spatie = stuk.lastIndexOf(' ');
  return `${(spatie > max * 0.6 ? stuk.slice(0, spatie) : stuk).trimEnd()}…`;
}

/** A run of marks under the entry of the contents they fall in (null: before the first). */
export interface Groep<T> {
  sleutel: string | null;
  label: string | null;
  markeringen: T[];
}

/**
 * Marks (already in reading order) grouped by the entry of the contents whose section they are
 * in: the last entry that starts in an earlier or the same section, and of several entries in
 * one section the first, since an in-section anchor is not something a CFI can be placed against
 * without loading the section. `sectieVan` is foliate's book.resolveHref(href)?.index.
 */
export function groepeer<T extends Plaatsbaar>(
  markeringen: readonly T[],
  items: readonly InhoudItem[],
  sectieVan: (href: string) => number | null | undefined,
): Groep<T>[] {
  const starts: { sectie: number; item: InhoudItem }[] = [];
  for (const item of plat(items)) {
    if (!item.href) continue;
    let sectie: number | null | undefined;
    try {
      sectie = sectieVan(item.href);
    } catch {
      sectie = null;
    }
    if (typeof sectie !== 'number' || sectie < 0) continue;
    if (!starts.some((s) => s.sectie === sectie)) starts.push({ sectie, item });
  }
  starts.sort((a, b) => a.sectie - b.sectie);
  const groepen: Groep<T>[] = [];
  for (const m of markeringen) {
    const start = starts.findLast((s) => s.sectie <= m.sectie_idx)?.item ?? null;
    const sleutel = start?.sleutel ?? null;
    const laatste = groepen.at(-1);
    if (laatste && laatste.sleutel === sleutel) laatste.markeringen.push(m);
    else groepen.push({ sleutel, label: start?.label ?? null, markeringen: [m] });
  }
  return groepen;
}

/** A CFI without the ids in it, so that two paths compare as text. */
export const zonderIds = (cfi: string) => cfi.replace(/\[[^\]]*\]/g, '');

/** Whether a page with these opening words (cut off with … when longer) opens with the title. */
function opentMet(fragment: string | undefined, titel: string): boolean {
  const sleutel = (tekst: string) => vouw(tekst).toLocaleLowerCase();
  const woorden = sleutel((fragment ?? '').replace(/…$/, ''));
  const kop = sleutel(titel);
  return woorden !== '' && (woorden.startsWith(kop) || kop.startsWith(woorden));
}

/**
 * Whether a page that begins at the element `punt` opens with the heading `kop`, which sorts
 * after it. A bookmark points at the first text of its page since LZ-77; this is for one from
 * before, and for a page that opens with a picture. The element is /4/2 and a heading in its
 * first text /4/2/1:0, which counts. After an empty anchor the text is not the first (/4/2/3:0),
 * and that is also the CFI of a heading after a line of other text; there the opening words of
 * the page tell the two apart (LZ-75).
 */
function beginPagina(kop: Begin, punt: string, fragment: string | undefined): boolean {
  const element = zonderIds(punt).slice(0, -1);
  const heel = zonderIds(kop.cfi);
  if (!heel.startsWith(element)) return false;
  const rest = heel.slice(element.length);
  return (
    /^(?:\/[12])*\/1(?::\d+)?\)$/.test(rest) ||
    (rest.startsWith('/') && opentMet(fragment, kop.item.label))
  );
}

/** How far into the text a page opens with a heading can start: "Hoofdstuk 2: " before its title. */
const AANLOOP = 200;

/** The text node a CFI points into and the offset in it, or null when it points at an element. */
function inTekst(cfi: string): { knoop: string; teken: number } | null {
  const [, knoop, teken] = /^(.*\/\d*[13579])(?::(\d+))?\)$/.exec(zonderIds(cfi)) ?? [];
  return knoop ? { knoop, teken: Number(teken ?? 0) } : null;
}

/**
 * Marks (already in reading order) grouped by the heading they fall under in a contents of our
 * own (LZ-71): there every heading has a CFI, so also two headings in one file are told apart.
 * Both lists run in reading order, so one walk does it and no heading comes back twice. A mark
 * whose CFI does not parse stays with the one before it.
 */
export function groepeerOpPlek<T extends Plaatsbaar>(
  markeringen: readonly T[],
  items: readonly InhoudItem[],
): Groep<T>[] {
  const koppen = beginVan(items);
  const groepen: Groep<T>[] = [];
  let volgende = 0;
  for (const m of markeringen) {
    try {
      const begin = collapse(m.cfi);
      while (volgende < koppen.length && compare(koppen[volgende]!.cfi, begin) <= 0) volgende++;
      const kop = koppen[volgende];
      if (kop) {
        const punt = inTekst(begin);
        // At offset 0 a page opens with this text; further on it begins within a paragraph. Only
        // a bookmark has the opening words of a page: a mark is about its own words.
        const tekst = punt
          ? punt.teken === 0 && m.fragment !== undefined && punt
          : beginPagina(kop, begin, m.fragment) && inTekst(kop.cfi);
        // Every heading in those opening words ("Hoofdstuk 2" and "De wil"), not one further on
        // whose title happens to begin like the page does ("I" after "Inleiding", LZ-77).
        const telt = (k: Begin) => {
          const plek = inTekst(k.cfi);
          return tekst && plek?.knoop === tekst.knoop && plek.teken <= tekst.teken + AANLOOP;
        };
        while (volgende < koppen.length && telt(koppen[volgende]!)) volgende++;
      }
    } catch {
      // Stays under the heading of the mark before it.
    }
    const kop = koppen[volgende - 1]?.item ?? null;
    const sleutel = kop?.sleutel ?? null;
    const laatste = groepen.at(-1);
    if (laatste && laatste.sleutel === sleutel) laatste.markeringen.push(m);
    else groepen.push({ sleutel, label: kop?.label ?? null, markeringen: [m] });
  }
  return groepen;
}

/**
 * A filter of the tab Markeringen (LZ-32): everything, one colour, or who marked (you or any
 * agent). One choice at a time, so Alle is always one tap back. What hangs on a mark is a
 * second filter beside it (LZ-64, Erbij below).
 */
export type Filter = 'alles' | 'jij' | 'agent' | `kleur:${string}`;

/** One button of the filter row, with how many marks it shows. */
export interface FilterKeuze {
  filter: Filter;
  aantal: number;
  /** For a colour filter: the stored colour name. */
  kleur?: string;
}

/**
 * The second filter of the tab Markeringen (LZ-64): what hangs on a mark, a note or a question
 * to an agent in its thread. A separate choice, so it combines with colour or who marked.
 */
export type Erbij = 'alles' | 'noot' | 'vraag';

/** One option of the second filter, with how many marks it shows next to the first filter. */
export interface ErbijKeuze {
  erbij: Erbij;
  aantal: number;
}

/** What the filter reads of a mark. */
export interface Filterbaar {
  kleur: string;
  auteur: string;
  noot?: string | null;
  berichten?: readonly { soort: string }[];
}

const vanJou = (a: Filterbaar) => a.auteur === 'jaap';
const metNoot = (a: Filterbaar) => !!a.noot?.trim();
const metVraag = (a: Filterbaar) => !!a.berichten?.some((b) => b.soort === 'vraag');

/** Whether a mark passes the second filter. */
export function heeft(a: Filterbaar, erbij: Erbij): boolean {
  if (erbij === 'noot') return metNoot(a);
  if (erbij === 'vraag') return metVraag(a);
  return true;
}

/** Whether a mark passes the filter. */
export function past(a: Filterbaar, filter: Filter): boolean {
  if (filter === 'alles') return true;
  if (filter === 'jij') return vanJou(a);
  if (filter === 'agent') return !vanJou(a);
  return a.kleur === filter.slice('kleur:'.length);
}

/**
 * The buttons of the filter row: Alle, every colour that occurs (in `volgorde`, unknown ones
 * after it by name), then Jij and Agents. A dimension with only one value is left out, since it
 * would show the same as Alle; with nothing to choose the row is empty and not shown.
 */
export function filterKeuzes(
  annotaties: readonly Filterbaar[],
  volgorde: readonly string[],
): FilterKeuze[] {
  const perKleur = new Map<string, number>();
  let jij = 0;
  for (const a of annotaties) {
    perKleur.set(a.kleur, (perKleur.get(a.kleur) ?? 0) + 1);
    if (vanJou(a)) jij++;
  }
  const plek = (k: string) => (volgorde.includes(k) ? volgorde.indexOf(k) : volgorde.length);
  const kleuren = [...perKleur.keys()].sort((a, b) => plek(a) - plek(b) || a.localeCompare(b));
  const keuzes: FilterKeuze[] = [];
  if (kleuren.length > 1)
    for (const kleur of kleuren)
      keuzes.push({ filter: `kleur:${kleur}`, aantal: perKleur.get(kleur)!, kleur });
  const agent = annotaties.length - jij;
  if (jij && agent) keuzes.push({ filter: 'jij', aantal: jij }, { filter: 'agent', aantal: agent });
  return keuzes.length ? [{ filter: 'alles', aantal: annotaties.length }, ...keuzes] : [];
}

/**
 * The filter that applies: the chosen one while it is still among the choices, otherwise Alle
 * (the last yellow mark removed, or the agent's marks gone), so a stale filter never hides
 * everything behind an empty list.
 */
export function geldend(filter: Filter, keuzes: readonly FilterKeuze[]): Filter {
  return keuzes.some((k) => k.filter === filter) ? filter : 'alles';
}

/**
 * The options of the second filter (LZ-64): Met noot and Met vraag aan agent, each only when it
 * would show something else than everything (some marks have it, not all); with neither the
 * filter is not shown.
 */
export function erbijKeuzes(annotaties: readonly Filterbaar[]): ErbijKeuze[] {
  const keuzes: ErbijKeuze[] = [];
  for (const erbij of ['noot', 'vraag'] as const) {
    const aantal = annotaties.filter((a) => heeft(a, erbij)).length;
    if (aantal && aantal < annotaties.length) keuzes.push({ erbij, aantal });
  }
  return keuzes.length ? [{ erbij: 'alles', aantal: annotaties.length }, ...keuzes] : [];
}

/** Both filters as they apply, their options with counts, and the marks they let through. */
export interface Filterstand<T> {
  keuzes: FilterKeuze[];
  erbijKeuzes: ErbijKeuze[];
  filter: Filter;
  erbij: Erbij;
  getoond: T[];
}

/**
 * The two filters together (LZ-64). Which options there are follows from all marks, so a choice
 * in one filter does not make the other's options come and go; the counts are those next to the
 * other filter, so an option says how many marks it would show now (0: disabled in the panel).
 * A choice no longer offered falls back to everything, and so do both when together they would
 * show nothing (a mark removed meanwhile): a stale filter never hides everything.
 */
export function filterstand<T extends Filterbaar>(
  annotaties: readonly T[],
  filter: Filter,
  erbij: Erbij,
  volgorde: readonly string[],
): Filterstand<T> {
  const alleKeuzes = filterKeuzes(annotaties, volgorde);
  const alleErbij = erbijKeuzes(annotaties);
  let f = geldend(filter, alleKeuzes);
  let e: Erbij = alleErbij.some((k) => k.erbij === erbij) ? erbij : 'alles';
  if ((f !== 'alles' || e !== 'alles') && !annotaties.some((a) => past(a, f) && heeft(a, e))) {
    f = 'alles';
    e = 'alles';
  }
  const binnenErbij = annotaties.filter((a) => heeft(a, e));
  const binnenFilter = annotaties.filter((a) => past(a, f));
  return {
    keuzes: alleKeuzes.map((k) => ({
      ...k,
      aantal: binnenErbij.filter((a) => past(a, k.filter)).length,
    })),
    erbijKeuzes: alleErbij.map((k) => ({
      ...k,
      aantal: binnenFilter.filter((a) => heeft(a, k.erbij)).length,
    })),
    filter: f,
    erbij: e,
    getoond: binnenFilter.filter((a) => heeft(a, e)),
  };
}
