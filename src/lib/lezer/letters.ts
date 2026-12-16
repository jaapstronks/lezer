// The reading letters of LZ-20 as @font-face rules (browser only). Local files from fontsource,
// variable in weight so the book's bold stays bold; Latin and Latin Extended, upright and
// italic. Vite gives the files a hashed URL under /_app/immutable, so the service worker keeps
// them for offline reading like the rest of the app. The family names are FAMILIES' in
// leesinstellingen.ts.
import atkinsonLatijnCursief from '@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-italic.woff2?url';
import atkinsonLatijn from '@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2?url';
import atkinsonExtCursief from '@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-ext-wght-italic.woff2?url';
import atkinsonExt from '@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-ext-wght-normal.woff2?url';
import literataLatijnCursief from '@fontsource-variable/literata/files/literata-latin-wght-italic.woff2?url';
import literataLatijn from '@fontsource-variable/literata/files/literata-latin-wght-normal.woff2?url';
import literataExtCursief from '@fontsource-variable/literata/files/literata-latin-ext-wght-italic.woff2?url';
import literataExt from '@fontsource-variable/literata/files/literata-latin-ext-wght-normal.woff2?url';
import type { Letter } from './leesinstellingen.ts';

// Fontsource's unicode-range per subset.
const LATIJN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIJN_EXT =
  'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';

interface Bestand {
  url: string;
  stijl: 'normal' | 'italic';
  bereik: string;
}

const BESTANDEN: Record<
  Exclude<Letter, 'boek'>,
  { familie: string; gewicht: string; bestanden: Bestand[] }
> = {
  literata: {
    familie: 'Lezer Literata',
    gewicht: '200 900',
    bestanden: [
      { url: literataExt, stijl: 'normal', bereik: LATIJN_EXT },
      { url: literataLatijn, stijl: 'normal', bereik: LATIJN },
      { url: literataExtCursief, stijl: 'italic', bereik: LATIJN_EXT },
      { url: literataLatijnCursief, stijl: 'italic', bereik: LATIJN },
    ],
  },
  atkinson: {
    familie: 'Lezer Atkinson',
    gewicht: '200 800',
    bestanden: [
      { url: atkinsonExt, stijl: 'normal', bereik: LATIJN_EXT },
      { url: atkinsonLatijn, stijl: 'normal', bereik: LATIJN },
      { url: atkinsonExtCursief, stijl: 'italic', bereik: LATIJN_EXT },
      { url: atkinsonLatijnCursief, stijl: 'italic', bereik: LATIJN },
    ],
  },
};

/**
 * @font-face rules of one letter (or of all), with absolute URLs: in the book's blob: section a
 * relative URL resolves against the blob, not against the app.
 */
export function letterCss(letter: Letter | 'alle'): string {
  const welke =
    letter === 'alle' ? Object.values(BESTANDEN) : letter === 'boek' ? [] : [BESTANDEN[letter]];
  return welke
    .flatMap(({ familie, gewicht, bestanden }) =>
      bestanden.map(
        (b) =>
          `@font-face { font-family: '${familie}'; font-style: ${b.stijl}; font-display: swap; font-weight: ${gewicht}; src: url('${new URL(b.url, location.href).href}') format('woff2'); unicode-range: ${b.bereik}; }`,
      ),
    )
    .join('\n');
}
