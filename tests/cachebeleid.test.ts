// LZ-7: what the service worker may answer from its cache. /koppel, /health and the API (except
// the EPUB bytes of a book) never; pages and books only network first; and nothing but a plain
// 200 of this origin is stored, so a 401 or the redirect to /koppel is never kept.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beleid, magBewaren, verversPaginas, wisBoeken } from '../src/lib/offline/cachebeleid.ts';

const ORIGIN = 'https://lezer.example';
const BOEK = '11111111-1111-4111-8111-111111111111';
const SCHIL = new Set(['/_app/immutable/entry/app.abc.js', '/offline.html', '/icoon-180.png']);

const voor = (pad: string, modus = 'cors', methode = 'GET', origin = ORIGIN) =>
  beleid(methode, new URL(pad, origin), modus, ORIGIN, SCHIL);

test('the library and a book page: network first, a stored copy only without network', () => {
  assert.equal(voor('/', 'navigate'), 'pagina');
  assert.equal(voor(`/boek/${BOEK}`, 'navigate'), 'pagina');
});

test('a book page with only a jump (?annotatie=, ?cfi=) is a stored page, keyed by its path', () => {
  const ANNOTATIE = '22222222-2222-4222-8222-222222222222';
  assert.equal(voor(`/boek/${BOEK}?annotatie=${ANNOTATIE}`, 'navigate'), 'pagina');
  assert.equal(
    voor(`/boek/${BOEK}?cfi=${encodeURIComponent('epubcfi(/6/4!/4/2)')}`, 'navigate'),
    'pagina',
  );
  // LZ-34: a hit from the library search.
  assert.equal(voor(`/boek/${BOEK}?sectie=4&zoek=tweede%20lezing`, 'navigate'), 'pagina');
  assert.equal(
    voor(`/boek/${BOEK}?sectie=4&zoek=tweede%20lezing&treffer=2300-2306`, 'navigate'),
    'pagina',
  );
  for (const pad of [
    `/boek/${BOEK}?sectie=-1&zoek=x`,
    `/boek/${BOEK}?sectie=4&zoek=${'a'.repeat(201)}`,
    `/boek/${BOEK}?sectie=4&zoek=x&treffer=geciteerde-tekst`,
    `/boek/${BOEK}?annotatie=geen-uuid`,
    `/boek/${BOEK}?annotatie=${ANNOTATIE}&x=1`,
    `/boek/${BOEK}?cfi=javascript:1`,
    `/?annotatie=${ANNOTATIE}`,
    `/koppel?terug=/boek/${BOEK}`,
  ])
    assert.equal(voor(pad, 'navigate'), 'navigatie', pad);
});

test('/koppel and every other page are never served from the cache', () => {
  for (const pad of ['/koppel', '/apparaten', '/health', `/boek/${BOEK}/x`, '/boek/niet-een-id'])
    assert.equal(voor(pad, 'navigate'), 'navigatie', pad);
  assert.equal(voor('/?x=1', 'navigate'), 'navigatie', 'a page with a query is not stored');
});

test('the API is never cached, except the EPUB bytes of a book', () => {
  for (const pad of [
    '/api/sync?sinds=0',
    '/api/boeken',
    `/api/boeken/${BOEK}`,
    `/api/boeken/${BOEK}/annotaties`,
    '/api/apparaten',
    '/api/koppel',
    '/api/wie',
    // The live channel (LZ-8) is an event stream that never ends: never through the cache.
    '/api/live',
    `/boek/${BOEK}/__data.json`,
    '/__data.json',
  ])
    assert.equal(voor(pad), 'netwerk', pad);
  assert.equal(voor(`/api/boeken/${BOEK}/bestand`), 'boek');
  assert.equal(voor(`/api/boeken/${BOEK}/bestand?x=1`), 'netwerk');
});

test('writes and other origins pass through; the built files come from the shell cache', () => {
  assert.equal(voor('/api/annotaties', 'cors', 'POST'), 'netwerk');
  assert.equal(voor('/api/live/open', 'cors', 'POST'), 'netwerk');
  assert.equal(voor(`/boek/${BOEK}`, 'navigate', 'POST'), 'netwerk');
  assert.equal(voor('/', 'navigate', 'GET', 'https://elders.test'), 'netwerk');
  assert.equal(voor('/_app/immutable/entry/app.abc.js'), 'schil');
  assert.equal(voor('/offline.html'), 'schil');
  assert.equal(voor('/_app/immutable/entry/onbekend.js'), 'netwerk');
});

test('only a plain 200 of this origin is stored: no 401, no redirect, no error', () => {
  const antwoord = (status: number, type: ResponseType = 'basic', redirected = false) =>
    ({ status, type, redirected }) as Response;
  assert.equal(magBewaren(antwoord(200)), true);
  assert.equal(magBewaren(antwoord(401)), false);
  assert.equal(magBewaren(antwoord(404)), false);
  assert.equal(magBewaren(antwoord(500)), false);
  assert.equal(magBewaren(antwoord(0, 'opaqueredirect')), false, 'the 303 to /koppel');
  assert.equal(magBewaren(antwoord(200, 'basic', true)), false, 'a followed redirect');
  assert.equal(magBewaren(antwoord(200, 'opaque')), false);
});

test('a new build renders the stored pages anew and drops what the server no longer gives', async () => {
  const pagina = (tekst: string) => new Response(tekst, { status: 200 });
  const weg = `/boek/${BOEK.replace(/1/g, '2')}`;
  const zonderNet = `/boek/${BOEK.replace(/1/g, '3')}`;
  const bestand = `/api/boeken/${BOEK}/bestand`;
  const opslag = new Map<string, Response>(
    ['/', `/boek/${BOEK}`, weg, zonderNet, bestand].map((pad) => [pad, pagina(`oud ${pad}`)]),
  );
  const gehaald: string[] = [];
  await verversPaginas(
    {
      keys: async () => [...opslag.keys()].map((pad) => ({ url: ORIGIN + pad })),
      put: async (sleutel, antwoord) => void opslag.set(sleutel, antwoord),
      delete: async (sleutel) => opslag.delete(sleutel),
    },
    async (pad) => {
      gehaald.push(pad);
      if (pad === zonderNet) throw new TypeError('no connection');
      // Unpaired or deleted: the server answers, but not with the page.
      if (pad === weg) return new Response(null, { status: 404 });
      const antwoord = pagina(`nieuw ${pad}`);
      Object.defineProperty(antwoord, 'type', { value: 'basic' });
      return antwoord;
    },
  );
  assert.deepEqual(gehaald, ['/', `/boek/${BOEK}`, weg, zonderNet], 'the EPUB is not fetched');
  assert.equal(await opslag.get('/')!.text(), 'nieuw /');
  assert.equal(await opslag.get(`/boek/${BOEK}`)!.text(), `nieuw /boek/${BOEK}`);
  assert.equal(opslag.has(weg), false, 'refused by the server: dropped');
  assert.equal(await opslag.get(zonderNet)!.text(), `oud ${zonderNet}`, 'no connection: kept');
  assert.equal(await opslag.get(bestand)!.text(), `oud ${bestand}`, 'books stay');
});

test('a deleted book leaves the cache and the stored library is fetched again (LZ-79)', async () => {
  const ander = BOEK.replace(/1/g, '2');
  const paden = [
    '/',
    `/boek/${BOEK}`,
    `/api/boeken/${BOEK}/bestand`,
    `/boek/${ander}`,
    `/api/boeken/${ander}/bestand`,
  ];
  const maak = () => {
    const opslag = new Map<string, Response>(paden.map((pad) => [pad, new Response('oud')]));
    return {
      opslag,
      cache: {
        keys: async () => [...opslag.keys()].map((pad) => ({ url: ORIGIN + pad })),
        put: async (sleutel: string, antwoord: Response) => void opslag.set(sleutel, antwoord),
        delete: async (sleutel: string) => opslag.delete(sleutel),
      },
    };
  };
  const haal = async () => {
    const antwoord = new Response('nieuw');
    Object.defineProperty(antwoord, 'type', { value: 'basic' });
    return antwoord;
  };
  const over = ['/', `/boek/${ander}`, `/api/boeken/${ander}/bestand`];

  const met = maak();
  await wisBoeken(met.cache, [BOEK], haal);
  assert.deepEqual([...met.opslag.keys()].sort(), [...over].sort(), 'other books stay');
  assert.equal(await met.opslag.get('/')!.text(), 'nieuw');

  const zonder = maak();
  await wisBoeken(zonder.cache, [BOEK], async () => {
    throw new TypeError('no connection');
  });
  assert.equal(zonder.opslag.has(`/boek/${BOEK}`), false);
  assert.equal(await zonder.opslag.get('/')!.text(), 'oud', 'no connection: kept');

  // A device that never stored the library does not start now.
  const kaal = maak();
  kaal.opslag.delete('/');
  await wisBoeken(kaal.cache, [BOEK], haal);
  assert.equal(kaal.opslag.has('/'), false);
});
