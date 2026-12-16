// LZ-4: quote anchoring in a section document, the cases of the LZ-1 spike:
// within a paragraph, across paragraphs, straightened quotes,
// a common word (dubbel), the same with voor/na, and a quote that is not there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { anker, gevondenTot, vouw, vouwMetKaart } from '../src/lib/anker.ts';
import { fromRange, joinIndir, parse, toRange } from '../src/lib/vendor/foliate-js/epubcfi.js';

const doc = (body: string): Document =>
  new JSDOM(
    `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>${body}</body></html>`,
    { contentType: 'application/xhtml+xml' },
  ).window.document;

const HOOFDSTUK = doc(`<h1>Eerste hoofdstuk</h1>
<p>Het Dasein is in-de-wereld-zijn, en die wereld is altijd al gedeeld met anderen.</p>
<p>Een “geworpen” bestaan ontwerpt zich naar zijn <em>mogelijk</em>heden – telkens opnieuw…</p>
<script>var wereld = 'niet in de tekst';</script>`);

/** The text a CFI points at, resolved the way the reader does (epub.js resolveCFI). */
function tekstVanCfi(d: Document, cfi: string): string {
  const delen = parse(cfi) as { parent?: unknown[] } & unknown[];
  ((delen.parent ?? delen) as unknown[]).shift();
  return toRange(d, delen).toString();
}

function verankerd(d: Document, exact: string, extra: { voor?: string; na?: string } = {}) {
  const uit = anker(d, { exact, ...extra });
  assert.equal(uit.status, 'ok', `${exact}: ${JSON.stringify(uit)}`);
  if (uit.status !== 'ok') throw new Error('unreachable');
  const cfi = joinIndir('/6/4', fromRange(uit.range));
  return { range: uit.range, cfi };
}

test('folding: quotes, dashes, ellipsis, soft hyphen and whitespace; case stays', () => {
  assert.equal(vouw('Een “geworpen”\n bestaan – zo…'), 'Een"geworpen"bestaan-zo...');
  assert.equal(vouw('ont­werpt'), 'ontwerpt');
  assert.notEqual(vouw('Dasein'), vouw('dasein'));
  // A decomposed é folds to the composed one, and maps back to both source characters.
  const v = vouwMetKaart('Café x');
  assert.equal(v.sleutel, 'Café' + 'x');
  assert.deepEqual([v.begin[3], v.eind[3]], [3, 5]);
});

test('within a paragraph: the CFI points at exactly the quote', () => {
  const { range, cfi } = verankerd(HOOFDSTUK, 'altijd al gedeeld');
  assert.equal(range.toString(), 'altijd al gedeeld');
  assert.match(cfi, /^epubcfi\(\/6\/4!/);
  assert.equal(tekstVanCfi(HOOFDSTUK, cfi), 'altijd al gedeeld');
});

test('across paragraphs, with the blank line as lees gives it, or none at all', () => {
  for (const exact of ['met anderen.\n\nEen “geworpen”', 'met anderen. Een “geworpen”']) {
    const { cfi } = verankerd(HOOFDSTUK, exact);
    assert.equal(vouw(tekstVanCfi(HOOFDSTUK, cfi)), vouw(exact));
  }
});

test('straightened quotes and dashes, and a quote across inline markup', () => {
  const { range } = verankerd(HOOFDSTUK, 'Een "geworpen" bestaan');
  assert.equal(range.toString(), 'Een “geworpen” bestaan');
  assert.equal(
    verankerd(HOOFDSTUK, 'mogelijkheden - telkens opnieuw...').range.toString(),
    'mogelijkheden – telkens opnieuw…',
  );
});

test('a word that occurs twice is dubbel, never a guess; script text does not count', () => {
  const uit = anker(HOOFDSTUK, { exact: 'wereld' });
  assert.equal(uit.status, 'dubbel');
  if (uit.status === 'dubbel') assert.equal(uit.aantal, 2);
});

test('voor or na picks one of several', () => {
  const tweede = verankerd(HOOFDSTUK, 'wereld', { voor: 'en die' });
  assert.equal(
    tweede.range.startContainer.nodeValue?.slice(
      tweede.range.startOffset,
      tweede.range.startOffset + 10,
    ),
    'wereld is ',
  );
  const eerste = verankerd(HOOFDSTUK, 'wereld', { na: '-zijn' });
  assert.notEqual(eerste.cfi, tweede.cfi);
  // Context that fits none of them leaves both: still dubbel.
  assert.equal(anker(HOOFDSTUK, { exact: 'wereld', voor: 'nergens' }).status, 'dubbel');
});

test('not found says how far the quote did match, in characters of the quote', () => {
  const uit = anker(HOOFDSTUK, { exact: 'Het Dasein is in-de-wereld-ZIJN' });
  assert.deepEqual(uit, { status: 'niet_gevonden', gevonden_tot: 27 });
  assert.equal(gevondenTot([vouw('abc')], 'xyz'), 0);
  assert.equal(anker(HOOFDSTUK, { exact: 'Dit citaat staat nergens' }).status, 'niet_gevonden');
});

test('a decomposed character in the book matches the composed one in the quote', () => {
  const d = doc('<p>Het café aan de gracht.</p>');
  const { range } = verankerd(d, 'café aan');
  assert.equal(range.toString(), 'café aan');
});

test('the fast fold gives the same key as the fold with its position map', () => {
  for (const tekst of [
    'Een “geworpen” bestaan – zo… en ‚zo‘ „of“ ‐ ‑ — ont­werpt\n\t x',
    'Café en cafȩ́, losse ́ tekens',
    '𝔇𝔞𝔰𝔢𝔦𝔫     einde',
    '',
  ])
    assert.equal(vouw(tekst), vouwMetKaart(tekst).sleutel, JSON.stringify(tekst));
});
