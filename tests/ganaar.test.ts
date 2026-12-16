// LZ-12: a jump that arrives while foliate turns a page is dropped without an error; gaNaar
// tries again until the view relocates, stops for a newer jump, and gives up after its budget.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gaNaar, type Springbaar } from '../src/lib/lezer/ganaar.ts';

/** A view that ignores the first `negeer` calls of goTo, as foliate does while it is locked. */
function nepView(negeer: number) {
  const luisteraars = new Set<() => void>();
  const doelen: (string | number)[] = [];
  const view: Springbaar = {
    async goTo(doel) {
      doelen.push(doel);
      if (doelen.length <= negeer) return;
      for (const l of luisteraars) l();
    },
    addEventListener: (_type, l) => void luisteraars.add(l),
    removeEventListener: (_type, l) => void luisteraars.delete(l),
  };
  return { view, doelen, luisteraars };
}

function klok() {
  let t = 0;
  return { nu: () => t, wacht: async (ms: number) => void (t += ms) };
}

const CFI = 'epubcfi(/6/6!/4/106,/1:0,/1:20)';

test('a jump during a page turn is tried again until the view relocates', async () => {
  const { view, doelen, luisteraars } = nepView(3);
  assert.equal(await gaNaar(view, CFI, klok()), 'geland');
  assert.deepEqual(doelen, [CFI, CFI, CFI, CFI]);
  assert.equal(luisteraars.size, 0, 'no listener left behind');
});

test('a jump that lands at once is tried once', async () => {
  const { view, doelen } = nepView(0);
  assert.equal(await gaNaar(view, CFI, klok()), 'geland');
  assert.equal(doelen.length, 1);
});

test('a newer jump takes over: no more attempts for the old one', async () => {
  const { view, doelen } = nepView(Infinity);
  let nieuwer = false;
  const k = klok();
  const uit = await gaNaar(view, CFI, {
    ...k,
    wacht: async (ms) => {
      await k.wacht(ms);
      nieuwer = true;
    },
    vervangen: () => nieuwer,
  });
  assert.equal(uit, 'vervangen');
  assert.equal(doelen.length, 1);
});

test('it gives up after its budget', async () => {
  const { view, doelen } = nepView(Infinity);
  assert.equal(await gaNaar(view, CFI, { ...klok(), budget: 500, pauze: 100 }), 'niet');
  assert.equal(doelen.length, 6);
});

test('a goTo that throws reaches the caller, without a listener left behind', async () => {
  const { view, luisteraars } = nepView(0);
  view.goTo = async () => {
    throw new Error('kapot');
  };
  await assert.rejects(gaNaar(view, CFI, klok()), /kapot/);
  assert.equal(luisteraars.size, 0);
});
