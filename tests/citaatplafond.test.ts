// LZ-10: a short quote on a big book. The server counts hits no further than
// GRENZEN.trefferPlafond, says "more than" when it stops, and still narrows with voor/na over the
// whole book, also past the ceiling.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { posities } from '../src/lib/anker.ts';
import { GRENZEN } from '../src/lib/grenzen.ts';
import { importeer } from '../src/lib/server/import.ts';
import { alsAgent, startOmgeving, verzoek } from './helpers/app.ts';
import { maakEpub } from './helpers/epub.ts';

const PLAFOND = GRENZEN.trefferPlafond;
// About 4 MB of book text: every letter of it occurs hundreds of thousands of times.
const VULLING = '<p>Een zin met woorden die vaak terugkomen, telkens weer.</p>\n'.repeat(18_000);

let omgeving: ReturnType<typeof startOmgeving>;
let boek: string;

before(async () => {
  omgeving = startOmgeving();
  ({
    boek: { id: boek },
  } = await importeer(
    await maakEpub({
      titel: 'Groot boek',
      hoofdstukken: [
        { titel: 'Een', body: VULLING },
        { titel: 'Twee', body: VULLING },
        {
          titel: 'Drie',
          body: `${'<p>kat</p>'.repeat(PLAFOND)}${'<p>hond</p>'.repeat(PLAFOND + 1)}${VULLING}`,
        },
        { titel: 'Vier', body: `${VULLING}<p>Slotakkoord in mineur.</p>` },
      ],
    }),
  ));
});
after(() => omgeving.stop());

async function markeer(citaat: Record<string, string>) {
  const res = await verzoek('/api/annotaties', {
    methode: 'POST',
    headers: { ...alsAgent(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ boek, citaat }),
  });
  return { status: res.status, body: await res.json() };
}

test('posities stops at its maximum', () => {
  assert.deepEqual(posities('aaaaa', 'a', 3), [0, 1, 2]);
  assert.deepEqual(posities('aaaaa', 'aa'), [0, 1, 2, 3]);
  assert.deepEqual(posities('aaaaa', 'a', 0), []);
});

test('one letter on a big book: citaat_dubbel "more than" the ceiling, quickly', async () => {
  const start = performance.now();
  const { status, body } = await markeer({ exact: 'e' });
  const ms = performance.now() - start;
  assert.equal(status, 422);
  assert.equal(body.fout.code, 'citaat_dubbel');
  assert.equal(body.fout.details.aantal, PLAFOND);
  assert.equal(body.fout.details.afgekapt, true);
  assert.equal(body.fout.details.kandidaten.length, GRENZEN.kandidaten);
  assert.match(body.fout.bericht, new RegExp(`meer dan ${PLAFOND} keer`));
  assert.ok(ms < 2_000, `one letter took ${Math.round(ms)} ms`);
});

test('exactly at the ceiling counts exactly; one more is "more than"', async () => {
  const kat = await markeer({ exact: 'kat' });
  assert.equal(kat.body.fout.details.aantal, PLAFOND);
  assert.equal(kat.body.fout.details.afgekapt, undefined);
  assert.match(kat.body.fout.bericht, new RegExp(`staat ${PLAFOND} keer`));

  const hond = await markeer({ exact: 'hond' });
  assert.equal(hond.body.fout.details.aantal, PLAFOND);
  assert.equal(hond.body.fout.details.afgekapt, true);
});

test('voor/na find the one hit past the ceiling', async () => {
  const { status, body } = await markeer({ exact: 'in', voor: 'Slotakkoord', na: 'mineur' });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.annotatie.sectie_idx, 4);
  assert.equal(body.annotatie.citaat.exact, 'in');
  assert.match(body.annotatie.citaat.voor, /Slotakkoord $/);

  // A context that fits nowhere: still "more than", and the message says voor/na missed.
  const mis = await markeer({ exact: 'e', voor: 'Zwanenzang' });
  assert.equal(mis.body.fout.details.afgekapt, true);
  assert.match(mis.body.fout.bericht, /meer dan .* voor\/na passen op geen/);
});
