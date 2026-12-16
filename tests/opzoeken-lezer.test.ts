// LZ-62 in the reader: what a lookup sends. The selected text (whitespace collapsed), and the text
// of its block and the blocks around it up to about 400 characters per side, cut at a word.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { opzoekInvoer, opzoekSleutel } from '../src/lib/lezer/opzoeken.ts';

const doc = (body: string): Document =>
  new JSDOM(
    `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>${body}</body></html>`,
    { contentType: 'application/xhtml+xml' },
  ).window.document;

/** A range over the first occurrence of `woorden` in a text node. */
function selecteer(d: Document, woorden: string): Range {
  const loper = d.createTreeWalker(d.body, 4 /* NodeFilter.SHOW_TEXT */);
  for (let t = loper.nextNode(); t; t = loper.nextNode()) {
    const i = (t.nodeValue ?? '').indexOf(woorden);
    if (i === -1) continue;
    const r = d.createRange();
    r.setStart(t, i);
    r.setEnd(t, i + woorden.length);
    return r;
  }
  throw new Error(`niet gevonden: ${woorden}`);
}

test('a word in a paragraph: the text before and after it, also from the paragraphs around', () => {
  const d = doc(`<h1>Hoofdstuk</h1>
<p>Eerst iets ervoor.</p>
<p>De   dialectische
 sublation van het begrip, zegt hij.</p>
<p>En daarna nog iets.</p>`);
  const uit = opzoekInvoer(d, selecteer(d, 'sublation'));
  assert.deepEqual(uit, {
    status: 'ok',
    selectie: 'sublation',
    voor: 'Hoofdstuk Eerst iets ervoor. De dialectische',
    na: 'van het begrip, zegt hij. En daarna nog iets.',
  });
});

test('a selection over two paragraphs: a space between them, context on both ends', () => {
  const d = doc('<p>Een eerste zin.</p><p>Een tweede zin.</p><p>Slot.</p>');
  const r = d.createRange();
  r.setStart(d.querySelectorAll('p')[0]!.firstChild!, 4);
  r.setEnd(d.querySelectorAll('p')[1]!.firstChild!, 10);
  const uit = opzoekInvoer(d, r);
  assert.equal(uit.status, 'ok');
  if (uit.status !== 'ok') return;
  assert.equal(uit.selectie, 'eerste zin. Een tweede');
  assert.equal(uit.voor, 'Een');
  assert.equal(uit.na, 'zin. Slot.');
});

test('about 400 characters per side, cut at a word, with … where text was left out', () => {
  const woorden = (n: number, w: string) =>
    Array.from({ length: n }, (_, i) => `${w}${i}`).join(' ');
  const d = doc(
    `<p>${woorden(200, 'voor')}</p><p>Hier het woord dat telt en ${woorden(200, 'na')}</p>`,
  );
  const uit = opzoekInvoer(d, selecteer(d, 'woord'));
  assert.equal(uit.status, 'ok');
  if (uit.status !== 'ok') return;
  assert.ok(uit.voor.length <= 401 && uit.voor.length > 380, String(uit.voor.length));
  assert.ok(uit.na.length <= 401 && uit.na.length > 380, String(uit.na.length));
  assert.match(uit.voor, /^…voor\d+ /);
  assert.match(uit.voor, / Hier het$/);
  assert.match(uit.na, /^dat telt en na0 /);
  assert.match(uit.na, / na\d+…$/);
  // Whole words at the cuts: each word of the context occurs as such in the book.
  for (const w of [uit.voor.slice(1).split(' ')[0]!, uit.na.slice(0, -1).split(' ').at(-1)!])
    assert.match(d.body.textContent!, new RegExp(`\\b${w}\\b`));
});

test('nested blocks, a list, and loose text in a div', () => {
  const d = doc(`<blockquote><p>Citaat een.</p><p>Citaat twee met term erin.</p></blockquote>
<ul><li>Punt een</li><li>Punt twee</li></ul>
<div>Losse tekst met woord zonder blok.</div>`);
  const citaat = opzoekInvoer(d, selecteer(d, 'term'));
  assert.deepEqual(citaat.status === 'ok' && [citaat.voor, citaat.na], [
    'Citaat een. Citaat twee met',
    'erin. Punt een Punt twee Losse tekst met woord zonder blok.',
  ]);
  const los = opzoekInvoer(d, selecteer(d, 'woord'));
  // Text in a div: the context runs on across the list and the quote before it.
  assert.equal(
    los.status === 'ok' && los.voor,
    'Citaat een. Citaat twee met term erin. Punt een Punt twee Losse tekst met',
  );
  assert.equal(los.status === 'ok' && los.na, 'zonder blok.');
});

test('an empty or too long selection is not sent', () => {
  const d = doc(`<p>Iets met   ruimte. ${'lang '.repeat(80)}</p>`);
  const r = d.createRange();
  r.setStart(d.querySelector('p')!.firstChild!, 8);
  r.setEnd(d.querySelector('p')!.firstChild!, 11);
  assert.deepEqual(opzoekInvoer(d, r), { status: 'leeg' });
  const alles = d.createRange();
  alles.selectNodeContents(d.querySelector('p')!);
  assert.deepEqual(opzoekInvoer(d, alles), { status: 'te_lang' });
  assert.equal(opzoekInvoer(d, alles, 1_000).status, 'ok');
});

test('the key of the page’s memory: same book, section, selection and place', () => {
  const i = { selectie: 'woord', voor: 'a', na: 'b' };
  assert.equal(opzoekSleutel('b1', 1, i), opzoekSleutel('b1', 1, { ...i }));
  assert.notEqual(opzoekSleutel('b1', 1, i), opzoekSleutel('b1', 1, { ...i, voor: 'c' }));
  assert.notEqual(opzoekSleutel('b1', 1, i), opzoekSleutel('b1', 2, i));
});
