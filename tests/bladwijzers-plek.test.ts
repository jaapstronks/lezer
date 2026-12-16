// LZ-77: a bookmark goes to the first text of the page, so it falls under the heading the page
// opens with, whatever empty elements stand in front of it. With a real document, since the CFI
// of an empty anchor does not tell what comes after it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { anker } from '../src/lib/anker.ts';
import { eersteTekst, fragmentVan, opDezePagina } from '../src/lib/lezer/bladwijzers.ts';
import { eigenInhoud, groepeerOpPlek } from '../src/lib/lezer/navigatie.ts';
import { collapse, fromRange, joinIndir } from '../src/lib/vendor/foliate-js/epubcfi.js';

const cfiVan = (range: Range): string => joinIndir('epubcfi(/6/4)', fromRange(range));
// jsdom has no layout: hidden is what says so.
const opPagina = (knoop: Node) =>
  !(knoop.nodeType === 1 ? (knoop as Element) : knoop.parentElement!).closest('[hidden]');

/**
 * A page from `van` to `tot` (selectors; the element as a whole, as foliate does) and the
 * heading a bookmark on it falls under. The headings are the <h2>s and what has data-titel: that is their
 * title, or else their last text, and they start where the server finds that title.
 */
function proef(html: string, van: string, tot = 'p:last-of-type') {
  const { document: doc } = new JSDOM(`<head></head><body><h2>Kop A</h2>${html}</body>`).window;
  const pagina = doc.createRange();
  const einde = doc.querySelector(tot)!;
  pagina.setStart(doc.querySelector(van)!, 0);
  pagina.setEnd(einde, 0);
  const koppen = Array.from(doc.querySelectorAll<HTMLElement>('h2, [data-titel]'), (h) => {
    const titel = h.dataset.titel ?? h.lastChild!.textContent!;
    const gevonden = anker(doc, { exact: titel });
    assert.notEqual(gevonden.status, 'niet_gevonden', titel);
    const ranges =
      gevonden.status === 'ok' ? [gevonden.range] : 'ranges' in gevonden ? gevonden.ranges : [];
    const range = ranges.find((g) => h.contains(g.startContainer))!;
    return { titel, cfi: cfiVan(range), kinderen: [] };
  });
  const plek = eersteTekst(pagina, opPagina);
  const cfi = plek ? cfiVan(plek) : collapse(cfiVan(pagina));
  // The button Bladwijzer is pressed right after.
  assert.equal(opDezePagina([{ cfi }], cfiVan(pagina)).length, 1, cfi);
  const vanaf = doc.createRange();
  vanaf.setStart(plek?.startContainer ?? pagina.startContainer, plek?.startOffset ?? 0);
  vanaf.setEnd(doc.body, doc.body.childNodes.length);
  const [groep] = groepeerOpPlek(
    [{ id: 'b', sectie_idx: 1, cfi, fragment: fragmentVan(vanaf.toString()) }],
    eigenInhoud(koppen),
  );
  return { kop: groep!.label, tekst: plek && (plek.startContainer as Text).data };
}

test('een los anker vóór de kop: de bladwijzer staat onder die kop', () => {
  const na = '<h2>Kop B</h2><p>Wie leest.</p>';
  for (const [html, van] of [
    [`<p id="p"><a id="x"></a></p>${na}`, '#p'],
    [`<a id="x"></a>${na}`, '#x'],
    [`<p id="p"> <a id="x"></a>\n</p>\n<div><br/></div>${na}`, '#p'],
    [`<p id="p"><a id="x"></a></p><h2><a id="y"></a>Kop B</h2><p>Wie leest.</p>`, '#p'],
    [`<style id="s">p { margin: 0 }</style><p hidden>12</p>${na}`, '#s'],
  ] as const)
    assert.deepEqual(proef(html, van), { kop: 'Kop B', tekst: 'Kop B' }, html);
});

test('een titel die korter is dan de kop in het boek: de bladwijzer staat onder die kop', () => {
  const na = '<p>Wie leest.</p>';
  for (const [kop, titel] of [
    ['Hoofdstuk 2: De wil', 'De wil'],
    ['3. Inleiding', 'Inleiding'],
    ['“Kop B”', 'Kop B'],
    ['\u00adKop B', 'Kop B'],
    ['\n      Hoofdstuk 2: De wil\n    ', 'De wil'],
  ] as const)
    for (const [voor, van, in_] of [
      ['', 'h2:last-of-type', ''],
      ['<p id="p"><a id="x"></a></p>', '#p', ''],
      ['<a id="x"></a>', '#x', ''],
      ['<a id="x"></a>', '#x', '<a id="y"></a>'],
      ['', 'h2:last-of-type', '<a id="y"></a>'],
    ] as const) {
      const html = `${voor}<h2 data-titel="${titel}">${in_}${kop}</h2>${na}`;
      assert.equal(proef(html, van).kop, titel, html);
    }
  // A title page: nothing after the heading, so the opening words are shorter than the offset.
  const los = '<h2 id="h" data-titel="De wil">\n          Hoofdstuk 2: De wil</h2>';
  assert.equal(proef(los, '#h', '#h').kop, 'De wil');
});

test('andere woorden vóór de kop, ook dezelfde: de bladwijzer blijft onder de vorige kop', () => {
  assert.equal(proef('<p id="p">Kop B, zei men.</p><h2>Kop B</h2><p>Wie.</p>', '#p').kop, 'Kop A');
  assert.equal(proef('<h2 id="h">Slot<br/>Kop B</h2><p>Wie leest.</p>', '#h').kop, 'Kop A');
});

test('"Inleiding" en "I" in één div die op de pagina past: onder "Inleiding"', () => {
  const html =
    '<div id="d"><h2>Inleiding</h2><p>Wie leest.</p><h2>I</h2><p>Dan het vervolg.</p></div>';
  assert.equal(proef(html, '#d', '#d').kop, 'Inleiding');
  // Also when "Inleiding" is not a heading, and the first one in the contents is "I".
  const los = '<div id="d"><p>Inleiding.</p><h2>I</h2><p>Dan het vervolg.</p></div>';
  assert.equal(proef(los, '#d', '#d').kop, 'Kop A');
});

test('midden in een alinea telt een kop verderop in diezelfde tekst niet mee', () => {
  const lang = 'Wie leest, schuift steeds een stukje op. ';
  // Behind a page number's anchor, with and without white space after it.
  for (const wit of ['', ' \n']) {
    const alinea = `<p data-titel="Inleiding">${lang}<a id="x"></a>${wit}Dan 3. Inleiding.</p>`;
    assert.equal(proef(`${alinea}<p>Wie.</p>`, '#x').kop, 'Kop A', alinea);
  }
  const tekst = (van: number, kop: number) =>
    groepeerOpPlek(
      [{ id: 'b', sectie_idx: 1, cfi: `epubcfi(/6/4!/4/4/1:${van})`, fragment: 'schuift steeds' }],
      eigenInhoud([
        { titel: 'Kop A', cfi: 'epubcfi(/6/4!/4,/2/1:0,/2/1:5)', kinderen: [] },
        { titel: 'Los', cfi: `epubcfi(/6/4!/4/4,/1:${kop},/1:${kop + 3})`, kinderen: [] },
      ]),
    )[0]!.label;
  assert.equal(tekst(0, 13), 'Los');
  assert.equal(tekst(400, 413), 'Kop A');
  assert.equal(tekst(1, 13), 'Kop A');
  // A page that opens with the paragraph, and the heading far down in it.
  assert.equal(tekst(0, 800), 'Kop A');
});

test('geen tekst om naar te wijzen: het begin van de pagina blijft de plek', () => {
  const plaat = '<p id="p"><img src="x.png"/></p><h2>Kop B</h2><p>Wie leest.</p>';
  assert.deepEqual(proef(plaat, '#p'), { kop: 'Kop A', tekst: null });
  // Only the anchor fits on the page; the text is on the next one.
  const leeg = '<p id="p"><a id="x"></a></p><h2>Kop B</h2><p>Wie leest.</p>';
  assert.deepEqual(proef(leeg, '#p', '#x'), { kop: 'Kop A', tekst: null });
  // Nothing in view: foliate gives the body.
  assert.equal(proef(leeg, 'body', 'body').tekst, null);
});

test('een pagina die midden in een alinea begint of eindigt', () => {
  const { document: doc } = new JSDOM('<p>Een zin. </p><h2>Kop B</h2>').window;
  const [zin, kop] = [doc.querySelector('p')!.firstChild!, doc.querySelector('h2')!.firstChild!];
  const plek = (van: number, tot: Node, eind: number) => {
    const pagina = doc.createRange();
    pagina.setStart(zin, van);
    pagina.setEnd(tot, eind);
    const range = eersteTekst(pagina, opPagina);
    return range && [range.startContainer, range.startOffset];
  };
  assert.deepEqual(plek(4, kop, 5), [zin, 4]);
  // Only the space is left of the sentence: the page opens with the heading.
  assert.deepEqual(plek(8, kop, 5), [kop, 0]);
  assert.equal(plek(8, kop, 0), null);
});
