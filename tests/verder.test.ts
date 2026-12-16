// LZ-19: "Op iPhone was je verder" only while it holds, and it follows the other device.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aanbodSleutel, verderAanbod, zelfdeBegin, type AanbodPositie } from '../src/lib/verder.ts';

const MAC = 'mac';
const IPHONE = 'iphone';
const pos = (apparaat_id: string, fractie: number, tijd: string, seq: number): AanbodPositie => ({
  apparaat_id,
  cfi: `epubcfi(/6/${Math.round(fractie * 100)})`,
  fractie,
  bijgewerkt_op: `2026-12-01T16:${tijd}:00.000Z`,
  seq,
});
// Newest first, as the server gives them.
const lijst = (...p: AanbodPositie[]) =>
  [...p].sort((a, b) => b.bijgewerkt_op.localeCompare(a.bijgewerkt_op));

test('another device that is newer and further on is offered', () => {
  const posities = lijst(pos(IPHONE, 0.3, '10', 2), pos(MAC, 0.05, '00', 1));
  assert.equal(verderAanbod(posities, MAC, { cfi: null, fractie: 0.05 })?.apparaat_id, IPHONE);
});

test('without an own position the other device is offered', () => {
  const posities = lijst(pos(IPHONE, 0.3, '10', 2));
  assert.equal(verderAanbod(posities, MAC, { cfi: null, fractie: 0 })?.apparaat_id, IPHONE);
});

test('paging past the offered place hides the offer', () => {
  const posities = lijst(pos(IPHONE, 0.01, '10', 2), pos(MAC, 0, '00', 1));
  assert.notEqual(verderAanbod(posities, MAC, { cfi: null, fractie: 0 }), null);
  // The case: on the Mac you read on to 5%, the iPhone is still at 1%.
  assert.equal(verderAanbod(posities, MAC, { cfi: null, fractie: 0.05 }), null);
  assert.equal(verderAanbod(posities, MAC, { cfi: null, fractie: 0.01 }), null);
});

test('a newer position that lies behind is not offered', () => {
  const posities = lijst(pos(IPHONE, 0.1, '10', 2), pos(MAC, 0.4, '00', 1));
  assert.equal(verderAanbod(posities, MAC, { cfi: null, fractie: 0.4 }), null);
});

test('once this device has saved a newer position, the offer is gone', () => {
  const posities = lijst(pos(IPHONE, 0.3, '10', 2), pos(MAC, 0.05, '20', 3));
  assert.equal(verderAanbod(posities, MAC, { cfi: null, fractie: 0.05 }), null);
});

test('the other device reading on while the book is open brings a new offer', () => {
  const voor = lijst(pos(IPHONE, 0.01, '10', 2), pos(MAC, 0.05, '20', 3));
  assert.equal(verderAanbod(voor, MAC, { cfi: null, fractie: 0.05 }), null);
  const na = lijst(pos(IPHONE, 0.2, '30', 4), pos(MAC, 0.05, '20', 3));
  const aanbod = verderAanbod(na, MAC, { cfi: null, fractie: 0.05 });
  assert.equal(aanbod?.fractie, 0.2);
  // A new offer has another key, so an earlier "Blijf hier" does not hide it.
  assert.notEqual(aanbodSleutel(aanbod!), aanbodSleutel(voor[1]!));
});

test('the own position or the same place is never offered', () => {
  assert.equal(verderAanbod(lijst(pos(MAC, 0.3, '10', 1)), MAC, { cfi: null, fractie: 0 }), null);
  const iphone = pos(IPHONE, 0.3, '10', 2);
  assert.equal(verderAanbod([iphone], MAC, { cfi: iphone.cfi, fractie: null }), null);
  assert.equal(verderAanbod([], MAC, { cfi: null, fractie: null }), null);
});

test('zelfdeBegin: een andere opmaak van dezelfde pagina is geen verplaatsing (LZ-23)', () => {
  // The offer above the book makes the page shorter: same beginning, earlier end.
  assert.equal(zelfdeBegin('epubcfi(/6/4!/4,/2,/24/1:167)', 'epubcfi(/6/4!/4,/2,/18/1:213)'), true);
  // Turning the page moves the beginning.
  assert.equal(
    zelfdeBegin('epubcfi(/6/4!/4,/2,/24/1:167)', 'epubcfi(/6/4!/4,/24/1:168,/40/1:10)'),
    false,
  );
  assert.equal(zelfdeBegin('epubcfi(/6/4!/4)', 'epubcfi(/6/4!/4)'), true);
  assert.equal(zelfdeBegin('epubcfi(/6/4!/4)', null), false);
  assert.equal(zelfdeBegin(null, null), true);
  assert.equal(zelfdeBegin('geen cfi', 'epubcfi(/6/4!/4)'), false);
});
