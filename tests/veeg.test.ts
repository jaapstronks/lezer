// LZ-101: a swipe that is let go glides on to its page. The attribute `animated` is only there
// during that glide, and a finger that lets go during it is held back until the page has landed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { maakVeegAf } from '../src/lib/lezer/veeg.ts';

class NepRenderer extends EventTarget {
  page = 2;
  pages = 6;
  size = 366.4;
  /** Let go 30% on the way to the next page. */
  start = 2.3 * this.size;
  animated = false;
  /** The touchends that got through to foliate after being held back. */
  doorgelaten = 0;
  toggleAttribute(_naam: string, aan = false) {
    return (this.animated = aan);
  }
  land(page: number) {
    this.page = page;
    this.dispatchEvent(new Event('relocate'));
  }
}

function opzet({ rustig = false, ingezoomd = false } = {}) {
  const renderer = new NepRenderer();
  let t = 0;
  const op = maakVeegAf(renderer, {
    rustig: () => rustig,
    ingezoomd: () => ingezoomd,
    nu: () => t,
  });
  renderer.addEventListener('touchend', () => renderer.doorgelaten++);
  /** Lets go; true when foliate gets to see it. */
  const los = () => {
    let gezien = true;
    const e = new Event('touchend');
    e.stopPropagation = () => void (gezien = false);
    op(e);
    return gezien;
  };
  return { renderer, los, wacht: (ms: number) => void (t += ms) };
}

test('animated from letting go until the page has landed', () => {
  const { renderer, los } = opzet();
  assert.equal(los(), true);
  assert.equal(renderer.animated, true);
  renderer.land(3);
  assert.equal(renderer.animated, false);
  assert.equal(renderer.doorgelaten, 0);
});

test('a tap on a page that lies straight does not glide', () => {
  const { renderer, los } = opzet();
  renderer.start = Math.round(2 * renderer.size);
  assert.equal(los(), true);
  assert.equal(renderer.animated, false);
});

test('a second swipe during the glide follows once, after landing', () => {
  const { renderer, los } = opzet();
  los();
  assert.equal(los(), false);
  assert.equal(renderer.doorgelaten, 0);
  renderer.land(3);
  assert.equal(renderer.doorgelaten, 1);
  assert.equal(renderer.animated, true);
  renderer.land(4);
  assert.equal(renderer.doorgelaten, 1);
  assert.equal(renderer.animated, false);
  assert.equal(los(), true);
});

test('past the last page a held swipe waits for the next section', () => {
  const { renderer, los } = opzet();
  los();
  los();
  renderer.land(5);
  assert.equal(renderer.doorgelaten, 0);
  renderer.land(1);
  assert.equal(renderer.doorgelaten, 1);
});

test('a glide that never lands does not hold swipes forever', () => {
  const { los, wacht } = opzet();
  los();
  assert.equal(los(), false);
  wacht(1_001);
  assert.equal(los(), true);
});

test('reduced motion does not animate; zoomed in nothing changes', () => {
  const rustig = opzet({ rustig: true });
  assert.equal(rustig.los(), true);
  assert.equal(rustig.renderer.animated, false);
  const zoom = opzet({ ingezoomd: true });
  assert.equal(zoom.los(), true);
  assert.equal(zoom.los(), true);
  assert.equal(zoom.renderer.animated, false);
});
