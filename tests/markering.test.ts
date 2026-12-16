// LZ-49: a mark with a note or thread is drawn apart from its colour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heeftInhoud, inhoudVormen } from '../src/lib/lezer/markering.ts';

test('content is a note with text or a message in the thread, not the colour', () => {
  assert.equal(heeftInhoud([{ noot: null, berichten: [] }]), false);
  assert.equal(heeftInhoud([{ noot: '  \n', berichten: [] }]), false);
  assert.equal(heeftInhoud([{ noot: 'zie p. 12', berichten: [] }]), true);
  assert.equal(heeftInhoud([{ noot: null, berichten: [{}] }]), true);
  // Two marks on one place: one with content is enough.
  assert.equal(
    heeftInhoud([
      { noot: null, berichten: [] },
      { noot: 'x', berichten: [] },
    ]),
    true,
  );
  assert.equal(heeftInhoud([]), false);
});

test('a dotted line under every line, the dot after the last one', () => {
  const { lijnen, stip } = inhoudVormen([
    { left: 10, top: 0, width: 100, height: 20 },
    { left: 0, top: 0, width: 0, height: 0 },
    { left: 0, top: 24, width: 40, height: 20 },
  ]);
  assert.deepEqual(lijnen, [
    { x1: 10, x2: 110, y: 21 },
    { x1: 0, x2: 40, y: 45 },
  ]);
  assert.ok(stip);
  assert.ok(stip.cx > 40, 'right of the last line');
  assert.ok(stip.cy >= 24 && stip.cy < 34, 'raised, in the upper part of the line');
  assert.ok(stip.r >= 2.5 && stip.r <= 4);
});

test('right-to-left puts the dot before the left end; no boxes, no dot', () => {
  const { stip } = inhoudVormen([{ left: 50, top: 0, width: 30, height: 18 }], true);
  assert.ok(stip && stip.cx < 50);
  assert.deepEqual(inhoudVormen([]), { lijnen: [], stip: null });
});
