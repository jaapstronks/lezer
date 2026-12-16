// LZ-15: a thread with more than one question. Each question is its own task; an answer to the
// first must not hide that the second is still open.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { heeftOpenVraag, lopendeVragen, openVragen, type DraadBericht } from '../src/lib/draad.ts';

const vraag = (id: string): DraadBericht => ({ id, soort: 'vraag' });
const antwoord = (id: string, vraag_id: string | null = null): DraadBericht => ({
  id,
  soort: 'antwoord',
  vraag_id,
});
const fout = (id: string, vraag_id: string): DraadBericht => ({ id, soort: 'fout', vraag_id });
const ids = (b: DraadBericht[]) => b.map((x) => x.id);

test('two questions: the answer to the first leaves the second open', () => {
  const draad = [vraag('v1'), vraag('v2'), antwoord('a1', 'v1')];
  assert.deepEqual(ids(openVragen(draad)), ['v2']);
  assert.equal(heeftOpenVraag(draad), true);
  assert.deepEqual(ids(lopendeVragen(draad)), ['v2']);

  const klaar = [...draad, antwoord('a2', 'v2')];
  assert.deepEqual(openVragen(klaar), []);
  assert.equal(heeftOpenVraag(klaar), false);
});

test('the second answered first: the first stays open', () => {
  const draad = [vraag('v1'), vraag('v2'), antwoord('a2', 'v2'), { id: 'r', soort: 'reactie' }];
  assert.deepEqual(ids(openVragen(draad as DraadBericht[])), ['v1']);
});

test('an answer without a question (an agent in the thread itself) answers all before it', () => {
  assert.deepEqual(openVragen([vraag('v1'), vraag('v2'), antwoord('a')]), []);
  assert.deepEqual(ids(openVragen([vraag('v1'), antwoord('a'), vraag('v2')])), ['v2']);
  assert.equal(heeftOpenVraag([]), false);
});

test('a fout leaves the question open but no agent is on it until "Opnieuw vragen"', () => {
  const draad = [vraag('v1'), vraag('v2'), fout('f1', 'v1')];
  assert.deepEqual(ids(openVragen(draad)), ['v1', 'v2']);
  assert.deepEqual(ids(lopendeVragen(draad)), ['v2']);
  assert.deepEqual(lopendeVragen([vraag('v1'), fout('f1', 'v1')]), []);
  // "Opnieuw vragen" takes the fout out of the thread: the agent is on it again.
  assert.deepEqual(ids(lopendeVragen([vraag('v1')])), ['v1']);
});
