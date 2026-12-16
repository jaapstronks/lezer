// LZ-73: after a jump the reading position is the place jumped to while it is in view, otherwise
// the beginning of the page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { leesplekCfi, sprongdoel, type Plekzoeker } from '../src/lib/lezer/leesplek.ts';
import {
  collapse,
  compare,
  fromRange,
  parse,
  toRange,
} from '../src/lib/vendor/foliate-js/epubcfi.js';

const { document: doc } = new JSDOM(
  `<body><p>Eerste alinea.</p><h2 id="kop"><a id="leeg"></a>De kop</h2><p>Tweede alinea.</p><p id="later">Derde alinea.</p></body>`,
).window;
const [p1, p2, p3] = Array.from(doc.querySelectorAll('p'));

const getCFI = (_: number, range?: Range) => fromRange(range!) as string;

/** The page in view: from halfway the first paragraph to halfway the second. */
function pagina(van: Node = p1!.firstChild!, vanaf = 3, tot: Node = p2!.firstChild!, eind = 5) {
  const range = doc.createRange();
  range.setStart(van, vanaf);
  range.setEnd(tot, eind);
  return { range, cfi: getCFI(0, range) };
}
const view = (anker: unknown, index = 0): Plekzoeker => ({
  resolveNavigation: () => ({ index, anchor: () => anker as Range }),
  renderer: { getContents: () => [{ doc, index: 0 }] },
  getCFI,
});
const bewaard = (anker: unknown, plek = pagina()) =>
  leesplekCfi(view(anker), plek, sprongdoel(view(anker), 'doel'));
const begin = (cfi: string) => collapse(cfi) as string;

test('a heading halfway the page is saved, to the end of the page', () => {
  const kop = doc.createRange();
  kop.selectNodeContents(doc.getElementById('kop')!.lastChild!);
  const plek = pagina();
  const cfi = bewaard(kop, plek);
  assert.notEqual(cfi, plek.cfi);
  assert.equal(begin(cfi), begin(getCFI(0, kop)));
  assert.equal(collapse(cfi, true), collapse(plek.cfi, true));
});

test('an element and an empty anchor are places too', () => {
  for (const id of ['kop', 'leeg']) {
    const plek = pagina();
    const cfi = bewaard(doc.getElementById(id), plek);
    assert.ok(compare(begin(cfi), begin(plek.cfi)) > 0, id);
    const terug = toRange(doc, parse(cfi)) as Range;
    assert.equal(terug.toString(), 'De kopTweed', id);
  }
});

test('a range that begins between the children of body is a place too', () => {
  const kop = doc.createRange();
  kop.selectNode(doc.getElementById('kop')!);
  const terug = toRange(doc, parse(bewaard(kop))) as Range;
  assert.equal(terug.toString(), 'De kopTweed');
});

test('a place that is not on the page leaves the beginning of the page', () => {
  const plek = pagina();
  assert.equal(bewaard(doc.getElementById('later'), plek), plek.cfi);
  const verder = pagina(p3!.firstChild!, 0, p3!.firstChild!, 5);
  assert.equal(bewaard(doc.getElementById('kop'), verder), verder.cfi);
});

test('no jump, a whole section or a section no longer shown: the beginning of the page', () => {
  const plek = pagina();
  assert.equal(leesplekCfi({ getCFI }, plek, null), plek.cfi);
  assert.equal(sprongdoel(view(doc.getElementById('kop')), 2), null);
  // A href without a fragment: foliate's anchor is the fraction 0.
  assert.equal(sprongdoel(view(0), 'h1.xhtml'), null);
  assert.equal(sprongdoel(view(null), 'h1.xhtml#weg'), null);
  assert.equal(sprongdoel(view(doc.getElementById('kop'), 3), 'h4.xhtml#kop'), null);
  const ander = new JSDOM('<body><p>Elders</p></body>').window.document.querySelector('p')!;
  assert.equal(leesplekCfi({ getCFI }, plek, { index: 1, plek: ander }), plek.cfi);
});
