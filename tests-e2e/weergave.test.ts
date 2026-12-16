// LZ-20: the reading settings. The menu passes the ui-action-layout gate at 320 px with 200%
// text; a different letter, size and colour scheme reach the book's section (the font file
// loads inside foliate's blob: iframe without a CSP violation) and are back after a reload.
// Saves screenshots for the PR in lz-20-weergave/ under the evidence folder (omgeving.ts).
import { expect, test, type Frame, type Page } from '@playwright/test';
import {
  bewijsPad,
  boeken,
  boekFrame,
  controleerActies,
  cspWacht,
  openBoek,
  toonBalken,
} from './hulp.ts';

const ZIN = 'Het zijn is het zijn';

/** What the book's first paragraph looks like inside the section, and whether Literata loaded. */
function boekStijl(frame: Frame) {
  return frame.evaluate(async () => {
    await document.fonts.ready;
    const p = document.querySelector('p')!;
    const stijl = getComputedStyle(p);
    return {
      grootte: parseFloat(stijl.fontSize),
      letter: stijl.fontFamily,
      achtergrond: getComputedStyle(document.body).backgroundColor,
      literata: Array.from(document.fonts).some(
        (f) => f.family.includes('Lezer Literata') && f.status === 'loaded',
      ),
    };
  });
}

/** iPhone screenshots for the PR; the Mac one only where it says `mac`. */
async function bewijs(page: Page, naam: string, mac = false) {
  const project = test.info().project.name;
  if (project === 'webkit-iphone')
    await page.screenshot({ path: bewijsPad('lz-20-weergave', naam) });
  else if (mac && project === 'webkit-mac')
    await page.screenshot({ path: bewijsPad('lz-20-weergave', `mac-${naam}`) });
}

test.describe('smal', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('UI-gate: kop en menu op 320 px met 200% tekst', async ({ page }) => {
    const { gewoon } = boeken();
    await openBoek(page, gewoon, ZIN);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await toonBalken(page);
    await controleerActies(page, '.boven');
    await toonBalken(page);
    await page.getByRole('button', { name: 'Weergave' }).click();
    await expect(page.getByRole('heading', { name: 'Weergave' })).toBeFocused();
    await toonBalken(page);
    await controleerActies(page, '.boven');
    await controleerActies(page, '.weergave');
    await bewijs(page, 'menu-boven');
    await page.getByRole('button', { name: 'Terug naar standaard' }).scrollIntoViewIfNeeded();
    await bewijs(page, 'menu-onder');
    await page.keyboard.press('Escape');
    await expect(page.locator('.weergave')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Weergave' })).toBeFocused();
  });
});

test('letter, grootte en kleurstelling staan er na herladen nog', async ({ page }) => {
  const csp = cspWacht(page);
  const { gewoon } = boeken();
  const voor = await boekStijl(await openBoek(page, gewoon, ZIN));
  expect(voor.letter).not.toContain('Lezer Literata');
  // The browser bar (LZ-29): the app's background colour, per scheme.
  const balk = page.locator('meta[name="theme-color"]');
  await expect(balk).toHaveAttribute('content', '#f7f4ee');

  await toonBalken(page);
  await page.getByRole('button', { name: 'Weergave' }).click();
  await page.getByRole('button', { name: 'Literata' }).click();
  await page.getByRole('button', { name: 'Groter' }).click();
  await page.getByRole('button', { name: 'Groter' }).click();
  await page.getByRole('button', { name: 'Donker' }).click();
  await expect(page.locator('.weergave output')).toHaveText('120%');
  await expect(page.getByRole('button', { name: 'Literata' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('html')).toHaveAttribute('data-thema', 'donker');
  await expect(balk).toHaveAttribute('content', '#141311');

  const verwacht = async (frame: Frame) => {
    await expect
      .poll(async () => {
        const na = await boekStijl(frame);
        return {
          grootte: Math.round((na.grootte / voor.grootte) * 100),
          literata: na.letter.includes('Lezer Literata') && na.literata,
          achtergrond: na.achtergrond,
        };
      })
      .toEqual({ grootte: 120, literata: true, achtergrond: 'rgb(27, 26, 24)' });
  };
  await verwacht(await boekFrame(page, ZIN));
  await bewijs(page, 'donker-literata');

  await page.reload();
  await expect(page.getByText('Boek laden…')).toBeHidden({ timeout: 15_000 });
  // The scheme is set before the first paint, not only once the reader runs.
  await expect(page.locator('html')).toHaveAttribute('data-thema', 'donker');
  await expect(balk).toHaveAttribute('content', '#141311');
  await verwacht(await boekFrame(page, ZIN));
  await toonBalken(page);
  await page.getByRole('button', { name: 'Weergave' }).click();
  await expect(page.locator('.weergave output')).toHaveText('120%');
  await bewijs(page, 'menu-na-herladen', true);
  await expect(page.getByRole('button', { name: 'Donker' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // The library page follows the scheme too.
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-thema', 'donker');
  await expect(balk).toHaveAttribute('content', '#141311');

  expect(csp).toEqual([]);
});
