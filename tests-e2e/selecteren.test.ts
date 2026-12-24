// LZ-99: selecting text on a phone. The selection bar lies in the page's bottom margin, so it
// covers no text; grown over the selection it goes to the top; and a finger that moves while
// text is selected does not turn the page. Playwright's WebKit has no touch drag, so the swipe
// is made of TouchEvents on the section, which is where foliate listens.
import { expect, test, type Frame, type Page } from '@playwright/test';
import { bewijsPad, boeken, controleerActies, inBeeld, openBegin, boekFrame } from './hulp.ts';

const ZIN = 'Het zijn is het zijn';

async function bewijs(page: Page, naam: string) {
  await page.screenshot({
    path: bewijsPad('lz-99-selecteren', `${test.info().project.name}-${naam}`),
  });
}

const schuif = (page: Page) =>
  page.locator('.boekvlak > foliate-view').evaluate((el) => {
    const { renderer } = el as unknown as { renderer: { start: number } };
    return renderer.start;
  });

/** Selects the last line of text on the page; returns its bottom in the window. */
async function kiesOnderaan(page: Page, frame: Frame): Promise<number> {
  const iframe = (await (await frame.frameElement()).boundingBox())!;
  const vlak = (await page.locator('.boekvlak').boundingBox())!;
  const onder = await frame.evaluate(
    ({ links, rechts }) => {
      const loper = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let laatste: { range: Range; onder: number } | null = null;
      for (let t = loper.nextNode(); t; t = loper.nextNode())
        for (const m of (t.nodeValue ?? '').matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(t, m.index);
          range.setEnd(t, m.index + m[0].length);
          const r = range.getBoundingClientRect();
          if (r.left < links || r.right > rechts) continue;
          if (!laatste || r.bottom > laatste.onder) laatste = { range, onder: r.bottom };
        }
      const sel = document.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(laatste!.range);
      return laatste!.onder;
    },
    { links: vlak.x - iframe.x, rechts: vlak.x + vlak.width - iframe.x },
  );
  return iframe.y + onder;
}

/** A slow drag of 60% of the page to the left; returns how far the page moved during it. */
async function veeg(page: Page, frame: Frame): Promise<number> {
  const voor = await schuif(page);
  const stuur = (soort: string, x: number) =>
    frame.evaluate(
      ({ soort, x }) => {
        const doel = document.querySelector('p')!;
        // Not every WebKit build can construct a Touch: foliate reads only these fields.
        const e = new Event(soort, { bubbles: true, cancelable: true });
        const vinger = [{ screenX: x, screenY: 300 }];
        Object.defineProperty(e, 'changedTouches', { value: vinger });
        Object.defineProperty(e, 'touches', { value: soort === 'touchend' ? [] : vinger });
        doel.dispatchEvent(e);
      },
      { soort, x },
    );
  const breedte = (await page.locator('.boekvlak').boundingBox())!.width;
  await stuur('touchstart', breedte * 0.8);
  for (const deel of [0.7, 0.5, 0.3, 0.2]) await stuur('touchmove', breedte * deel);
  const na = await schuif(page);
  await stuur('touchend', breedte * 0.2);
  return na - voor;
}

test('the selection bar covers no text, also with the last line selected', async ({ page }) => {
  await openBegin(page);
  const frame = await boekFrame(page, ZIN);
  const onder = await kiesOnderaan(page, frame);
  const balk = page.locator('.markeerbalk');
  await expect(balk).toBeVisible();
  await expect(balk.locator('.knop')).toHaveCount(4);
  const vak = (await balk.boundingBox())!;
  expect(vak.y).toBeGreaterThanOrEqual(onder);
  await controleerActies(page, '.markeerbalk');
  await bewijs(page, 'balk');
});

test('a lookup card that would cover the selection goes to the top', async ({ page }) => {
  await openBegin(page);
  const frame = await boekFrame(page, ZIN);
  const onder = await kiesOnderaan(page, frame);
  await page.getByRole('button', { name: 'Opzoeken', exact: true }).click();
  await expect(page.locator('.opzoek .eerste')).toBeVisible();
  const balk = page.locator('.markeerbalk');
  await expect(balk).toHaveClass(/bovenaan/);
  const vak = (await balk.boundingBox())!;
  expect(vak.y + vak.height).toBeLessThan(onder);
  await controleerActies(page, '.markeerbalk');
  await bewijs(page, 'opzoeken-bovenaan');
});

test('a moving finger turns the page, but not while text is selected', async ({ page }) => {
  test.skip(test.info().project.name !== 'webkit-iphone', 'touch only');
  await openBegin(page);
  const frame = await boekFrame(page, ZIN);
  await kiesOnderaan(page, frame);
  await expect(page.locator('.markeerbalk')).toBeVisible();
  expect(await veeg(page, frame)).toBe(0);
  await page.waitForTimeout(500);
  expect(await inBeeld(page, ZIN)).toBe(true);
  await expect(page.locator('.markeerbalk')).toBeVisible();

  // Without a selection the same finger drags the page along, as before.
  await frame.evaluate(() => document.getSelection()!.removeAllRanges());
  await expect(page.locator('.markeerbalk')).toHaveCount(0);
  expect(await veeg(page, frame)).toBeGreaterThan(100);
  await expect.poll(() => inBeeld(page, ZIN)).toBe(false);
});

test('Weergave starts with the colour scheme', async ({ page }) => {
  await openBegin(page);
  await page.getByRole('button', { name: 'Weergave' }).click();
  await expect(page.locator('.weergave legend').first()).toHaveText('Kleurstelling');
  await expect(page.getByRole('button', { name: 'Donker' })).toBeInViewport();
  await bewijs(page, 'weergave');
});
