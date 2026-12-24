// LZ-101: a swipe that is let go halfway glides on to its page instead of jumping there, and a
// quick second swipe during that glide is not lost. Playwright's WebKit has no touch drag, so
// the swipe is made of TouchEvents on the section, which is where foliate listens.
import { expect, test, type Frame, type Page } from '@playwright/test';
import { openBegin, boekFrame } from './hulp.ts';

const ZIN = 'Het zijn is het zijn';

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'webkit-iphone', 'touch only');
});

const stand = (page: Page) =>
  page.locator('.boekvlak > foliate-view').evaluate((el) => {
    const { start, size, page } = (
      el as unknown as { renderer: { start: number; size: number; page: number } }
    ).renderer;
    return { start, size, page };
  });

/** Page `nr` lies straight; a page has a fractional size, a scroll place is a whole pixel. */
const opPagina = (page: Page, nr: number) =>
  expect
    .poll(async () => {
      const { start, size } = await stand(page);
      return Math.abs(start - nr * size) <= 1;
    })
    .toBe(true);

/** Records the page's place in every frame from now on; the result comes from `gemeten`. */
const meet = (page: Page) =>
  page.locator('.boekvlak > foliate-view').evaluate((el) => {
    const { renderer } = el as unknown as { renderer: { start: number } };
    const w = window as unknown as { plekken: number[] };
    const plekken: number[] = (w.plekken = []);
    const stap = () => {
      plekken.push(renderer.start);
      if (w.plekken === plekken) requestAnimationFrame(stap);
    };
    requestAnimationFrame(stap);
  });
const gemeten = (page: Page) =>
  page.evaluate(() => (window as unknown as { plekken: number[] }).plekken);

/** `aantal` swipes of 30% of the page to the left, `pauze` ms apart, timed inside the page. */
const veeg = (frame: Frame, breedte: number, aantal = 1, pauze = 0) =>
  frame.evaluate(
    async ({ breedte, aantal, pauze }) => {
      const wacht = (ms: number) => new Promise((klaar) => setTimeout(klaar, ms));
      const doel = document.querySelector('p')!;
      const stuur = (soort: string, deel: number) => {
        // Not every WebKit build can construct a Touch: foliate reads only these fields.
        const e = new Event(soort, { bubbles: true, cancelable: true, composed: true });
        const vinger = [{ screenX: breedte * deel, screenY: 300 }];
        Object.defineProperty(e, 'changedTouches', { value: vinger });
        Object.defineProperty(e, 'touches', { value: soort === 'touchend' ? [] : vinger });
        doel.dispatchEvent(e);
      };
      for (let i = 0; i < aantal; i++) {
        if (i) await wacht(pauze);
        stuur('touchstart', 0.8);
        for (const deel of [0.7, 0.6, 0.5]) {
          await wacht(16);
          stuur('touchmove', deel);
        }
        stuur('touchend', 0.5);
      }
    },
    { breedte, aantal, pauze },
  );

/** The places strictly between two pages, each counted once. */
const onderweg = (plekken: number[], van: number, tot: number) =>
  new Set(plekken.filter((p) => p > van + 1 && p < tot - 1).map(Math.round)).size;

test('a swipe let go halfway glides on to the next page', async ({ page }) => {
  await openBegin(page);
  const frame = await boekFrame(page, ZIN);
  const voor = await stand(page);
  await veeg(frame, voor.size);
  await meet(page);
  await opPagina(page, voor.page + 1);
  expect(onderweg(await gemeten(page), voor.start, voor.start + voor.size)).toBeGreaterThan(3);
});

test('a second swipe during the glide turns a second page', async ({ page }) => {
  await openBegin(page);
  const frame = await boekFrame(page, ZIN);
  const voor = await stand(page);
  await veeg(frame, voor.size, 2, 60);
  await opPagina(page, voor.page + 2);
  await page.waitForTimeout(500);
  await opPagina(page, voor.page + 2);
});

test('with reduced motion the page goes straight at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openBegin(page);
  const frame = await boekFrame(page, ZIN);
  const voor = await stand(page);
  await meet(page);
  await veeg(frame, voor.size);
  await opPagina(page, voor.page + 1);
  // Only the places of the finger itself.
  expect(onderweg(await gemeten(page), voor.start, voor.start + voor.size)).toBeLessThanOrEqual(3);
});
