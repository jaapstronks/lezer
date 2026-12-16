// LZ-5: a selection in the reader becomes a quote plus the range of the occurrence under it, so
// the reader sends the server a CFI the server itself computes for that hit.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { citaatUitSelectie } from '../src/lib/markeren.ts';

const doc = (body: string): Document =>
  new JSDOM(
    `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>${body}</body></html>`,
    { contentType: 'application/xhtml+xml' },
  ).window.document;

const D = doc(`<p>Het zijn is het zijn, en het zijn van een zijnde.</p>
<p>Het  zijn
 is altijd mijn zijn.</p>`);

function selecteer(knoop: Node, van: number, eindKnoop: Node, tot: number): Range {
  const r = D.createRange();
  r.setStart(knoop, van);
  r.setEnd(eindKnoop, tot);
  return r;
}

const p = (i: number) => D.querySelectorAll('p')[i]!.firstChild!;

test('a unique selection: whitespace collapsed, the anchored range', () => {
  const uit = citaatUitSelectie(D, selecteer(p(1), 0, p(1), 25), 1000);
  assert.equal(uit.status, 'ok');
  if (uit.status !== 'ok') return;
  assert.equal(uit.exact, 'Het zijn is altijd mijn');
  assert.equal(uit.range.toString(), 'Het  zijn\n is altijd mijn');
});

test('a repeated quote: the occurrence under the selection, not the first one', () => {
  // "het zijn" occurs twice in the first paragraph (lower case); select the second.
  const tekst = p(0).nodeValue!;
  const tweede = tekst.indexOf('het zijn', tekst.indexOf('het zijn') + 1);
  assert.ok(tweede > 0);
  const uit = citaatUitSelectie(D, selecteer(p(0), tweede, p(0), tweede + 8), 1000);
  assert.equal(uit.status, 'ok');
  if (uit.status !== 'ok') return;
  assert.equal(uit.range.startOffset, tweede);
  // A selection with leading and trailing space still lands on the trimmed occurrence.
  const ruim = citaatUitSelectie(D, selecteer(p(0), tweede - 1, p(0), tweede + 9), 1000);
  assert.equal(ruim.status, 'ok');
  if (ruim.status === 'ok') assert.equal(ruim.range.startOffset, tweede);
});

test('empty, whitespace-only and too long selections are refused before the server', () => {
  assert.equal(citaatUitSelectie(D, selecteer(p(0), 3, p(0), 3), 1000).status, 'leeg');
  assert.equal(citaatUitSelectie(D, selecteer(p(0), 3, p(0), 4), 1000).status, 'leeg');
  assert.equal(citaatUitSelectie(D, selecteer(p(0), 0, p(0), 20), 10).status, 'te_lang');
});
