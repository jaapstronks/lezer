// LZ-23: the navigation panel. Inhoud jumps to a chapter and marks the one you are in,
// Markeringen jumps to a mark (here the agent's mark with a note from the global setup), and
// "Terug naar waar je was" brings back the page you left. The panel, its tabs and the way back
// pass the ui-action-layout gate at 320 px with 200% text. Saves screenshots for the PR in
// lz-23-navigatie/ under the evidence folder (omgeving.ts).
import { expect, test, type Page } from '@playwright/test';
import {
  bewijsPad,
  boeken,
  controleerActies,
  cspWacht,
  inBeeld,
  openBegin,
  openBoek,
  toonBalken,
  voortgang,
} from './hulp.ts';

const ZIN = 'Het zijn is het zijn';
const MARKERING = 'Een markering zonder noot is een vraag die nog niet gesteld is.';

/** iPhone screenshots for the PR; the Mac one only where it says `mac`. */
async function bewijs(page: Page, naam: string, mac = false) {
  const project = test.info().project.name;
  if (project === 'webkit-iphone')
    await page.screenshot({ path: bewijsPad('lz-23-navigatie', naam) });
  else if (mac && project === 'webkit-mac')
    await page.screenshot({ path: bewijsPad('lz-23-navigatie', `mac-${naam}`) });
}

async function openNavigatie(page: Page, tab: 'Inhoud' | RegExp) {
  await toonBalken(page);
  await page.getByRole('button', { name: 'Inhoud', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'In dit boek' })).toBeFocused();
  await page.getByRole('tab', { name: tab }).click();
}

test('via Inhoud naar een hoofdstuk, via Markeringen naar een markering, en terug', async ({
  page,
}) => {
  const csp = cspWacht(page);
  await openBegin(page);
  const start = await voortgang(page);

  // Inhoud: the chapter you are in is marked; a tap goes to the next one.
  await openNavigatie(page, 'Inhoud');
  await expect(page.locator('.navigatie [aria-current="location"]')).toContainText(
    'Eerste hoofdstuk',
  );
  await bewijs(page, 'inhoud', true);
  await page.getByRole('button', { name: 'Tweede hoofdstuk' }).click();
  await expect(page.locator('.navigatie')).toHaveCount(0);
  await expect.poll(() => inBeeld(page, 'Tweede hoofdstuk')).toBe(true);
  const terug = page.getByRole('button', { name: 'Terug naar waar je was' });
  await expect(terug).toBeFocused();
  await bewijs(page, 'na-sprong');

  // Now the second chapter is the current one.
  await openNavigatie(page, 'Inhoud');
  await expect(page.locator('.navigatie [aria-current="location"]')).toContainText(
    'Tweede hoofdstuk',
  );

  // Terug: the page you left, the way back gone.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Inhoud', exact: true })).toBeFocused();
  await terug.click();
  await expect(terug).toHaveCount(0);
  await expect.poll(() => inBeeld(page, ZIN)).toBe(true);
  await expect.poll(() => voortgang(page)).toBe(start);

  // Markeringen: the agent's mark under its chapter, with its note; a tap goes there.
  await openNavigatie(page, /^Markeringen/);
  const markering = page.locator('.navigatie .markering', { hasText: MARKERING.slice(0, 40) });
  await expect(markering).toContainText('Een noot van de agent.');
  // Other tests mark in the first chapter too: this one is under the second.
  await expect(
    page.locator('.navigatie h3:text-is("Tweede hoofdstuk") + ol .markering', {
      hasText: MARKERING.slice(0, 40),
    }),
  ).toHaveCount(1);
  await bewijs(page, 'markeringen', true);
  await markering.click();
  await expect(page.locator('.navigatie')).toHaveCount(0);
  await expect.poll(() => inBeeld(page, MARKERING)).toBe(true);

  // A second jump from there keeps the first place to go back to.
  await openNavigatie(page, 'Inhoud');
  await page.getByRole('button', { name: 'Eerste hoofdstuk' }).click();
  await expect.poll(() => inBeeld(page, 'Eerste hoofdstuk')).toBe(true);
  await terug.click();
  await expect(terug).toHaveCount(0);
  await expect.poll(() => voortgang(page)).toBe(start);

  // Blijf hier: the way back goes, the place stays.
  await openNavigatie(page, 'Inhoud');
  await page.getByRole('button', { name: 'Tweede hoofdstuk' }).click();
  await expect.poll(() => inBeeld(page, 'Tweede hoofdstuk')).toBe(true);
  await page.locator('.terug').getByRole('button', { name: 'Blijf hier' }).click();
  await expect(terug).toHaveCount(0);
  await expect.poll(() => inBeeld(page, 'Tweede hoofdstuk')).toBe(true);

  // Back to the start for the next test.
  await openNavigatie(page, 'Inhoud');
  await page.getByRole('button', { name: 'Eerste hoofdstuk' }).click();
  await page.locator('.terug').getByRole('button', { name: 'Blijf hier' }).click();

  expect(csp).toEqual([]);
});

test('Terug naar de plek waar het boek openging bewaart die plek weer', async ({ page }) => {
  // Open at the first page and let that be saved, so the next opening starts there.
  await openBegin(page);
  await page.waitForTimeout(2_000);
  await openBoek(page, boeken().gewoon, ZIN);
  const start = await voortgang(page);

  // Away (saved after 1.5 s) and back to where the book opened.
  await openNavigatie(page, 'Inhoud');
  await page.getByRole('button', { name: 'Tweede hoofdstuk' }).click();
  await expect.poll(() => inBeeld(page, 'Tweede hoofdstuk')).toBe(true);
  await page.waitForTimeout(2_000);
  await page.getByRole('button', { name: 'Terug naar waar je was' }).click();
  await expect.poll(() => voortgang(page)).toBe(start);
  await page.waitForTimeout(2_000);

  // The next opening is where Jaap went back to, not the chapter he looked at.
  await openBoek(page, boeken().gewoon, ZIN);
  await expect.poll(() => voortgang(page)).toBe(start);
  await expect.poll(() => inBeeld(page, ZIN)).toBe(true);
});

test('de tabs volgen het tabpatroon met pijltjes', async ({ page }) => {
  await openBegin(page);
  await openNavigatie(page, 'Inhoud');
  const inhoud = page.getByRole('tab', { name: 'Inhoud' });
  await inhoud.focus();
  await page.keyboard.press('ArrowRight');
  const markeringen = page.getByRole('tab', { name: /^Markeringen/ });
  await expect(markeringen).toBeFocused();
  await expect(markeringen).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel')).toContainText('Een noot van de agent.');
  await page.keyboard.press('ArrowLeft');
  await expect(inhoud).toHaveAttribute('aria-selected', 'true');
  // The arrows moved between tabs, not through the book.
  await expect.poll(() => inBeeld(page, ZIN)).toBe(true);
});

test.describe('smal', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('UI-gate: onderbalk, paneel, tabs en de weg terug op 320 px met 200% tekst', async ({
    page,
  }) => {
    await openBegin(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await toonBalken(page);
    await controleerActies(page, '.boven');
    await controleerActies(page, '.onder');
    await openNavigatie(page, 'Inhoud');
    await controleerActies(page, '.navigatie .balk');
    await controleerActies(page, '.navigatie .tabs');
    // Every row a whole tap target, nothing sticking out.
    const regels = await page.locator('.navigatie .regel').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { hoog: r.height >= 44, binnen: r.right <= document.documentElement.clientWidth };
      }),
    );
    expect(regels.length).toBeGreaterThan(0);
    expect(regels.every((r) => r.hoog && r.binnen)).toBe(true);
    await bewijs(page, 'smal-inhoud');
    await page.getByRole('tab', { name: /^Markeringen/ }).click();
    await controleerActies(page, '.navigatie .tabs');
    await bewijs(page, 'smal-markeringen');
    await page.getByRole('tab', { name: 'Inhoud' }).click();
    await page.getByRole('button', { name: 'Tweede hoofdstuk' }).click();
    await expect(page.getByRole('button', { name: 'Terug naar waar je was' })).toBeVisible();
    await controleerActies(page, '.terug');
    await bewijs(page, 'smal-terug');
    await page.getByRole('button', { name: 'Terug naar waar je was' }).click();
  });
});
