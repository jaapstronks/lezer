// LZ-34: searching the whole library. The server's hits become book groups with the fragment as
// plain parts (the `**` words emphasised, never HTML), a link that opens the book on the section
// with the query, which the reader reads back from its address, and the first in-book hit in
// that section.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  afgekapt,
  eersteInSectie,
  fragmentDelen,
  perBoek,
  trefferLink,
  zoekUitAdres,
  type BibliotheekTreffer,
} from '../src/lib/bibliotheekzoeken.ts';
import { GRENZEN } from '../src/lib/grenzen.ts';

const treffer = (boek: string, sectie: number, fragment = 'x'): BibliotheekTreffer => ({
  boek_id: boek,
  boek_titel: `Titel ${boek}`,
  sectie_idx: sectie,
  sectie_titel: null,
  fragment,
});

test('fragmentDelen: the ** words emphasised, the rest plain, whitespace folded', () => {
  assert.deepEqual(fragmentDelen('…het **zijn** van\neen **zijnde**…'), [
    { tekst: '…het ', nadruk: false },
    { tekst: 'zijn', nadruk: true },
    { tekst: ' van een ', nadruk: false },
    { tekst: 'zijnde', nadruk: true },
    { tekst: '…', nadruk: false },
  ]);
  assert.deepEqual(fragmentDelen('**begin** na'), [
    { tekst: 'begin', nadruk: true },
    { tekst: ' na', nadruk: false },
  ]);
});

test('fragmentDelen: markup in the book stays text', () => {
  const delen = fragmentDelen('<img src=x onerror=alert(1)> **woord**');
  assert.equal(delen[0]?.tekst, '<img src=x onerror=alert(1)> ');
  assert.equal(delen[0]?.nadruk, false);
});

test('perBoek keeps the order of the best hit per book and of the hits within a book', () => {
  const groepen = perBoek([treffer('b', 3), treffer('a', 1), treffer('b', 0), treffer('a', 5)]);
  assert.deepEqual(
    groepen.map((g) => [g.boek_id, g.treffers.map((t) => t.sectie_idx)]),
    [
      ['b', [3, 0]],
      ['a', [1, 5]],
    ],
  );
  assert.equal(groepen[0]?.boek_titel, 'Titel b');
});

test('afgekapt at the server maximum', () => {
  assert.equal(afgekapt(Array(GRENZEN.zoekTreffers - 1)), false);
  assert.equal(afgekapt(Array(GRENZEN.zoekTreffers)), true);
});

test('trefferLink and zoekUitAdres round-trip', () => {
  const link = trefferLink(
    { boek_id: '0b0e7e6a-1c2d-4e5f-8a9b-0c1d2e3f4a5b', sectie_idx: 4 },
    ' tweede lezing & meer ',
  );
  const url = new URL(link, 'http://x');
  assert.equal(url.pathname, '/boek/0b0e7e6a-1c2d-4e5f-8a9b-0c1d2e3f4a5b');
  assert.deepEqual(zoekUitAdres(url.searchParams), { vraag: 'tweede lezing & meer', sectie: 4 });
});

test('zoekUitAdres refuses what trefferLink never makes', () => {
  const p = (s: string) => zoekUitAdres(new URLSearchParams(s));
  assert.equal(p(''), null);
  assert.equal(p('zoek=x'), null);
  assert.equal(p('sectie=2'), null);
  assert.equal(p('zoek=%20&sectie=2'), null);
  assert.equal(p('zoek=x&sectie=-1'), null);
  assert.equal(p('zoek=x&sectie=1.5'), null);
  assert.equal(p(`zoek=${'a'.repeat(GRENZEN.zoekVraagTekens + 1)}&sectie=1`), null);
  assert.deepEqual(p(`zoek=${'a'.repeat(GRENZEN.zoekVraagTekens)}&sectie=0`), {
    vraag: 'a'.repeat(GRENZEN.zoekVraagTekens),
    sectie: 0,
  });
});

test('eersteInSectie: the first hit in that section, -1 when none; a bad CFI is skipped', () => {
  const sectieVan = (cfi: string) => {
    if (cfi === 'kapot') throw new Error('kapot');
    return Number(cfi.slice(1));
  };
  const treffers = [{ cfi: 's1' }, { cfi: 'kapot' }, { cfi: 's2' }, { cfi: 's2' }];
  assert.equal(eersteInSectie(treffers, 2, sectieVan), 2);
  assert.equal(eersteInSectie(treffers, 1, sectieVan), 0);
  assert.equal(eersteInSectie(treffers, 7, sectieVan), -1);
  assert.equal(eersteInSectie([], 0, sectieVan), -1);
});
