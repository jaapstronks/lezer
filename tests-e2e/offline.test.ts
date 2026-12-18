// LZ-7 in WebKit: offline reading and marking. A mark made without a connection waits on the
// device, survives a reload, and reaches the server once the connection is back; a book opened
// before opens again offline from the service worker's copy; a page that was never stored
// gives the offline page, never a stale copy of /koppel.
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { boeken, boekFrame, openBoek, selecteer, toonBalken } from './hulp.ts';
import { E2E } from './omgeving.ts';

const agent = { Authorization: `Bearer ${E2E.agentToken}` };

async function opServer(request: APIRequestContext, boek: string, exact: string) {
  const { annotaties } = await (
    await request.get(`/api/boeken/${boek}/annotaties`, { headers: agent })
  ).json();
  return (annotaties as { id: string; citaat: { exact: string }; auteur: string }[]).find(
    (a) => a.citaat.exact === exact && a.auteur === 'jaap',
  );
}

/**
 * Waits until the service worker controls the page, then loads the library once more through
 * it: what a controlled page fetches gets stored (the first visit was not yet controlled).
 */
async function metServiceWorker(page: Page) {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
  await page.reload();
}

test('a mark made offline waits on the device and reaches the server once online', async ({
  page,
  context,
  request,
}, info) => {
  const { gewoon } = boeken();
  // One phrase per project: both run against the same server.
  const zin = info.project.name === 'webkit-iphone' ? 'Alinea 3. Wie leest' : 'Alinea 4. Wie leest';
  const frame = await openBoek(page, gewoon, 'Het zijn is het zijn');

  await context.setOffline(true);
  await selecteer(frame, zin);
  await page.getByRole('button', { name: 'Markeer', exact: true }).click();
  await expect(page.locator('.sync')).toHaveText('1 wijziging wacht op verbinding.');
  expect(await opServer(request, gewoon, zin)).toBeUndefined();

  await context.setOffline(false);
  await expect.poll(() => opServer(request, gewoon, zin), { timeout: 30_000 }).toBeTruthy();
  await expect(page.locator('.sync')).toHaveCount(0);

  const markering = await opServer(request, gewoon, zin);
  const weg = await request.delete(`/api/annotaties/${markering!.id}`, {
    headers: { Origin: E2E.origin },
  });
  expect(weg.status()).toBe(200);
});

test('offline the library and a book opened before still open, and an offline mark survives a reload', async ({
  page,
  context,
  request,
}, info) => {
  const { gewoon } = boeken();
  const zin = info.project.name === 'webkit-iphone' ? 'Alinea 5. Wie leest' : 'Alinea 6. Wie leest';
  await metServiceWorker(page);
  // Opened once with a connection: the page and the EPUB are now stored on this device.
  await openBoek(page, gewoon, 'Het zijn is het zijn');

  await context.setOffline(true);
  await page.reload();
  const frame = await boekFrame(page, 'Het zijn is het zijn');
  await selecteer(frame, zin);
  await page.getByRole('button', { name: 'Markeer', exact: true }).click();
  await expect(page.locator('.sync')).toHaveText('1 wijziging wacht op verbinding.');

  // Still there after a reload without a connection: the queue lives in IndexedDB.
  await page.reload();
  await boekFrame(page, 'Het zijn is het zijn');
  await expect(page.locator('.sync')).toHaveText('1 wijziging wacht op verbinding.');

  // Searching needs no connection: foliate searches the stored book (LZ-25).
  await toonBalken(page);
  await page.getByRole('button', { name: 'Zoek', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Zoekwoorden' }).fill('alinea 2');
  await page.getByRole('searchbox', { name: 'Zoekwoorden' }).press('Enter');
  await expect(page.locator('.zoeken .status')).toHaveText('11 treffers');

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Bibliotheek' })).toBeVisible();
  // Never stored: the offline page, not a copy of something else.
  await page.goto('/apparaten');
  await expect(page.getByRole('heading', { name: 'Geen verbinding' })).toBeVisible();
  await page.goto('/koppel');
  await expect(page.getByRole('heading', { name: 'Geen verbinding' })).toBeVisible();

  await context.setOffline(false);
  await page.goto(`/boek/${gewoon}`);
  await expect.poll(() => opServer(request, gewoon, zin), { timeout: 30_000 }).toBeTruthy();
  const markering = await opServer(request, gewoon, zin);
  const weg = await request.delete(`/api/annotaties/${markering!.id}`, {
    headers: { Origin: E2E.origin },
  });
  expect(weg.status()).toBe(200);
});

test('a paired device that reaches /koppel from another site keeps what it stored', async ({
  page,
}) => {
  const { gewoon } = boeken();
  await metServiceWorker(page);
  await openBoek(page, gewoon, 'Het zijn is het zijn');
  const opgeslagen = () =>
    page.evaluate(async () => (await (await caches.open('lezer-data')).keys()).length);
  await expect.poll(opgeslagen).toBeGreaterThan(0);

  // The device cookie is SameSite=Strict: a link on another site arrives without it, so the
  // server renders /koppel although this device is paired. The page asks the server itself
  // (same origin, with the cookie) before it deletes anything, and goes on to the library.
  await page.route('http://elders.test/', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><a href="${E2E.origin}/koppel">naar de lezer</a>`,
    }),
  );
  await page.goto('http://elders.test/');
  await page.getByRole('link', { name: 'naar de lezer' }).click();
  await expect(page.getByRole('heading', { name: 'Bibliotheek' })).toBeVisible();
  expect(await opgeslagen()).toBeGreaterThan(0);
});

test('an unpaired device gets /koppel from the server, and /koppel deletes what was stored', async ({
  browser,
}, info) => {
  // /api/koppel allows five pairings a minute for everyone together: the global setup pairs
  // two and lezer.test.ts one per project, so this one pairs only once per run.
  test.skip(info.project.name !== 'webkit-iphone', 'one extra pairing per run');
  const { gewoon } = boeken();
  // A device of its own, so unpairing it does not touch the session of the other tests.
  const context = await browser.newContext({
    locale: 'nl-NL',
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await page.goto(`${E2E.origin}/koppel`);
  await page.getByLabel('Naam van dit apparaat').fill('Ontkoppeltest');
  await page.getByLabel('Koppeltoken').fill(E2E.koppelToken);
  await page.getByRole('button', { name: 'Koppel' }).click();
  await expect(page.getByRole('heading', { name: 'Bibliotheek' })).toBeVisible();
  await metServiceWorker(page);
  await openBoek(page, gewoon, 'Het zijn is het zijn');
  const opgeslagen = () =>
    page.evaluate(async () => (await (await caches.open('lezer-data')).keys()).length);
  await expect.poll(opgeslagen).toBeGreaterThan(0);

  // Unpair this device from its own page.
  await page.goto(`${E2E.origin}/apparaten`);
  const rij = page.getByRole('listitem').filter({ hasText: 'Ontkoppeltest' });
  await rij.getByRole('button', { name: 'Ontkoppel' }).click();
  await page.getByRole('button', { name: 'Ja, ontkoppel' }).click();
  await expect(page).toHaveURL(/\/koppel$/);

  // With a connection the server decides: the stored book page is not served.
  await page.goto(`${E2E.origin}/boek/${gewoon}`);
  await expect(page).toHaveURL(/\/koppel\?terug=/);
  await expect.poll(opgeslagen).toBe(0);
  await context.close();
});
