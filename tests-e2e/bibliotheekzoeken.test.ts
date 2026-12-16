// LZ-34: searching the whole library from the library page. A query that occurs in two books
// gives a group per book; a tap on a hit opens that book on the hit's section, searches on there
// with the in-book search of LZ-25 (hit bar, the way back) and leaves a clean address. A query
// the server finds as separate words opens at the part shown in the library.
// Offline: a clear message, no empty list. The field and its button pass the ui-action-layout
// gate at 320 px with 200% text. Screenshots for the PR in lz-34-bibliotheekzoeken/.
import { expect, test, type Page } from '@playwright/test';
import { bewijsPad, boeken, controleerActies, cspWacht, inBeeld, openBegin } from './hulp.ts';
import { E2E } from './omgeving.ts';

async function bewijs(page: Page, naam: string) {
  const project = test.info().project.name;
  if (project === 'webkit-iphone')
    await page.screenshot({ path: bewijsPad('lz-34-bibliotheekzoeken', naam) });
  else if (project === 'webkit-mac')
    await page.screenshot({ path: bewijsPad('lz-34-bibliotheekzoeken', `mac-${naam}`) });
}

const veld = (page: Page) => page.getByRole('searchbox', { name: 'Zoek in alle boeken' });
const balk = (page: Page) => page.getByRole('group', { name: 'Zoektreffers' });
const groep = (page: Page, titel: string) =>
  page.locator('.treffers h2', { hasText: titel }).locator('xpath=following-sibling::ol[1]');

async function openZoekveld(page: Page) {
  const knop = page.getByRole('button', { name: 'Zoek in alle boeken', exact: true });
  if (await knop.isVisible()) {
    await knop.click();
    await expect(veld(page)).toBeFocused();
  }
}

async function zoekOveral(page: Page, vraag: string) {
  await page.goto('/');
  await openZoekveld(page);
  await veld(page).fill(vraag);
  await page.getByRole('button', { name: 'Zoek', exact: true }).click();
}

/** The reader is open on the book with this id, done loading, the address without a query. */
async function inBoek(page: Page, id: string) {
  await expect(page).toHaveURL(new RegExp(`/boek/${id}$`));
  await expect(page.getByText('Boek laden…')).toBeHidden({ timeout: 15_000 });
}

/** Back to where this device was reading, so later tests open the book where they expect. */
async function terug(page: Page) {
  await page.getByRole('button', { name: 'Klaar met zoeken' }).click();
  await page.getByRole('button', { name: 'Terug naar waar je was' }).click();
  await expect(page.getByRole('button', { name: 'Terug naar waar je was' })).toHaveCount(0);
}

test('over twee boeken zoeken en een treffer in het juiste boek openen', async ({ page }) => {
  const csp = cspWacht(page);
  const { gewoon, noten } = boeken();
  // "Alinea 5." is in the first chapter of both books.
  await zoekOveral(page, 'alinea 5');
  await expect(page.locator('.zoekstatus')).toHaveText('2 treffers in 2 boeken');
  // A group per book, in the order of their best hit.
  expect((await page.locator('.treffers h2').allInnerTexts()).sort()).toEqual([
    'Gewoon boek',
    'Met noten',
  ]);
  const treffer = groep(page, 'Met noten').locator('a');
  await expect(treffer).toHaveCount(1);
  // The fragment as text, the matched words emphasised.
  await expect(treffer).toContainText('Wie leest');
  await expect(treffer.locator('mark').filter({ hasText: /^5$/ })).toHaveCount(1);
  await bewijs(page, 'treffers');

  await treffer.click();
  await inBoek(page, noten);
  await expect.poll(() => inBeeld(page, 'Alinea 5. Wie')).toBe(true);
  await expect(balk(page)).toContainText('1 van 1');
  await expect(page.getByRole('button', { name: 'Terug naar waar je was' })).toBeVisible();
  await bewijs(page, 'in-het-boek');
  await terug(page);

  // A hit later in a book: the reader opens on that section, not on the first.
  await zoekOveral(page, 'alinea 45');
  await expect(page.locator('.zoekstatus')).toHaveText('1 treffer in 1 boek');
  await groep(page, 'Gewoon boek').locator('a').click();
  await inBoek(page, gewoon);
  await expect.poll(() => inBeeld(page, 'Alinea 45. Wie')).toBe(true);
  await expect(balk(page)).toContainText('1 van 1');
  await terug(page);
  expect(csp).toEqual([]);
});

test('zoekwoorden verspreid over het fragment: de lezer opent bij de getoonde regel', async ({
  page,
}) => {
  const { gewoon } = boeken();
  await openBegin(page);
  const cfi = await page.locator('foliate-view').evaluate((view) => {
    return (view as unknown as { lastLocation: { cfi: string } }).lastLocation.cfi;
  });
  const opgeslagen = await page.request.put(`/api/boeken/${gewoon}/positie`, {
    headers: { Origin: E2E.origin },
    data: { cfi, fractie: 0 },
  });
  expect(opgeslagen.ok()).toBe(true);
  await zoekOveral(page, 'zoekanker slotwoord');
  await expect(page.locator('.zoekstatus')).toHaveText('1 treffer in 1 boek');
  const treffer = groep(page, 'Gewoon boek').locator('a');
  await expect(treffer).toContainText('op een regel met allerlei gewone woorden');
  expect(await treffer.getAttribute('href')).not.toContain('allerlei');
  await treffer.click();
  await inBoek(page, gewoon);
  await expect.poll(() => inBeeld(page, 'Zoekanker op een regel')).toBe(true);
  await expect(page.getByRole('button', { name: 'Terug naar waar je was' })).toBeVisible();
  await page.getByRole('button', { name: 'Terug naar waar je was' }).click();
  await expect(page.getByRole('button', { name: 'Terug naar waar je was' })).toHaveCount(0);
  await expect.poll(() => inBeeld(page, 'Het zijn is het zijn')).toBe(true);
});

test('niets gevonden en offline zeggen dat, zonder lege lijst', async ({ page, context }) => {
  await zoekOveral(page, 'xyzzy');
  await expect(page.locator('.zoekstatus')).toHaveText('Niets gevonden voor “xyzzy”.');
  await expect(page.locator('.treffers')).toHaveCount(0);

  await context.setOffline(true);
  await veld(page).fill('alinea 5');
  await page.getByRole('button', { name: 'Zoek', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(
    'Zoeken in alle boeken kan alleen met verbinding met de server.',
  );
  await expect(page.locator('.treffers')).toHaveCount(0);
  await bewijs(page, 'offline');
  await context.setOffline(false);

  // An emptied field takes the message and the hits away.
  await veld(page).fill('');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test.describe('smal', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('UI-gate: zoekveld en treffers op 320 px met 200% tekst', async ({ page }) => {
    await page.goto('/');
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await openZoekveld(page);
    await controleerActies(page, '.zoekveld');
    await veld(page).fill('alinea 5');
    await page.getByRole('button', { name: 'Zoek', exact: true }).click();
    await expect(page.locator('.zoekstatus')).toHaveText('2 treffers in 2 boeken');
    await controleerActies(page, '.zoekveld');
    const regels = await page.locator('.treffer').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { hoog: r.height >= 44, binnen: r.right <= document.documentElement.clientWidth };
      }),
    );
    expect(regels.length).toBe(2);
    expect(regels.every((r) => r.hoog && r.binnen)).toBe(true);
    await page.locator('.treffers h2').first().scrollIntoViewIfNeeded();
    await bewijs(page, 'smal');
  });
});
