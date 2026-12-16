// LZ-26: bookmarks. Bladwijzer under the book sets one on the page you are on (the button is
// then pressed); after a reload it is in the Bladwijzers tab of the navigation panel, and a tap
// there goes back to the same place. Haal weg removes it. The button, the tab and a bookmark's
// row pass the ui-action-layout gate at 320 px with 200% text. Saves screenshots for the PR in
// lz-26-bladwijzers/ under the evidence folder (omgeving.ts).
import { expect, test, type Page } from '@playwright/test';
import {
  bewijsPad,
  boeken,
  controleerActies,
  cspWacht,
  inBeeld,
  openBegin,
  toonBalken,
  voortgang,
} from './hulp.ts';
import { E2E } from './omgeving.ts';

const HOOFDSTUK = 'Een markering zonder noot is een vraag die nog niet gesteld is.';

// Every test starts without bookmarks, also after an earlier one failed halfway.
test.beforeEach(async ({ request }) => {
  const { bladwijzers } = await (
    await request.get(`/api/boeken/${boeken().gewoon}/bladwijzers`, {
      headers: { Authorization: `Bearer ${E2E.agentToken}` },
    })
  ).json();
  for (const b of bladwijzers as { id: string }[])
    await request.delete(`/api/bladwijzers/${b.id}`, { headers: { Origin: E2E.origin } });
});

async function bewijs(page: Page, naam: string) {
  if (test.info().project.name === 'webkit-iphone')
    await page.screenshot({ path: bewijsPad('lz-26-bladwijzers', naam) });
}

const knop = (page: Page) => page.getByRole('button', { name: 'Bladwijzer', exact: true });

async function naarTweedeHoofdstuk(page: Page) {
  await toonBalken(page);
  await page.getByRole('button', { name: 'Inhoud', exact: true }).click();
  await page.getByRole('tab', { name: 'Inhoud' }).click();
  await page.getByRole('button', { name: 'Tweede hoofdstuk' }).click();
  await expect.poll(() => inBeeld(page, HOOFDSTUK)).toBe(true);
  await page.locator('.terug').getByRole('button', { name: 'Blijf hier' }).click();
}

async function openBladwijzers(page: Page) {
  await toonBalken(page);
  await page.getByRole('button', { name: 'Inhoud', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'In dit boek' })).toBeFocused();
  await page.getByRole('tab', { name: /^Bladwijzers/ }).click();
}

test('een bladwijzer zetten, na herladen terugvinden, ernaartoe springen en weghalen', async ({
  page,
}) => {
  const csp = cspWacht(page);
  await openBegin(page);
  await expect(knop(page)).toHaveAttribute('aria-pressed', 'false');

  await naarTweedeHoofdstuk(page);
  await toonBalken(page);
  await knop(page).click();
  await expect(knop(page)).toHaveAttribute('aria-pressed', 'true');
  const plek = await voortgang(page);
  await bewijs(page, 'gezet');

  // A fresh load of the page, at the start of the book: the bookmark comes from the server, and
  // the button is not pressed there.
  await openBegin(page);
  await expect(knop(page)).toHaveAttribute('aria-pressed', 'false');

  await openBladwijzers(page);
  await expect(page.getByRole('tab', { name: 'Bladwijzers (1)' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const rij = page.locator('.navigatie .bladwijzer');
  await expect(rij).toHaveCount(1);
  await expect(rij).toContainText('Een markering zonder noot');
  await expect(rij).toContainText(plek!);
  await expect(page.locator('.navigatie h3')).toHaveText('Tweede hoofdstuk');
  await bewijs(page, 'lijst');

  await rij.locator('.regel').click();
  await expect(page.locator('.navigatie')).toHaveCount(0);
  // The same place: the page that begins where the bookmark is (the percentage may differ by a
  // page, since the way-back bar above the book takes a line of the layout).
  await expect.poll(() => inBeeld(page, HOOFDSTUK)).toBe(true);
  await expect(knop(page)).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.terug').getByRole('button', { name: 'Blijf hier' }).click();

  // Haal weg in the list; then the button is no longer pressed.
  await openBladwijzers(page);
  await page.getByRole('button', { name: /^Haal weg: bladwijzer bij/ }).click();
  await expect(page.locator('.navigatie .bladwijzer')).toHaveCount(0);
  await expect(page.getByText('Nog geen bladwijzers in dit boek.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(knop(page)).toHaveAttribute('aria-pressed', 'false');

  // The button takes a bookmark away too.
  await toonBalken(page);
  await knop(page).click();
  await expect(knop(page)).toHaveAttribute('aria-pressed', 'true');
  await toonBalken(page);
  await knop(page).click();
  await expect(knop(page)).toHaveAttribute('aria-pressed', 'false');

  // Back to the start for the next test (openBegin from the second chapter can lose its jump
  // to a page turn), and let that position be saved.
  await toonBalken(page);
  await page.getByRole('button', { name: 'Inhoud', exact: true }).click();
  await page.getByRole('tab', { name: 'Inhoud' }).click();
  await page.getByRole('button', { name: 'Eerste hoofdstuk' }).click();
  await page.locator('.terug').getByRole('button', { name: 'Blijf hier' }).click();
  await page.waitForTimeout(2_000);

  expect(csp).toEqual([]);
});

test.describe('smal', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('UI-gate: knop Bladwijzer, tab en rij met Haal weg op 320 px met 200% tekst', async ({
    page,
  }) => {
    await openBegin(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await toonBalken(page);
    await knop(page).click();
    await expect(knop(page)).toHaveAttribute('aria-pressed', 'true');
    await toonBalken(page);
    await controleerActies(page, '.onder');
    await bewijs(page, 'smal-onderbalk');
    await openBladwijzers(page);
    // The opening words of the first page, also there.
    await expect(page.locator('.navigatie .bladwijzer')).toContainText('Eerste hoofdstuk Het zijn');
    await controleerActies(page, '.navigatie .tabs');
    await controleerActies(page, '.navigatie .bladwijzer');
    const regel = await page
      .locator('.navigatie .bladwijzer .regel')
      .evaluate((el) => el.getBoundingClientRect().height);
    expect(regel).toBeGreaterThanOrEqual(44);
    await bewijs(page, 'smal-bladwijzers');
    await page.getByRole('button', { name: /^Haal weg: bladwijzer bij/ }).click();
    await expect(page.locator('.navigatie .bladwijzer')).toHaveCount(0);
  });
});
