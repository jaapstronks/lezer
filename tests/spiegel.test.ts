// LZ-7: what the reader shows offline. Page data, the local copy (newer seq wins, tombstones
// remove) and the queued writes on top, and the memory store keeps the newest row per id.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Annotatie } from '../src/lib/klant.ts';
import {
  bouw,
  geheugenOpslag,
  naarSpiegel,
  type SpiegelAnnotatie,
  type SpiegelBericht,
} from '../src/lib/offline/spiegel.ts';
import type { Actie } from '../src/lib/offline/wachtrij.ts';

const BOEK = '11111111-1111-4111-8111-111111111111';
const ANDER = '22222222-2222-4222-8222-222222222222';
const T = '2026-12-01T08:00:00.000Z';

const rij = (id: string, seq: number, extra: Partial<SpiegelAnnotatie> = {}): SpiegelAnnotatie => ({
  id,
  boek_id: BOEK,
  sectie_idx: 1,
  cfi: `epubcfi(/6/4!/4/2/1:${seq})`,
  citaat: { exact: `citaat ${id}`, voor: '', na: '' },
  kleur: 'geel',
  noot: null,
  auteur: 'jaap',
  gemaakt_op: T,
  bijgewerkt_op: T,
  verwijderd_op: null,
  seq,
  ...extra,
});

const bericht = (id: string, annotatie: string, seq: number, extra: Partial<SpiegelBericht> = {}) =>
  ({
    id,
    annotatie_id: annotatie,
    soort: 'reactie',
    auteur: 'jaap',
    tekst: `bericht ${id}`,
    volgnr: seq,
    gemaakt_op: T,
    bijgewerkt_op: T,
    verwijderd_op: null,
    seq,
    ...extra,
  }) as SpiegelBericht;

/** Page data as the server renders it: with thread and open_vraag. */
const pagina = (a: SpiegelAnnotatie, berichten: SpiegelBericht[] = []) =>
  ({ ...a, berichten, open_vraag: false }) as unknown as Annotatie;

test('a newer row in the local copy overrules the page data; an older one does not', () => {
  const getoond = bouw(
    [pagina(rij('a', 5, { kleur: 'geel' })), pagina(rij('b', 9, { kleur: 'blauw' }))],
    {
      annotaties: [rij('a', 7, { kleur: 'groen' }), rij('b', 3, { kleur: 'roze' })],
      berichten: [],
    },
    [],
    BOEK,
  );
  assert.deepEqual(
    getoond.map((a) => [a.id, a.kleur]),
    [
      ['a', 'groen'],
      ['b', 'blauw'],
    ],
  );
});

test('a tombstone removes the annotation; other books stay out', () => {
  const getoond = bouw(
    [pagina(rij('a', 5)), pagina(rij('b', 6))],
    {
      annotaties: [rij('a', 8, { verwijderd_op: T }), rij('c', 2, { boek_id: ANDER })],
      berichten: [],
    },
    [],
    BOEK,
  );
  assert.deepEqual(
    getoond.map((a) => a.id),
    ['b'],
  );
});

test('the thread merges both sources, drops deleted messages and computes open_vraag', () => {
  const getoond = bouw(
    [pagina(rij('a', 5), [bericht('m1', 'a', 6, { soort: 'vraag' })])],
    {
      annotaties: [],
      berichten: [
        bericht('m2', 'a', 8, { soort: 'antwoord', auteur: 'agent:claude' }),
        bericht('m3', 'a', 9, { verwijderd_op: T }),
        bericht('m4', 'a', 10, { soort: 'vraag' }),
      ],
    },
    [],
    BOEK,
  );
  assert.deepEqual(
    getoond[0]!.berichten.map((b) => b.id),
    ['m1', 'm2', 'm4'],
  );
  assert.equal(getoond[0]!.open_vraag, true);
});

test('two questions offline: an answer to the first keeps open_vraag (LZ-15)', () => {
  const getoond = bouw(
    [
      pagina(rij('a', 5), [
        bericht('v1', 'a', 6, { soort: 'vraag' }),
        bericht('v2', 'a', 7, { soort: 'vraag' }),
      ]),
    ],
    {
      annotaties: [],
      berichten: [bericht('a1', 'a', 8, { soort: 'antwoord', vraag_id: 'v1' })],
    },
    [],
    BOEK,
  );
  assert.equal(getoond[0]!.open_vraag, true);
});

test('queued writes show at once: new mark, change, reaction, delete', () => {
  const acties: Actie[] = [
    {
      soort: 'maak',
      id: 'nieuw',
      boek: BOEK,
      sectie: 2,
      citaat: { exact: 'offline gemarkeerd' },
      cfi: 'epubcfi(/6/6!/4/2/1:0)',
      kleur: 'geel',
      bijgewerkt_op: T,
    },
    { soort: 'wijzig', id: 'a', noot: 'offline noot', bijgewerkt_op: T },
    { soort: 'bericht', id: 'm9', annotatie_id: 'nieuw', tekst: 'eerste', bijgewerkt_op: T },
    // LZ-6: a question asked offline waits like a reaction and shows as a question.
    {
      soort: 'bericht',
      id: 'm10',
      annotatie_id: 'nieuw',
      tekst: 'waarom?',
      vraag: true,
      bijgewerkt_op: T,
    },
    { soort: 'verwijder', id: 'b', bijgewerkt_op: T },
    { soort: 'positie', boek: BOEK, cfi: 'x', fractie: 0.3, bijgewerkt_op: T },
  ];
  const getoond = bouw(
    [pagina(rij('a', 5)), pagina(rij('b', 6))],
    { annotaties: [], berichten: [] },
    acties,
    BOEK,
  );
  assert.deepEqual(
    getoond.map((a) => [a.id, a.noot, !!a.wacht]),
    [
      ['a', 'offline noot', true],
      ['nieuw', null, true],
    ],
  );
  const nieuw = getoond.find((a) => a.id === 'nieuw')!;
  assert.equal(nieuw.citaat.exact, 'offline gemarkeerd');
  assert.equal(nieuw.sectie_idx, 2);
  assert.deepEqual(
    nieuw.berichten.map((b) => [b.tekst, b.soort, b.auteur]),
    [
      ['eerste', 'reactie', 'jaap'],
      ['waarom?', 'vraag', 'jaap'],
    ],
  );
  assert.equal(nieuw.open_vraag, true);
});

test('a queued mark on a place Jaap already marked is not drawn twice', () => {
  const al = rij('a', 5);
  const getoond = bouw(
    [pagina(al)],
    { annotaties: [], berichten: [] },
    [
      {
        soort: 'maak',
        id: 'dubbel',
        boek: BOEK,
        sectie: 1,
        citaat: { exact: 'x' },
        cfi: al.cfi,
        kleur: 'geel',
        bijgewerkt_op: T,
      },
    ],
    BOEK,
  );
  assert.deepEqual(
    getoond.map((a) => a.id),
    ['a'],
  );
});

test('the memory store keeps the newest row per id and splits an API annotation', async () => {
  const o = geheugenOpslag();
  await o.bewaar({ annotaties: [rij('a', 9, { kleur: 'groen' })] });
  await o.bewaar({ annotaties: [rij('a', 4, { kleur: 'roze' })], seq: 9 });
  assert.equal((await o.spiegelVan(BOEK)).annotaties[0]!.kleur, 'groen');
  assert.equal(await o.seq(), 9);

  const { annotatie, berichten } = naarSpiegel({
    ...rij('b', 12),
    berichten: [bericht('m', 'b', 13)],
    open_vraag: false,
  });
  assert.equal('berichten' in annotatie, false);
  assert.equal('open_vraag' in annotatie, false);
  assert.equal(berichten.length, 1);
  await o.bewaar({ annotaties: [annotatie], berichten });
  assert.equal((await o.spiegelVan(BOEK)).berichten.length, 1);
  await o.bewaar({ reset: true, seq: 0 });
  assert.deepEqual(await o.spiegelVan(BOEK), { annotaties: [], berichten: [], bladwijzers: [] });
});
