// LZ-39: on a phone the book gets the whole screen. While reading the bars are away; a tap in
// the middle of the page shows or hides them, a tap at the edge turns the page, and there are no
// Vorige and Volgende buttons. Shown, each bar is one line. A selection, the marking bar and a
// tap on a mark are not taps on the page. On a wide screen the bars and the buttons stay.
// Screenshots for the PR in lz-39-boekoppervlak/.
import { expect, test, type Frame, type Page } from '@playwright/test';
import {
  bewijsPad,
  controleerActies,
  cspWacht,
  openBegin,
  boekFrame,
  selecteer,
  toonBalken,
  voortgang,
} from './hulp.ts';
import { E2E } from './omgeving.ts';

const ZIN = 'Het zijn is het zijn';

const verstopt = (page: Page) =>
  page.locator('.lezer').evaluate((el) => el.classList.contains('verstopt'));

async function bewijs(page: Page, naam: string) {
  if (test.info().project.name === 'webkit-iphone')
    await page.screenshot({ path: bewijsPad('lz-39-boekoppervlak', naam) });
}

/**
 * A tap at a share of the page's width, at the height of `tekst` in the book; without a share,
 * on the start of `tekst` itself.
 */
async function tik(page: Page, frame: Frame, deel: number | null, tekst: string) {
  const vlak = (await page.locator('.boekvlak').boundingBox())!;
  const iframe = (await (await frame.frameElement()).boundingBox())!;
  const plek = await frame.evaluate((tekst) => {
    const loper = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t = loper.nextNode(); t; t = loper.nextNode()) {
      const i = (t.nodeValue ?? '').indexOf(tekst);
      if (i === -1) continue;
      const r = document.createRange();
      r.setStart(t, i);
      r.setEnd(t, i + 3);
      const rect = r.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    }
    throw new Error(`niet gevonden: ${tekst}`);
  }, tekst);
  const x = deel === null ? iframe.x + plek.x : vlak.x + vlak.width * deel;
  await page.touchscreen.tap(x, iframe.y + plek.y);
}

/** Every button of the bar on one line: the same top for all. */
const eenRegel = (page: Page, balk: string) =>
  page.locator(`${balk} .knop`).evaluateAll((els) => {
    const toppen = els
      .filter((el) => el.getBoundingClientRect().width > 0)
      .map((el) => Math.round(el.getBoundingClientRect().top));
    return toppen.length > 0 && new Set(toppen).size === 1;
  });

test.describe('telefoon', () => {
  test.skip(() => test.info().project.name !== 'webkit-iphone', 'alleen met touch op smal');

  test('alleen het boek tijdens lezen; tik midden toont de balken, tik rechts en links bladert', async ({
    page,
  }) => {
    const csp = cspWacht(page);
    await openBegin(page);
    const frame = await boekFrame(page, ZIN);
    // No page buttons on a phone.
    await toonBalken(page);
    await expect(page.getByRole('button', { name: 'Volgende', exact: true })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Vorige', exact: true })).toBeHidden();

    // A tap at the right edge turns the page and puts the bars away.
    const start = await voortgang(page);
    await tik(page, frame, 0.9, 'Alinea 1.');
    await expect.poll(() => voortgang(page)).not.toBe(start);
    await expect.poll(() => verstopt(page)).toBe(true);
    await expect(page.locator('.boven')).toHaveCSS('opacity', '0');
    await expect(page.locator('.onder')).toHaveCSS('opacity', '0');
    // Away means out of the way: a tap where the bar was reaches the page.
    await expect(page.locator('.boven')).toHaveCSS('pointer-events', 'none');
    await expect(page.locator('.voortgang')).toBeVisible();
    await page.waitForTimeout(300);
    await bewijs(page, 'na-iphone-lezen');

    // A tap in the middle shows them, each bar on one line; another one hides them again.
    const verder = await voortgang(page);
    const naVolgende = await boekFrame(page, 'Alinea');
    await tik(page, naVolgende, 0.5, 'Alinea');
    await expect.poll(() => verstopt(page)).toBe(false);
    await expect(page.locator('.boven')).toHaveCSS('opacity', '1');
    expect(await voortgang(page)).toBe(verder);
    expect(await eenRegel(page, '.boven')).toBe(true);
    expect(await eenRegel(page, '.onder')).toBe(true);
    await controleerActies(page, '.boven');
    await controleerActies(page, '.onder');
    await page.waitForTimeout(300);
    await bewijs(page, 'na-iphone-balken');
    await tik(page, naVolgende, 0.5, 'Alinea');
    await expect.poll(() => verstopt(page)).toBe(true);

    // A tap at the left edge goes back.
    await tik(page, naVolgende, 0.1, 'Alinea');
    await expect.poll(() => voortgang(page)).toBe(start);
    expect(csp).toEqual([]);
  });

  test('selecteren, markeren en een tik op een markering zijn geen tik op de pagina', async ({
    page,
    request,
  }) => {
    await openBegin(page);
    const frame = await boekFrame(page, ZIN);
    // Reading: the bars away (opening at the start may have done that already).
    if (!(await verstopt(page))) await tik(page, frame, 0.5, ZIN);
    await expect.poll(() => verstopt(page)).toBe(true);
    const plek = await voortgang(page);

    const woorden = 'niet zelf een zijnde';
    await selecteer(frame, woorden);
    await expect(page.getByRole('button', { name: 'Markeer', exact: true })).toBeVisible();
    // The selection is not a tap: the bars stay away.
    expect(await verstopt(page)).toBe(true);
    const antwoord = page.waitForResponse(
      (r) => r.url().endsWith('/api/annotaties') && r.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Markeer', exact: true }).click();
    const { annotatie } = await (await antwoord).json();
    await expect(page.getByRole('group', { name: 'Markeren' })).toBeHidden();
    expect(await verstopt(page)).toBe(true);

    // A tap on the mark opens its panel: no bars, no page turn.
    await tik(page, frame, null, woorden);
    await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible();
    expect(await verstopt(page)).toBe(true);
    // The panel re-lays the book out (LZ-22); closing it gives back the same page, not the next.
    await page.getByRole('button', { name: 'Sluit' }).click();
    await expect.poll(() => voortgang(page)).toBe(plek);
    await request.delete(`/api/annotaties/${annotatie.id}`, { headers: { Origin: E2E.origin } });
  });
});

test.describe('smal met 200% tekst', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('UI-gate: boven- en onderbalk getoond op 320 px met 200% tekst', async ({ page }) => {
    await openBegin(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await toonBalken(page);
    await controleerActies(page, '.boven');
    await controleerActies(page, '.onder');
    await page.waitForTimeout(300);
    await bewijs(page, 'na-320-200');
  });
});

test.describe('breed', () => {
  test.skip(() => test.info().project.name !== 'webkit-mac', 'het brede scherm');

  test('de balken en Vorige/Volgende blijven; een klik in het boek bladert niet', async ({
    page,
  }) => {
    await openBegin(page);
    const start = await voortgang(page);
    const vlak = (await page.locator('.boekvlak').boundingBox())!;
    await page.mouse.click(vlak.x + vlak.width * 0.9, vlak.y + vlak.height / 2);
    await page.waitForTimeout(300);
    expect(await voortgang(page)).toBe(start);
    expect(await verstopt(page)).toBe(false);
    await expect(page.getByRole('button', { name: 'Volgende', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Volgende', exact: true }).click();
    await expect.poll(() => voortgang(page)).not.toBe(start);
    // A page turn does not put the bars away on a wide screen.
    expect(await verstopt(page)).toBe(false);
    await expect(page.locator('.boven')).toBeVisible();
  });
});
