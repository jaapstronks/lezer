// LZ-44: links into the reader. A mark's link opens the book on it with the note (`?annotatie=`),
// a place's link the start of a page (`?cfi=`); the server puts the first in what agents get,
// with LEZER_PUBLIEKE_URL over the request's origin. A link to a Dash document is named "Dash",
// decided by the URL alone.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { annotatieLink, isDashDocument, plekLink, zetDashHost } from '../src/lib/links.ts';
import { markdown, type Blok, type Inline } from '../src/lib/markdown.ts';
import { metLink, publiekeBasis } from '../src/lib/server/links.ts';
import type { Annotatie } from '../src/lib/klant.ts';
import { tekstAnnotaties, tekstMarkering } from '../src/lib/weergave.ts';

const BOEK = '0b6f4e0c-6a43-4f0e-9d0e-2f6f7c1a1b2c';
const ID = '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b';

test('a mark and a place get a stable address, with or without a slash on the base', () => {
  assert.equal(
    annotatieLink('https://lezer.example', BOEK, ID),
    `https://lezer.example/boek/${BOEK}?annotatie=${ID}`,
  );
  assert.equal(
    annotatieLink('https://lezer.example/', BOEK, ID),
    `https://lezer.example/boek/${BOEK}?annotatie=${ID}`,
  );
  const cfi = 'epubcfi(/6/4!/4/2/1:0)';
  const plek = plekLink('https://lezer.example', BOEK, cfi);
  // The CFI survives the address: what the reader reads back is the same CFI.
  assert.equal(new URL(plek).searchParams.get('cfi'), cfi);
  assert.equal(new URL(plek).pathname, `/boek/${BOEK}`);
});

test('the server links to LEZER_PUBLIEKE_URL, else the origin of the request (ORIGIN)', () => {
  const loopback = new URL('http://127.0.0.1:8803/api/annotaties');
  assert.equal(publiekeBasis(loopback, {}), 'http://127.0.0.1:8803');
  assert.equal(
    publiekeBasis(loopback, { LEZER_PUBLIEKE_URL: 'https://lezer.example/' }),
    'https://lezer.example',
  );
  const a = metLink({ id: ID, boek_id: BOEK, kleur: 'geel' }, new URL('https://lezer.test/x'), {});
  assert.deepEqual(a, {
    id: ID,
    boek_id: BOEK,
    kleur: 'geel',
    link: `https://lezer.test/boek/${BOEK}?annotatie=${ID}`,
  });
});

test('without a Dash host in the settings no link is a Dash document', () => {
  zetDashHost(null);
  assert.equal(isDashDocument(new URL('https://dash.example:8788/open/document/lezer-x')), false);
});

test('a Dash document is recognised on scheme, host and path, nothing else', () => {
  zetDashHost('dash.example:8788');
  const ja = (href: string) => isDashDocument(new URL(href));
  assert.equal(ja('https://dash.example:8788/open/document/lezer-x'), true);
  assert.equal(ja('http://dash.example:8788/open/document/lezer-x'), false);
  assert.equal(ja('https://dash.example/open/document/lezer-x'), false);
  assert.equal(ja('https://dash.example:8788/open/todo/12'), false);
  assert.equal(ja('https://dash.example:8788/open/document/'), false);
  assert.equal(ja('https://elders.example:8788/open/document/lezer-x'), false);
  // Look-alike: the real host as a subdomain of another.
  assert.equal(ja('https://dash.example.evil.example:8788/open/document/x'), false);
});

const hosts = (bron: string) => {
  const uit: (string | null)[] = [];
  const inl = (k: Inline) => {
    if (k.soort === 'link') uit.push(k.host);
    if ('inhoud' in k) k.inhoud.forEach(inl);
  };
  const blk = (b: Blok) => {
    if (b.soort === 'alinea' || b.soort === 'kop') b.inhoud.forEach(inl);
    else if (b.soort === 'citaat') b.blokken.forEach(blk);
    else if (b.soort === 'lijst') b.items.flat().forEach(blk);
  };
  markdown(bron).forEach(blk);
  return uit;
};

test('a link to a Dash document says "Dash"; the text cannot claim it', () => {
  zetDashHost('dash.example:8788');
  const dash = 'https://dash.example:8788/open/document/lezer-analyse';
  assert.deepEqual(hosts(`[Analyse aforisme 5](${dash})`), ['Dash']);
  assert.deepEqual(hosts(`Zie ${dash}`), [null]);
  // Text that says Dash, a URL elsewhere: the host of the URL.
  assert.deepEqual(hosts('[Dash-document](https://elders.example/open/document/x)'), [
    'elders.example',
  ]);
  // Another page on the Dash server is not a document: its own host.
  assert.deepEqual(hosts('[taak](https://dash.example:8788/open/todo/3)'), ['dash.example:8788']);
});

test('markeer and annotaties print the link an agent puts in a note or a document', () => {
  const a: Annotatie = {
    id: ID,
    boek_id: BOEK,
    sectie_idx: 2,
    cfi: 'epubcfi(/6/4!/4/2/1:0)',
    citaat: { exact: 'zijn', voor: 'het ', na: ' is' },
    kleur: 'geel',
    noot: null,
    auteur: 'agent:claude',
    gemaakt_op: '2026-12-02T12:00:00.000Z',
    bijgewerkt_op: '2026-12-02T12:00:00.000Z',
    berichten: [],
    open_vraag: false,
    link: `https://lezer.example/boek/${BOEK}?annotatie=${ID}`,
  };
  const regel = `  link: https://lezer.example/boek/${BOEK}?annotatie=${ID}`;
  assert.ok(tekstMarkering(a, true).split('\n').includes(regel));
  assert.ok(tekstAnnotaties([a]).split('\n').includes(regel));
  // An older server without the field: no empty line.
  const { link: _weg, ...zonder } = a;
  assert.ok(!tekstMarkering(zonder, true).includes('link:'));
});
