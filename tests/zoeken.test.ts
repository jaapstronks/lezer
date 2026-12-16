// LZ-25: searching the open book. foliate's search stream (progress, a section's hits, 'done')
// folds into one list in reading order, grouped by chapter, capped; stepping goes round the
// book; Volgende before any hit was chosen starts from the page on screen. And the vendored
// matcher itself: case and diacritics do not matter, the context comes along as plain text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_TREFFERS,
  nieuweZoekstand,
  perGroep,
  stap,
  vanafHier,
  verwerk,
  type Zoekstand,
} from '../src/lib/lezer/zoeken.ts';
import { search } from '../src/lib/vendor/foliate-js/search.js';

const hit = (cfi: string, match = 'zijn') => ({
  cfi,
  excerpt: { pre: 'Het  ', match, post: ' is\nhet' },
});

test('verwerk folds progress, sections and done into one list in reading order', () => {
  let s: Zoekstand = nieuweZoekstand('zijn');
  s = verwerk(s, { progress: 0.25 });
  assert.equal(s.voortgang, 0.25);
  s = verwerk(s, { label: 'Eerste hoofdstuk', subitems: [hit('epubcfi(/6/4!/4/2,/1:4,/1:8)')] });
  s = verwerk(s, { progress: 0.5 });
  // A section without hits adds no group.
  s = verwerk(s, { label: 'Leeg', subitems: [] });
  s = verwerk(s, {
    label: ' Tweede\n hoofdstuk ',
    subitems: [hit('epubcfi(/6/6!/4/2,/1:0,/1:4)'), hit('epubcfi(/6/6!/4/8,/1:0,/1:4)')],
  });
  assert.equal(s.klaar, false);
  s = verwerk(s, 'done');
  assert.equal(s.klaar, true);
  assert.equal(s.voortgang, 1);
  assert.deepEqual(s.groepen, ['Eerste hoofdstuk', 'Tweede hoofdstuk']);
  assert.deepEqual(
    s.treffers.map((t) => t.groep),
    [0, 1, 1],
  );
  // Whitespace folded, the text left as it is otherwise.
  assert.deepEqual(
    { voor: s.treffers[0]!.voor, woord: s.treffers[0]!.woord, na: s.treffers[0]!.na },
    { voor: 'Het ', woord: 'zijn', na: ' is het' },
  );
  assert.deepEqual(
    perGroep(s).map((g) => [g.label, g.treffers.map(([, i]) => i)]),
    [
      ['Eerste hoofdstuk', [0]],
      ['Tweede hoofdstuk', [1, 2]],
    ],
  );
});

test('verwerk stops at MAX_TREFFERS and says so', () => {
  const veel = Array.from({ length: MAX_TREFFERS - 1 }, (_, i) =>
    hit(`epubcfi(/6/4!/4/${2 * (i + 1)},/1:0,/1:4)`),
  );
  let s = verwerk(nieuweZoekstand('x'), { label: 'A', subitems: veel });
  assert.equal(s.afgekapt, false);
  s = verwerk(s, {
    label: 'B',
    subitems: [hit('epubcfi(/6/6!/4/2,/1:0,/1:4)'), hit('epubcfi(/6/6!/4/4,/1:0,/1:4)')],
  });
  assert.equal(s.treffers.length, MAX_TREFFERS);
  assert.equal(s.afgekapt, true);
  const daarna = verwerk(s, { label: 'C', subitems: [hit('epubcfi(/6/8!/4/2,/1:0,/1:4)')] });
  assert.equal(daarna.treffers.length, MAX_TREFFERS);
  assert.deepEqual(daarna.groepen, ['A', 'B']);
});

test('stap goes round the book both ways', () => {
  assert.equal(stap(null, 0, 1), null);
  assert.equal(stap(null, 3, 1), 0);
  assert.equal(stap(null, 3, -1), 2);
  assert.equal(stap(0, 3, 1), 1);
  assert.equal(stap(2, 3, 1), 0);
  assert.equal(stap(0, 3, -1), 2);
});

test('vanafHier starts from the page on screen, round the book when nothing follows', () => {
  const s = verwerk(nieuweZoekstand('zijn'), {
    label: 'H',
    subitems: [
      hit('epubcfi(/6/4!/4/2,/1:4,/1:8)'),
      hit('epubcfi(/6/6!/4/2,/1:0,/1:4)'),
      hit('epubcfi(/6/6!/4/10,/1:0,/1:4)'),
    ],
  });
  const hier = 'epubcfi(/6/6!/4/4,/1:0,/1:20)';
  assert.equal(vanafHier(s.treffers, hier, 1), 2);
  assert.equal(vanafHier(s.treffers, hier, -1), 1);
  // Past the last hit: Volgende goes to the first, Vorige from before the first to the last.
  assert.equal(vanafHier(s.treffers, 'epubcfi(/6/8!/4/2,/1:0,/1:4)', 1), 0);
  assert.equal(vanafHier(s.treffers, 'epubcfi(/6/2!/4/2,/1:0,/1:4)', -1), 2);
  assert.equal(vanafHier(s.treffers, null, 1), 0);
  assert.equal(vanafHier([], hier, 1), null);
});

test("foliate's matcher ignores case and diacritics and returns the context as text", () => {
  const strs = ['Het Café ligt aan de gracht. ', 'In het cafe zat <b>niemand</b>.'];
  const uit = Array.from(search(strs, 'café', { locales: 'nl', granularity: 'grapheme' }));
  assert.equal(uit.length, 2);
  assert.deepEqual(
    uit.map((r) => r.excerpt.match),
    ['Café', 'cafe'],
  );
  assert.equal(uit[1]!.range.startIndex, 1);
  // The context comes from the hit's own text node; markup-like text in it stays text.
  assert.equal(uit[1]!.excerpt.post, ' zat <b>niemand</b>.');
});
