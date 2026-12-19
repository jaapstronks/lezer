import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { maakEpub } from '../tests/helpers/epub.ts';
import { TAAL_COOKIE, teksten } from '../src/i18n/taal.ts';
import type { Plankboek } from '../src/lib/plank.ts';
import { bewijsPad, boekFrame, controleerActies, selecteer, toonBalken } from './hulp.ts';
import { E2E } from './omgeving.ts';

test.describe('missing book', () => {
  // Intercept the live shelf response; a service worker could fetch it out of sight of page.route.
  test.use({ serviceWorkers: 'block' });

  test('a missing book returns a 404 in the paired device language', async ({
    page,
    context,
  }, info) => {
    const taal = info.project.name === 'webkit-iphone' ? 'nl' : 'en';
    const id = randomUUID();
    const pad = `/boek/${id}`;
    const bericht = teksten[taal].fouten.boekNietGevonden;
    await context.addCookies([{ name: TAAL_COOKIE, value: taal, url: E2E.origin }]);

    const rechtstreeks = await page.goto(pad);
    expect(rechtstreeks?.status()).toBe(404);
    await expect(page.locator('html')).toHaveAttribute('lang', taal);
    await expect(page.getByText(bericht, { exact: true })).toBeVisible();

    // Model a stale shelf snapshot containing a book that is already gone on the server.
    // A live refresh replaces the shelf data, so editing the DOM of an arbitrary tile races
    // with that refresh. Supply the stale entry as shelf data, including on later refreshes.
    const verdwenen: Plankboek = {
      id,
      titel: 'Removed test book',
      auteur: '',
      taal: 'en',
      genre: 'onbekend',
      status: 'ongelezen',
      fractie: null,
      omslag: 0,
    };
    let doorlaten: () => void = () => {};
    const vastgehouden = new Promise<void>((r) => (doorlaten = r));
    await page.route('**/api/plank', async (route) => {
      const response = await route.fetch();
      const { boeken } = (await response.json()) as { boeken: Plankboek[] };
      await vastgehouden;
      await route.fulfill({ response, json: { boeken: [verdwenen, ...boeken] } });
    });
    const plankverzoek = page.waitForRequest(E2E.origin + '/api/plank');
    const tegel = page.locator(`a[href="${pad}"]`);
    try {
      await page.goto('/');
      await plankverzoek;
      // The refresh is in flight, but the server-rendered shelf has no such link yet.
      await expect(page.locator('a[href^="/boek/"]').first()).toBeVisible();
      await expect(tegel).toHaveCount(0);
    } finally {
      doorlaten();
    }
    await expect(tegel).toBeVisible();
    const navigatie = page.waitForResponse(
      (res) => res.url() === E2E.origin + pad && res.request().isNavigationRequest(),
    );
    await tegel.click();
    expect((await navigatie).status()).toBe(404);
    await expect(page).toHaveURL(E2E.origin + pad);
    await expect(page.locator('html')).toHaveAttribute('lang', taal);
    await expect(page.getByText(bericht, { exact: true })).toBeVisible();

    // API requests still use the language header, with Dutch as the default.
    const apiPad = `/api/boeken/${id}`;
    for (const header of [undefined, 'en'] as const) {
      const res = await page.request.get(apiPad, {
        headers: header ? { 'x-lezer-taal': header } : {},
      });
      expect(res.status()).toBe(404);
      expect(await res.json()).toEqual({
        fout: {
          code: 'niet_gevonden',
          bericht: teksten[header ?? 'nl'].fouten.boekNietGevonden,
        },
      });
    }
  });
});

test('pair, import, highlight, and reopen offline in the device language', async ({
  browser,
}, info) => {
  const taal = info.project.name === 'webkit-iphone' ? 'nl' : 'en';
  const { copy } = teksten[taal];
  const context = await browser.newContext({
    locale: taal === 'nl' ? 'nl-NL' : 'en-GB',
    storageState: { cookies: [], origins: [] },
    viewport: { width: 320, height: 640 },
  });
  const page = await context.newPage();
  const groot = () => page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  const foto = (naam: string) =>
    page.screenshot({ path: bewijsPad('lz-87-taal', taal + '-' + naam) });
  try {
    await page.goto(E2E.origin + '/koppel');
    await expect(page.locator('html')).toHaveAttribute('lang', taal);
    await expect(page.getByRole('heading', { name: copy.koppel.titel })).toBeVisible();
    await groot();
    await controleerActies(page, 'form .acties');
    await foto('pair');
    const tikvlak = (await page.locator('#taal').boundingBox())!;
    expect(tikvlak.height).toBeGreaterThanOrEqual(44);
    const kiezer = page.locator('#taal');
    await kiezer.selectOption(taal === 'nl' ? 'en' : 'nl');
    await expect(page.locator('html')).toHaveAttribute('lang', taal === 'nl' ? 'en' : 'nl');
    await kiezer.selectOption(taal);
    await page.getByLabel(copy.koppel.naam).fill('Language test ' + taal);
    await page.getByLabel(copy.koppel.token).fill(E2E.koppelToken);
    await page.getByRole('button', { name: copy.koppel.knop, exact: true }).click();
    await expect(page.getByRole('heading', { name: copy.bibliotheek.titel })).toBeVisible();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await page.reload();
    await groot();
    const meer = page.getByRole('button', { name: copy.bibliotheek.meer, exact: true });
    if (await meer.isVisible()) await meer.click();
    await controleerActies(page, 'main');
    const titel = 'Language fixture ' + taal;
    const zin = 'A small boat sailed across the quiet lake.';
    await page.getByLabel(copy.bibliotheek.toevoegen).setInputFiles({
      name: 'language.epub',
      mimeType: 'application/epub+zip',
      buffer: Buffer.from(
        await maakEpub({
          titel,
          hoofdstukken: [{ titel: 'Chapter', body: `<p>${zin} A bird flew overhead.</p>` }],
        }),
      ),
    });
    const tegel = page.getByRole('link', { name: titel, exact: false });
    await expect(tegel).toBeVisible();
    await expect(tegel).toHaveCSS('text-decoration-line', 'none');
    await expect(tegel.locator('.bestemming')).toBeVisible();
    await page.getByLabel(copy.bibliotheek.toevoegen).setInputFiles({
      name: 'invalid.epub',
      mimeType: 'application/epub+zip',
      buffer: Buffer.from('not an EPUB'),
    });
    await expect(page.getByRole('alert')).toContainText(teksten[taal].fouten.geenEpub);
    await foto('library');
    // WebKit's keyboard navigation includes links via Option-Tab when full keyboard
    // access is disabled. Reach the tile with the keyboard to check :focus-visible.
    await tegel.focus();
    await page.keyboard.press('Alt+Tab');
    await page.keyboard.press('Alt+Shift+Tab');
    if (!(await tegel.evaluate((link) => document.activeElement === link))) {
      await tegel.focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
    }
    await expect(tegel).toBeFocused();
    await expect(tegel).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press('Enter');
    const frame = await boekFrame(page, zin);
    await groot();
    await toonBalken(page);
    await controleerActies(page, '.boven');
    await controleerActies(page, '.onder');
    await selecteer(frame, zin);
    await controleerActies(page, '.markeerbalk');
    await foto('highlight');
    await page.getByRole('button', { name: copy.lezer.noot, exact: true }).click();
    await expect(page.getByRole('heading', { name: copy.paneel.titel })).toBeVisible();
    await page.locator('textarea[id^="noot-"]').fill('A [link](https://example.org/).');
    await page.getByRole('button', { name: copy.paneel.bewaarNoot }).click();
    await expect(page.getByRole('link', { name: 'link' }).locator('.linktekst')).toHaveCSS(
      'text-decoration-line',
      'underline',
    );
    await controleerActies(page, '.paneel');
    await foto('note');
    await page.reload();
    await boekFrame(page, zin);
    await context.setOffline(true);
    await page.reload();
    await boekFrame(page, zin);
    await expect(page.locator('html')).toHaveAttribute('lang', taal);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: copy.bibliotheek.titel })).toBeVisible();
    await page.goto('/apparaten');
    await expect(
      page.getByRole('heading', { name: taal === 'nl' ? 'Geen verbinding' : 'No connection' }),
    ).toBeVisible();
    await context.setOffline(false);
    await page.goto('/instellingen');
    await groot();
    await expect(page.locator('#taal')).toHaveValue(taal);
    await controleerActies(page, 'main');
    await foto('settings');
    const ander = taal === 'nl' ? 'en' : 'nl';
    await page.locator('#taal').selectOption(ander);
    await expect(page.locator('html')).toHaveAttribute('lang', ander);
    // Library and book pages are still stored in the first language.
    await context.setOffline(true);
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: teksten[ander].copy.bibliotheek.titel }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', ander);
    await context.setOffline(false);
    await page.goto('/instellingen');
    await expect(page.locator('#taal')).toHaveValue(ander);
  } finally {
    await context.close();
  }
});
