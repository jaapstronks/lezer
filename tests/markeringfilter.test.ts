// LZ-32: the filter of the tab Markeringen. The row offers Alle, the colours that occur and
// Jij/Agents, each only when it would show something else than Alle; a filter keeps the marks
// that pass it; a stale filter (its colour or author gone) falls back to Alle.
// LZ-64: a second filter on what hangs on a mark (a note, a question to an agent in the thread),
// combined with the first, with counts next to the other filter.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  erbijKeuzes,
  filterKeuzes,
  filterstand,
  geldend,
  heeft,
  past,
  type Filterbaar,
} from '../src/lib/lezer/navigatie.ts';

const VOLGORDE = ['geel', 'groen', 'blauw', 'roze', 'paars'];
const m = (kleur: string, auteur = 'jaap'): Filterbaar => ({ kleur, auteur });

test('the row: Alle, the colours in the palette order, then Jij and Agents, with counts', () => {
  const marks = [
    m('blauw', 'agent:filosofie'),
    m('blauw', 'agent:filosofie'),
    m('geel'),
    m('geel', 'agent:claude'),
  ];
  assert.deepEqual(filterKeuzes(marks, VOLGORDE), [
    { filter: 'alles', aantal: 4 },
    { filter: 'kleur:geel', aantal: 2, kleur: 'geel' },
    { filter: 'kleur:blauw', aantal: 2, kleur: 'blauw' },
    { filter: 'jij', aantal: 1 },
    { filter: 'agent', aantal: 3 },
  ]);
});

test('a dimension with one value is left out; nothing to choose gives no row', () => {
  assert.deepEqual(filterKeuzes([], VOLGORDE), []);
  assert.deepEqual(filterKeuzes([m('geel'), m('geel')], VOLGORDE), []);
  // One colour, two kinds of author: only Jij and Agents.
  assert.deepEqual(
    filterKeuzes([m('blauw'), m('blauw', 'agent:x')], VOLGORDE).map((k) => k.filter),
    ['alles', 'jij', 'agent'],
  );
  // Two colours, all Jaap's: only the colours.
  assert.deepEqual(
    filterKeuzes([m('roze'), m('geel')], VOLGORDE).map((k) => k.filter),
    ['alles', 'kleur:geel', 'kleur:roze'],
  );
});

test('a colour outside the palette comes after it, by name', () => {
  assert.deepEqual(
    filterKeuzes([m('zwart'), m('oranje'), m('paars')], VOLGORDE).map((k) => k.filter),
    ['alles', 'kleur:paars', 'kleur:oranje', 'kleur:zwart'],
  );
});

test('past: a filter keeps only its marks', () => {
  const marks = [m('geel'), m('blauw', 'agent:filosofie'), m('geel', 'agent:claude')];
  const welke = (f: Parameters<typeof past>[1]) => marks.filter((a) => past(a, f));
  assert.equal(welke('alles').length, 3);
  assert.deepEqual(welke('kleur:geel'), [marks[0], marks[2]]);
  assert.deepEqual(welke('kleur:blauw'), [marks[1]]);
  assert.deepEqual(welke('jij'), [marks[0]]);
  assert.deepEqual(welke('agent'), [marks[1], marks[2]]);
  assert.deepEqual(welke('kleur:roze'), []);
});

test('geldend: a filter that is no longer offered falls back to Alle', () => {
  const keuzes = filterKeuzes([m('geel'), m('blauw', 'agent:x')], VOLGORDE);
  assert.equal(geldend('kleur:blauw', keuzes), 'kleur:blauw');
  assert.equal(geldend('jij', keuzes), 'jij');
  assert.equal(geldend('kleur:roze', keuzes), 'alles');
  assert.equal(geldend('kleur:geel', filterKeuzes([m('geel')], VOLGORDE)), 'alles');
});

// LZ-64: a mark with a note, with a question in its thread, both, or neither.
const met = (
  kleur: string,
  {
    noot = null,
    soorten = [],
    auteur = 'jaap',
  }: { noot?: string | null; soorten?: string[]; auteur?: string } = {},
): Filterbaar => ({ kleur, auteur, noot, berichten: soorten.map((soort) => ({ soort })) });

test('heeft: a note that is only spaces is none; a question is a vraag in the thread', () => {
  assert.equal(heeft(met('geel', { noot: 'ja' }), 'noot'), true);
  assert.equal(heeft(met('geel', { noot: '  ' }), 'noot'), false);
  assert.equal(heeft(met('geel'), 'noot'), false);
  assert.equal(heeft(met('geel', { soorten: ['vraag', 'antwoord'] }), 'vraag'), true);
  // An agent's reaction or a failure is not a question of Jaap's.
  assert.equal(heeft(met('geel', { soorten: ['reactie', 'fout'] }), 'vraag'), false);
  assert.equal(heeft(met('geel'), 'alles'), true);
  // The marks of the first filter's tests have no note or thread.
  assert.equal(heeft(m('geel'), 'vraag'), false);
});

test('erbijKeuzes: Met noot and Met vraag only when some marks have it, not all', () => {
  assert.deepEqual(erbijKeuzes([]), []);
  assert.deepEqual(erbijKeuzes([met('geel'), met('geel')]), []);
  assert.deepEqual(
    erbijKeuzes([
      met('geel', { noot: 'a' }),
      met('geel', { noot: 'b', soorten: ['vraag'] }),
      met('blauw'),
    ]),
    [
      { erbij: 'alles', aantal: 3 },
      { erbij: 'noot', aantal: 2 },
      { erbij: 'vraag', aantal: 1 },
    ],
  );
  // Every mark has a note: Met noot would show the same as everything.
  assert.deepEqual(
    erbijKeuzes([met('geel', { noot: 'a', soorten: ['vraag'] }), met('geel', { noot: 'b' })]).map(
      (k) => k.erbij,
    ),
    ['alles', 'vraag'],
  );
});

const ZES = [
  met('geel', { noot: 'n1' }),
  met('geel', { soorten: ['vraag', 'antwoord'] }),
  met('geel', { auteur: 'agent:x', noot: 'van de agent', soorten: ['vraag'] }),
  met('blauw', { noot: 'n2' }),
  met('blauw'),
  met('blauw', { auteur: 'agent:x' }),
];

test('filterstand: the second filter alone and combined with a colour or who marked', () => {
  const vraag = filterstand(ZES, 'alles', 'vraag', VOLGORDE);
  assert.deepEqual(vraag.getoond, [ZES[1], ZES[2]]);
  const noot = filterstand(ZES, 'alles', 'noot', VOLGORDE);
  assert.deepEqual(noot.getoond, [ZES[0], ZES[2], ZES[3]]);
  assert.deepEqual(filterstand(ZES, 'kleur:blauw', 'noot', VOLGORDE).getoond, [ZES[3]]);
  assert.deepEqual(filterstand(ZES, 'jij', 'vraag', VOLGORDE).getoond, [ZES[1]]);
  const geen = filterstand(ZES, 'alles', 'alles', VOLGORDE);
  assert.equal(geen.getoond.length, 6);
  assert.equal(geen.filter, 'alles');
  assert.equal(geen.erbij, 'alles');
});

test('filterstand: each filter counts next to the other, the options stay the same', () => {
  const s = filterstand(ZES, 'kleur:geel', 'vraag', VOLGORDE);
  // First filter, within Met vraag: 2 marks, both yellow, one of Jaap, one of the agent.
  assert.deepEqual(
    s.keuzes.map((k) => [k.filter, k.aantal]),
    [
      ['alles', 2],
      ['kleur:geel', 2],
      ['kleur:blauw', 0],
      ['jij', 1],
      ['agent', 1],
    ],
  );
  // Second filter, within yellow: 3 marks, 2 with a note, 2 with a question.
  assert.deepEqual(
    s.erbijKeuzes.map((k) => [k.erbij, k.aantal]),
    [
      ['alles', 3],
      ['noot', 2],
      ['vraag', 2],
    ],
  );
  // Without a choice the counts are those of all marks, as in LZ-32.
  assert.deepEqual(
    filterstand(ZES, 'alles', 'alles', VOLGORDE).keuzes,
    filterKeuzes(ZES, VOLGORDE),
  );
});

test('filterstand: a stale choice falls back, and so do both when together they show nothing', () => {
  // No mark has a question any more: Met vraag is not offered and does not apply.
  const zonder = [met('geel', { noot: 'a' }), met('blauw')];
  const s = filterstand(zonder, 'kleur:geel', 'vraag', VOLGORDE);
  assert.equal(s.erbij, 'alles');
  assert.equal(s.filter, 'kleur:geel');
  assert.deepEqual(s.getoond, [zonder[0]]);
  // Blue and Met vraag both exist, but no blue mark has a question: everything, not nothing.
  const leeg = filterstand(ZES, 'kleur:blauw', 'vraag', VOLGORDE);
  assert.equal(leeg.filter, 'alles');
  assert.equal(leeg.erbij, 'alles');
  assert.equal(leeg.getoond.length, 6);
});
