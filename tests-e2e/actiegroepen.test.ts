// ui-action-layout gate (LZ-5): every action group of the reader at 320 CSS px with 200% text.
// Whole labels, no word broken inside, targets of 44 × 44 px, no horizontal overflow. The
// iPhone project also saves screenshots for the PR in lz-5-ui-gate/ and lz-7-offline/ under
// .scratch/e2e-bewijs/, or elsewhere with LEZER_BEWIJS=<dir> (omgeving.ts).
import { expect, test, type Page } from '@playwright/test';
import { bewijsPad, boeken, controleerActies, openBoek, selecteer, toonBalken } from './hulp.ts';
import { E2E } from './omgeving.ts';

test.use({ viewport: { width: 320, height: 640 } });

const GROOT = 'html { font-size: 200% !important; }';

async function groot(page: Page) {
  await page.addStyleTag({ content: GROOT });
}

/** Viewport screenshot for the PR, after scrolling the button `inBeeld` into view. */
async function bewijs(page: Page, naam: string, inBeeld?: string) {
  if (test.info().project.name !== 'webkit-iphone') return;
  if (inBeeld) await page.getByRole('button', { name: inBeeld }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: bewijsPad('lz-5-ui-gate', naam) });
}

test('koppel en apparaten', async ({ browser, page }) => {
  const leeg = await browser.newContext({
    locale: 'nl-NL',
    storageState: { cookies: [], origins: [] },
    viewport: { width: 320, height: 640 },
  });
  const koppel = await leeg.newPage();
  await koppel.goto(`${E2E.origin}/koppel`);
  await groot(koppel);
  await controleerActies(koppel, 'form .acties');
  await bewijs(koppel, 'koppel');
  await leeg.close();

  await page.goto('/apparaten');
  await groot(page);
  await controleerActies(page, '.rij');
  // The confirmation of a device that is not this one.
  await page
    .locator('.rij', { hasText: 'Telefoon' })
    .getByRole('button', { name: 'Ontkoppel' })
    .click();
  await controleerActies(page, '.rij');
  await bewijs(page, 'apparaten-bevestigen', 'Ja, ontkoppel');
  await page.getByRole('button', { name: 'Nee' }).click();
});

test('mobiele bibliotheekkop: één rij, opties pas na openen, hele labels bij 200% tekst', async ({
  page,
}, info) => {
  await page.addInitScript(() =>
    localStorage.setItem('lezer.leesinstellingen', JSON.stringify({ kleur: 'donker' })),
  );
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const titel = page.getByRole('heading', { name: 'Bibliotheek' });
  const meer = page.getByRole('button', { name: 'Meer', exact: true });
  const zoek = page.getByRole('button', { name: 'Zoek in alle boeken', exact: true });
  const zoekveld = page.getByRole('searchbox');
  const apparaatlink = page.getByRole('link', { name: 'Apparaten', exact: true });
  const plank = page.locator('.plank');
  await expect(zoekveld).toBeHidden();
  await expect(apparaatlink).toBeHidden();
  await expect(zoek).toHaveAttribute('aria-expanded', 'false');
  await expect(meer).toHaveAttribute('aria-expanded', 'false');
  const kopvak = (await page.locator('.kop').boundingBox())!;
  expect(kopvak.height).toBeLessThanOrEqual(50);
  expect((await plank.boundingBox())!.y - (kopvak.y + kopvak.height)).toBeLessThan(20);
  await controleerActies(page, '.kop');
  const foto = async (naam: string) => {
    if (info.project.name === 'webkit-iphone')
      await page.screenshot({ path: bewijsPad('lz-69-mobiel', naam), scale: 'css' });
  };
  await foto('gesloten-320');

  await groot(page);
  await expect(titel).toBeVisible();
  await controleerActies(page, '.kop');
  await zoek.click();
  await expect(zoekveld).toBeFocused();
  await expect(page.locator('.zoeklabel')).toBeVisible();
  await controleerActies(page, '.zoekveld');
  await foto('zoeken-320-200');

  await meer.click();
  await expect(zoekveld).toBeHidden();
  await expect(meer).toHaveAttribute('aria-expanded', 'true');
  await expect(apparaatlink).toHaveCSS('text-decoration-line', 'none');
  await expect(page.getByRole('link', { name: 'Instellingen' })).toHaveAttribute(
    'href',
    '/instellingen',
  );
  await controleerActies(page, 'main');
  const filterknop = page.getByRole('button', { name: 'Boeken filteren' });
  await filterknop.scrollIntoViewIfNeeded();
  await foto('meer-320-200');
  await filterknop.click();
  await expect(page.getByRole('group', { name: 'Boeken filteren' })).toBeVisible();
  await meer.click();
  await expect(filterknop).toBeHidden();
  await meer.click();
  const instellingen = page.getByRole('link', { name: 'Instellingen' });
  await instellingen.focus();
  await page.keyboard.press('Tab');
  // Safari with limited keyboard navigation uses Option-Tab to include links.
  if (!(await apparaatlink.evaluate((link) => document.activeElement === link))) {
    await instellingen.focus();
    await page.keyboard.press('Alt+Tab');
  }
  await expect(apparaatlink).toBeFocused();
  await expect(apparaatlink).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/apparaten$/);
});

test('lezer: kop, onderbalk, verder-melding, markeerbalk en paneel', async ({ page, request }) => {
  const { gewoon, anderApparaat } = boeken();
  const { annotaties } = await (
    await request.get(`/api/boeken/${gewoon}/annotaties`, {
      headers: { Authorization: `Bearer ${E2E.agentToken}` },
    })
  ).json();
  const verder = annotaties.find((a: { auteur: string }) => a.auteur === 'agent:claude');

  const frame = await openBoek(page, gewoon, 'Het zijn is het zijn');
  // openBoek may have paged back: that move is saved 1.5 s later, or by the reload below, and
  // would then land after the other device's and make this device the newest. Let it land.
  await page.waitForTimeout(2_000);
  // The other device moves on now, so the next opening offers it.
  await request.put(`/api/boeken/${gewoon}/positie`, {
    headers: { Authorization: `Bearer ${anderApparaat}` },
    data: { cfi: verder.cfi, fractie: 0.6 },
  });
  await page.reload();
  await expect(page.getByText(/Op Telefoon was je verder/)).toBeVisible();
  await groot(page);
  await toonBalken(page);
  await controleerActies(page, '.boven');
  await toonBalken(page);
  await controleerActies(page, '.onder');
  await controleerActies(page, '.verder');
  await bewijs(page, 'lezer-verder');
  await page.getByRole('button', { name: 'Blijf hier' }).click();

  const boek = await openBoek(page, gewoon, 'Het zijn is het zijn').catch(() => frame);
  await groot(page);
  await selecteer(boek, 'niet zelf een zijnde');
  await expect(page.getByRole('button', { name: 'Markeer', exact: true })).toBeVisible();
  await controleerActies(page, '.markeerbalk');
  await expect(page.getByRole('button', { name: 'Vraag' })).toBeEnabled();
  // Four actions since LZ-62: at 200% they do not fit on one line, so whole buttons wrap.
  const knoppen = page.locator('.markeerbalk .acties .knop');
  await expect(knoppen).toHaveText(['Markeer', 'Noot', 'Vraag', 'Opzoeken']);
  const rijen = new Set(
    (await knoppen.evaluateAll((k) => k.map((el) => el.getBoundingClientRect().top))).map(
      Math.round,
    ),
  );
  expect(rijen.size).toBeGreaterThan(1);
  await bewijs(page, 'lezer-markeerbalk');

  await page.getByRole('button', { name: 'Noot' }).click();
  await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible();
  await expect(page.locator('textarea[id^="noot-"]')).toBeFocused();
  await controleerActies(page, '.paneel');
  await bewijs(page, 'lezer-paneel');
  await page.getByRole('button', { name: 'Verwijder markering' }).click();
  await controleerActies(page, '.paneel');
  await bewijs(page, 'lezer-paneel-verwijderen', 'Ja, verwijder');
  await page.getByRole('button', { name: 'Ja, verwijder' }).click();
  await expect(page.getByRole('heading', { name: 'Markering' })).toBeHidden();
});

test('lezer offline (LZ-7): statusregel en paneel van een wachtende markering', async ({
  page,
  context,
  request,
}, info) => {
  const { gewoon } = boeken();
  const zin = info.project.name === 'webkit-iphone' ? 'Alinea 7. Wie leest' : 'Alinea 8. Wie leest';
  const boek = await openBoek(page, gewoon, 'Het zijn is het zijn');
  await context.setOffline(true);
  await groot(page);
  await selecteer(boek, zin);
  await page.getByRole('button', { name: 'Noot' }).click();
  await expect(page.locator('.sync')).toHaveText('1 wijziging wacht op verbinding.');
  await expect(page.getByText('Jij · nog niet op de server')).toBeVisible();
  await toonBalken(page);
  await controleerActies(page, '.boven');
  await controleerActies(page, '.paneel');
  if (info.project.name === 'webkit-iphone')
    await page.screenshot({ path: bewijsPad('lz-7-offline', 'lezer-offline-paneel') });
  await page.getByRole('button', { name: 'Sluit' }).click();
  await toonBalken(page);
  await controleerActies(page, '.onder');
  if (info.project.name === 'webkit-iphone')
    await page.screenshot({ path: bewijsPad('lz-7-offline', 'lezer-offline-status') });

  await context.setOffline(false);
  await expect(page.locator('.sync')).toHaveCount(0, { timeout: 30_000 });
  const { annotaties } = await (
    await request.get(`/api/boeken/${gewoon}/annotaties`, {
      headers: { Authorization: `Bearer ${E2E.agentToken}` },
    })
  ).json();
  const markering = annotaties.find((a: { citaat: { exact: string } }) => a.citaat.exact === zin);
  expect(markering).toBeTruthy();
  await request.delete(`/api/annotaties/${markering.id}`, { headers: { Origin: E2E.origin } });
});
