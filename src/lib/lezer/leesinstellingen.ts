// Reading settings (LZ-20): letter, size, line height, margins and colour scheme of the reader,
// per device in localStorage, never on the server. This module is pure (node:test covers it):
// reading the stored value back, and the CSS foliate puts into every section of the book via
// renderer.setStyles(). The font files themselves come from letters.ts (Vite asset URLs).
//
// The colour scheme covers the app shell and the page together: the shell through
// `data-thema` on <html> (app.css, set before the first paint by static/thema.js), the page
// through the colours below. Keep both in step.

export const LETTERS = ['boek', 'literata', 'atkinson'] as const;
export type Letter = (typeof LETTERS)[number];

/** Percent of the book's own size; Kleiner and Groter step through this list. */
export const GROOTTES = [80, 90, 100, 110, 120, 135, 150, 175, 200] as const;

export const REGELAFSTANDEN = { krap: 1.3, normaal: 1.5, ruim: 1.8 } as const;
export type Regelafstand = keyof typeof REGELAFSTANDEN;

/** foliate's `gap` attribute: the space around and between the columns. */
export const MARGES = { smal: '3%', normaal: '6%', ruim: '12%' } as const;
export type Marges = keyof typeof MARGES;

export const KLEURSTELLINGEN = ['licht', 'sepia', 'donker'] as const;
export type Kleurstelling = (typeof KLEURSTELLINGEN)[number];

export interface Leesinstellingen {
  letter: Letter;
  grootte: number;
  regelafstand: Regelafstand;
  marges: Marges;
  kleur: Kleurstelling;
}

export const STANDAARD: Leesinstellingen = {
  letter: 'boek',
  grootte: 100,
  regelafstand: 'normaal',
  marges: 'normaal',
  kleur: 'licht',
};

/**
 * The browser bar per scheme (LZ-29): `<meta name="theme-color">`, which tints the status bar
 * in Safari on the iPhone and in the PWA. Same values as --color-bg in app.css and as the copy
 * in static/thema.js, which sets it before the first paint; tests/leesinstellingen.test.ts
 * keeps the three in step.
 */
export const BALK: Record<Kleurstelling, string> = {
  licht: '#f7f4ee',
  sepia: '#efe4ca',
  donker: '#141311',
};

/** The localStorage key; static/thema.js reads `kleur` from it before the first paint. */
export const OPSLAG = 'lezer.leesinstellingen';

/** Font stacks of the letters; the family names are the ones letters.ts declares. */
export const FAMILIES: Record<Exclude<Letter, 'boek'>, string> = {
  literata: "'Lezer Literata', Georgia, serif",
  atkinson: "'Lezer Atkinson', system-ui, sans-serif",
};

/**
 * The page colours per scheme. Licht leaves the book's own colours alone (as before LZ-20);
 * sepia and donker overrule them, or a book with dark text would be unreadable on dark paper.
 * Same values as --color-pagina and --color-ink in app.css.
 */
export const PAGINA: Record<Kleurstelling, { achtergrond: string; tekst: string; link: string }> = {
  licht: { achtergrond: '#ffffff', tekst: '#1f1d1a', link: '#7a3e1d' },
  sepia: { achtergrond: '#f8f0dc', tekst: '#3b2f22', link: '#7a3e1d' },
  donker: { achtergrond: '#1b1a18', tekst: '#ddd6ca', link: '#e0a37a' },
};

const kies = <T extends string>(waarde: unknown, opties: readonly T[], anders: T): T =>
  typeof waarde === 'string' && (opties as readonly string[]).includes(waarde)
    ? (waarde as T)
    : anders;

/** What localStorage holds, checked field by field: anything unknown falls back to the default. */
export function leesUit(tekst: string | null | undefined): Leesinstellingen {
  let ruw: Record<string, unknown> = {};
  try {
    const waarde: unknown = tekst ? JSON.parse(tekst) : {};
    if (waarde && typeof waarde === 'object' && !Array.isArray(waarde))
      ruw = waarde as Record<string, unknown>;
  } catch {
    // A broken value is no reason not to open the book.
  }
  return {
    letter: kies(ruw.letter, LETTERS, STANDAARD.letter),
    grootte: (GROOTTES as readonly number[]).includes(ruw.grootte as number)
      ? (ruw.grootte as number)
      : STANDAARD.grootte,
    regelafstand: kies(
      ruw.regelafstand,
      Object.keys(REGELAFSTANDEN) as Regelafstand[],
      STANDAARD.regelafstand,
    ),
    marges: kies(ruw.marges, Object.keys(MARGES) as Marges[], STANDAARD.marges),
    kleur: kies(ruw.kleur, KLEURSTELLINGEN, STANDAARD.kleur),
  };
}

/** The next size in the list, or the same one at either end. */
export function stap(grootte: number, richting: 1 | -1): number {
  const i = GROOTTES.indexOf(grootte as (typeof GROOTTES)[number]);
  const naar = Math.min(GROOTTES.length - 1, Math.max(0, (i === -1 ? 2 : i) + richting));
  return GROOTTES[naar]!;
}

// Code and maths keep their own letter; images and SVG keep their own colours.
const TEKST = 'body, body *:not(code, kbd, pre, samp, tt, var, math, math *, svg, svg *)';
const KLEURBAAR = 'body *:not(img, svg, svg *, video, picture)';

/**
 * The CSS foliate puts into every section. `letterCss` holds the @font-face rules of the letter
 * (letters.ts), with absolute URLs: the section is a blob: document, a relative URL would not
 * resolve against the app. Font loading stays within font-src 'self'.
 */
export function boekCss(i: Leesinstellingen, letterCss = ''): string {
  const regels: string[] = [];
  if (i.letter !== 'boek') regels.push(letterCss);
  const kleur = PAGINA[i.kleur];
  regels.push(
    `html { color-scheme: ${i.kleur === 'donker' ? 'dark' : 'light'}; font-size: ${i.grootte}% !important; }`,
    `body, p, li, blockquote, dd, dt { line-height: ${REGELAFSTANDEN[i.regelafstand]} !important; }`,
  );
  if (i.letter !== 'boek')
    regels.push(`${TEKST} { font-family: ${FAMILIES[i.letter]} !important; }`);
  if (i.kleur !== 'licht')
    regels.push(
      `html, body { background: ${kleur.achtergrond} !important; color: ${kleur.tekst} !important; }`,
      `${KLEURBAAR} { color: inherit !important; background-color: transparent !important; border-color: currentColor !important; }`,
      `a:any-link, a:any-link * { color: ${kleur.link} !important; }`,
    );
  return regels.join('\n');
}
