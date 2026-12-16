// LZ-9: depth and element count of an untrusted document, measured with the parsers jsdom uses
// before jsdom builds its tree. The same tree shape as jsdom's, stopped early, in linear time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { meetOpmaak, type Meting } from '../src/lib/server/nesting.ts';

const venster = new JSDOM('').window;
const RUIM = { diepte: 1_000_000, elementenMarge: 10_000 };
const STRAK = { diepte: 256, elementenMarge: 10_000 };
const XHTML = 'application/xhtml+xml';
const HTML = 'text/html';
const NS = 'xmlns="http://www.w3.org/1999/xhtml"';

const diep = (n: number, binnen = 'x') => `${'<div>'.repeat(n)}${binnen}${'</div>'.repeat(n)}`;

/** Depth of the tree jsdom builds (root element = 1), walked without recursion. */
function jsdomDiepte(bron: string, type: DOMParserSupportedType): number {
  const doc = new venster.DOMParser().parseFromString(bron, type);
  let diepste = 0;
  const open: [Element, number][] = [[doc.documentElement, 1]];
  while (open.length) {
    const [el, d] = open.pop()!;
    diepste = Math.max(diepste, d);
    for (const kind of Array.from(el.children)) open.push([kind, d + 1]);
    if (el.localName === 'template' && 'content' in el)
      for (const kind of Array.from((el as HTMLTemplateElement).content.children))
        open.push([kind, d + 1]);
  }
  return diepste;
}

const diepte = (m: Meting) => {
  assert.equal(m.te, null, `expected no limit hit, got ${JSON.stringify(m)}`);
  return (m as { diepte: number }).diepte;
};

test('the measured depth is the depth of the tree jsdom builds', () => {
  const gevallen: [string, DOMParserSupportedType][] = [
    [
      `<?xml version="1.0"?><html ${NS}><head><title>T</title></head><body><section><p>Een <em>zin <strong>met</strong></em> nadruk.</p></section></body></html>`,
      XHTML,
    ],
    [
      `<package xmlns="http://www.idpf.org/2007/opf"><metadata><title>x</title></metadata></package>`,
      'application/xml',
    ],
    [`<html ${NS}><body>${diep(100)}</body></html>`, XHTML],
    // Sloppy HTML: implied html/head/body, <p> and <li> closing their predecessor, stray end tags.
    [`<p>een<p>twee<ul><li>a<li>b</ul></b></div><table><tr><td>c<td>d</table>`, HTML],
    // Formatting rebuilt after a foreign end tag, and the adoption agency.
    [`<p><b><i>vet</p><p>weer vet</p><b><div>blok</b>na`, HTML],
    [`<template><div><div><span>in de template</span></div></div></template>`, HTML],
  ];
  for (const [bron, type] of gevallen)
    assert.equal(diepte(meetOpmaak(bron, type, RUIM)), jsdomDiepte(bron, type), bron.slice(0, 60));
});

test('XML deeper than the limit stops just past it, at once', () => {
  const start = performance.now();
  assert.deepEqual(meetOpmaak(`<html ${NS}><body>${diep(20_000)}</body></html>`, XHTML, STRAK), {
    te: 'diep',
    diepte: 257,
  });
  assert.ok(performance.now() - start < 200);
  assert.equal(diepte(meetOpmaak(`<r>${diep(255)}</r>`, XHTML, STRAK)), 256);
});

test('XML is measured up to its first error, where jsdom stops too', () => {
  // jsdom gives a parsererror here in a millisecond: the depth after the error is never built.
  assert.equal(
    diepte(meetOpmaak(`<html ${NS}><body><a></b>${diep(20_000)}</body></html>`, XHTML, STRAK)),
    3,
  );
  assert.equal(
    diepte(meetOpmaak(`<html ${NS}><body>&nbsp;${diep(20_000)}</body></html>`, XHTML, STRAK)),
    2,
  );
  // But unclosed <p>s are built until the error at the end: 4,000 cost jsdom 1.6 s.
  assert.equal(
    meetOpmaak(`<html ${NS}><body>${'<p>a'.repeat(4_000)}</body></html>`, XHTML, STRAK).te,
    'diep',
  );
});

test('an entity the doctype declares does not stop the XML measurement early', () => {
  // jsdom adds such entities and parses on; stopping at &eigen; would let the depth through.
  const bron = `<!DOCTYPE html [<!ENTITY eigen "x">]><html ${NS}><body>&eigen;${diep(20_000)}</body></html>`;
  assert.equal(meetOpmaak(bron, XHTML, STRAK).te, 'diep');
});

test('sloppy HTML that a browser reads flat is not a false alarm', () => {
  // Thousands of unclosed or stray tags, which a tag counter would see as thousands deep.
  const gevallen = [
    '<p>alinea '.repeat(5_000),
    `<ul>${'<li>punt '.repeat(5_000)}</ul>`,
    // The parser keeps at most three identical formatting elements to rebuild (Noah's Ark).
    '<p><i>cursief</p>'.repeat(5_000),
    `<div>${'</b></span>'.repeat(5_000)}x</div>`,
  ];
  for (const bron of gevallen) {
    const gemeten = diepte(meetOpmaak(bron, HTML, STRAK));
    assert.equal(gemeten, jsdomDiepte(bron, HTML), bron.slice(0, 30));
    assert.ok(gemeten < 10, `${bron.slice(0, 30)}: ${gemeten}`);
  }
});

test('HTML that nests through the tree builder, not through its tags, is caught', () => {
  const gevallen = {
    // A tag counter sees these as flat; the HTML parser nests them thousands deep.
    adoptie: '<b><div></b>'.repeat(3_000),
    tabelscope: '<div><table><td></div>'.repeat(3_000),
    herbouw: Array.from({ length: 3_000 }, (_, i) => `<div><b x="${i}"></div>`).join(''),
    template: `<template>${'<div>'.repeat(3_000)}</template>`,
  };
  for (const [naam, bron] of Object.entries(gevallen)) {
    const start = performance.now();
    assert.equal(meetOpmaak(bron, HTML, STRAK).te, 'diep', naam);
    assert.ok(
      performance.now() - start < 500,
      `${naam} took ${Math.round(performance.now() - start)} ms`,
    );
  }
});

test('HTML that rebuilds formatting at every step under the depth limit hits the element limit', () => {
  // 200 distinct formatting elements stay active; every text node rebuilds all of them.
  const actief = Array.from({ length: 200 }, (_, i) => `<div><b x="${i}"></div>`).join('');
  const bron = `${actief}${'<div>x</div>'.repeat(5_000)}`;
  const start = performance.now();
  const meting = meetOpmaak(bron, HTML, STRAK);
  assert.equal(meting.te, 'veel');
  assert.ok(performance.now() - start < 1_000);
});

test('a large ordinary document is measured in linear time', () => {
  const alinea = `<p>${'lorem <em>ipsum</em> dolor sit amet '.repeat(20)}</p>\n`;
  const bron = `<html ${NS}><body>${alinea.repeat(Math.floor((8 * 1024 * 1024) / alinea.length))}</body></html>`;
  for (const type of [XHTML, HTML] as const) {
    const start = performance.now();
    assert.equal(diepte(meetOpmaak(bron, type, STRAK)), 4);
    const ms = performance.now() - start;
    assert.ok(ms < 5_000, `${type}: 8 MB took ${Math.round(ms)} ms`);
  }
});
