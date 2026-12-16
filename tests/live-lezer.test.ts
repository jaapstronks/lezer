// LZ-8, the reader's side: what it accepts from an `open` event, and where it goes for a book
// it is not showing. Anything that is not a book id with an optional mark id or CFI is dropped.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leesOpdracht, padVoor } from '../src/lib/live.ts';

const BOEK = '11111111-1111-4111-8111-111111111111';
const MARK = '22222222-2222-4222-8222-222222222222';
const CFI = 'epubcfi(/6/4!/4/2,/1:0,/1:5)';

test('an open event: book id, optional mark id and CFI; anything else is dropped', () => {
  assert.deepEqual(leesOpdracht(JSON.stringify({ boek: BOEK })), { boek: BOEK });
  assert.deepEqual(leesOpdracht(JSON.stringify({ boek: BOEK, annotatie: MARK, cfi: CFI })), {
    boek: BOEK,
    annotatie: MARK,
    cfi: CFI,
  });
  for (const ruw of [
    'geen json',
    'null',
    JSON.stringify({}),
    JSON.stringify({ boek: '../apparaten' }),
    JSON.stringify({ boek: BOEK, annotatie: 'x' }),
    JSON.stringify({ boek: BOEK, cfi: 'javascript:alert(1)' }),
  ])
    assert.equal(leesOpdracht(ruw), null, ruw);
});

test('another book: its page, with the mark or else the place in the address', () => {
  assert.equal(padVoor({ boek: BOEK }), `/boek/${BOEK}`);
  assert.equal(
    padVoor({ boek: BOEK, annotatie: MARK, cfi: CFI }),
    `/boek/${BOEK}?annotatie=${MARK}`,
  );
  const pad = new URL(padVoor({ boek: BOEK, cfi: CFI }), 'https://lezer.test');
  assert.equal(pad.pathname, `/boek/${BOEK}`);
  assert.equal(pad.searchParams.get('cfi'), CFI);
});
