// LZ-24: a footnote as plain text. Paragraphs per block, whitespace folded, links only when they
// stay inside the book and do not lead back to the reference, nothing executable or hidden.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nootAlineas, nootTekst, type NootKnoop } from '../src/lib/lezer/voetnoot.ts';

const t = (tekst: string): NootKnoop => ({ nodeType: 3, nodeValue: tekst, childNodes: [] });
const el = (
  localName: string,
  attrs: Record<string, string> = {},
  ...kinderen: (NootKnoop | string)[]
): NootKnoop => ({
  nodeType: 1,
  nodeValue: null,
  localName,
  childNodes: kinderen.map((k) => (typeof k === 'string' ? t(k) : k)),
  getAttribute: (naam) => attrs[naam] ?? null,
  getAttributeNS: (_ns, naam) => attrs[`epub:${naam}`] ?? null,
});
const frag = (...kinderen: NootKnoop[]): NootKnoop => ({
  nodeType: 11,
  nodeValue: null,
  childNodes: kinderen,
});

const opties = {
  intern: (href: string) =>
    /^[a-z]+:/i.test(href) ? null : `OEBPS/${href.replace(/^#/, 'h2.xhtml#')}`,
  isTerug: (href: string) => href === 'OEBPS/h1.xhtml#ref1',
};

test('een EPUB3-noot: alinea per blok, witruimte gevouwen', () => {
  const noot = el(
    'aside',
    { 'epub:type': 'footnote' },
    el('p', {}, '  Eerste   regel\n van de ', el('em', {}, 'noot'), '. '),
    el('p', {}, 'Tweede alinea.'),
  );
  assert.deepEqual(nootAlineas(noot, opties), [
    [{ tekst: 'Eerste regel van de noot.' }],
    [{ tekst: 'Tweede alinea.' }],
  ]);
});

test('een klassieke noot: het nummer linkt terug en wordt gewone tekst', () => {
  const noot = el('p', { id: 'n1' }, el('a', { href: 'h1.xhtml#ref1' }, '1'), ' Een noot.');
  assert.deepEqual(nootAlineas(noot, opties), [[{ tekst: '1 Een noot.' }]]);
});

test('een backlink volgens epub:type of role blijft tekst, ook naar een andere plek', () => {
  const noot = frag(
    el(
      'p',
      {},
      'Noot ',
      el('a', { href: 'h3.xhtml#x', 'epub:type': 'backlink' }, '↩'),
      ' ',
      el('a', { href: 'h3.xhtml#y', role: 'doc-backlink' }, 'terug'),
    ),
  );
  assert.deepEqual(nootAlineas(noot, opties), [[{ tekst: 'Noot ↩ terug' }]]);
});

test('een interne link blijft een link, een externe en een javascript-link worden tekst', () => {
  const noot = el(
    'p',
    {},
    'Zie ',
    el('a', { href: 'h3.xhtml#elders' }, 'hoofdstuk ', el('b', {}, 'drie')),
    ', ',
    el('a', { href: 'https://example.org/' }, 'een site'),
    ' en ',
    el('a', { href: 'javascript:alert(1)' }, 'dit'),
    '.',
  );
  assert.deepEqual(nootAlineas(noot, opties), [
    [
      { tekst: 'Zie ' },
      { tekst: 'hoofdstuk drie', href: 'OEBPS/h3.xhtml#elders' },
      { tekst: ', een site en dit.' },
    ],
  ]);
});

test('script, style en lege alinea’s vallen weg; br breekt; een plaatje telt met zijn alt', () => {
  const noot = el(
    'div',
    {},
    el('script', {}, 'top.__geraakt = 1'),
    el('style', {}, 'p { color: red }'),
    el('p', {}, '   '),
    el('p', {}, 'Regel een', el('br'), 'regel twee ', el('img', { alt: '[figuur]' })),
  );
  assert.deepEqual(nootAlineas(noot, opties), [
    [{ tekst: 'Regel een' }],
    [{ tekst: 'regel twee [figuur]' }],
  ]);
});

test('nootTekst geeft de alinea’s als regels', () => {
  const noot = frag(el('p', {}, 'A ', el('a', { href: '#b' }, 'b')), el('p', {}, 'C'));
  assert.equal(nootTekst(nootAlineas(noot, opties)), 'A b\nC');
});
