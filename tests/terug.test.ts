// LZ-6: the way back through /koppel. A link from outside (the push of an answered question)
// arrives without the SameSite=Strict cookie; /koppel then returns to that path once it knows the
// device is paired. Only a path on this origin, never /koppel itself: no open redirect.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { naarKoppel, veiligTerug } from '../src/lib/terug.ts';

const ORIGIN = 'https://lezer.example';
const BOEK = '11111111-1111-4111-8111-111111111111';
const ANNOTATIE = '22222222-2222-4222-8222-222222222222';

test('a path with its query on this origin comes back as is', () => {
  assert.equal(veiligTerug('/', ORIGIN), '/');
  assert.equal(veiligTerug('/apparaten', ORIGIN), '/apparaten');
  // An encoded backslash is just a path on this origin.
  assert.equal(veiligTerug('/%5Celders.test', ORIGIN), '/%5Celders.test');
  assert.equal(
    veiligTerug(`/boek/${BOEK}?annotatie=${ANNOTATIE}`, ORIGIN),
    `/boek/${BOEK}?annotatie=${ANNOTATIE}`,
  );
});

test('anything that could leave the origin, or loop, is refused', () => {
  for (const waarde of [
    null,
    undefined,
    '',
    'boek',
    'https://elders.test/',
    '//elders.test/x',
    '/\\elders.test',
    // Dot segments that the URL parser folds into a path starting with `//` (review PR #9).
    '/.//elders.test',
    '/..//elders.test/koppel?x=1',
    '/%2e//elders.test',
    '/%2E%2e//elders.test',
    '/.///elders.test',
    '/boek/..//elders.test',
    'javascript:alert(1)',
    '/koppel',
    '/koppel?terug=/',
    '/boek#x',
    `/${'x'.repeat(2_001)}`,
  ])
    assert.equal(veiligTerug(waarde, ORIGIN), null, String(waarde));
});

test('a dot segment inside a path is folded away, and the folded path is what comes back', () => {
  assert.equal(veiligTerug('/boek/./x/../y?a=1', ORIGIN), '/boek/y?a=1');
  assert.equal(veiligTerug('/boek/1/..//elders.test', ORIGIN), '/boek//elders.test');
});

test('the redirect of a page without the cookie keeps where it was going', () => {
  assert.equal(
    naarKoppel(new URL(`/boek/${BOEK}?annotatie=${ANNOTATIE}`, ORIGIN)),
    `/koppel?terug=${encodeURIComponent(`/boek/${BOEK}?annotatie=${ANNOTATIE}`)}`,
  );
  assert.equal(naarKoppel(new URL('/', ORIGIN)), '/koppel');
});
