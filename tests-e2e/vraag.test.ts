// LZ-6 in WebKit: a question at a mark. The server's worker starts the fake claude of the unit
// tests (playwright.config.ts), which answers through the lezer MCP; the answer reaches the open
// panel over the live channel. A failed question offers "Opnieuw vragen". The link of the push
// arrives from outside without the SameSite=Strict cookie and still lands on the mark, via
// /koppel; offline it opens the stored book. Action groups at 320 px with 200% text
// (ui-action-layout), with screenshots for the PR in lz-6-vraag/ under .scratch/e2e-bewijs/, or
// elsewhere with LEZER_BEWIJS=<dir> (omgeving.ts).
import { expect, test, type Page } from '@playwright/test';
import { bewijsPad, boeken, controleerActies, openBoek, selecteer } from './hulp.ts';
import { E2E } from './omgeving.ts';

test.use({ viewport: { width: 320, height: 640 } });

const groot = (page: Page) => page.addStyleTag({ content: 'html { font-size: 200% !important; }' });

async function bewijs(page: Page, naam: string, inBeeld?: string) {
  if (test.info().project.name !== 'webkit-iphone') return;
  if (inBeeld) await page.getByRole('button', { name: inBeeld }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: bewijsPad('lz-6-vraag', naam) });
}

/** A different paragraph per project, so the two runs do not share a mark. */
const alinea = (n: number) =>
  `Alinea ${test.info().project.name === 'webkit-iphone' ? n : n + 1}. Wie leest`;

async function vraagBijSelectie(page: Page, zin: string, vraag: string) {
  const boek = await openBoek(page, boeken().gewoon, zin);
  await groot(page);
  await selecteer(boek, zin);
  await expect(page.getByRole('button', { name: 'Vraag' })).toBeEnabled();
  await controleerActies(page, '.markeerbalk');
  await bewijs(page, 'markeerbalk');
  await page.getByRole('button', { name: 'Vraag' }).click();
  await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible();
  await expect(page.locator('textarea[id^="bericht-"]')).toBeFocused();
  await controleerActies(page, '.paneel');
  await bewijs(page, 'paneel-vraag', 'Vraag de agent');
  await page.locator('textarea[id^="bericht-"]').fill(vraag);
  await page.getByRole('button', { name: 'Vraag de agent' }).click();
}

/** Opens a mark by its link (as `lezer open` and the push do) and asks a question there. */
async function vraagBijMarkering(page: Page, id: string, vraag: string) {
  await page.goto(`/boek/${boeken().gewoon}?annotatie=${id}`);
  await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible({ timeout: 20_000 });
  await groot(page);
  await page.locator('textarea[id^="bericht-"]').fill(vraag);
  await page.getByRole('button', { name: 'Vraag de agent' }).click();
}

async function markeringVanAgent(request: any, zin: string): Promise<string> {
  const res = await request.post('/api/annotaties', {
    // An agent name of its own: other tests look for the first mark of agent:claude.
    headers: { Authorization: `Bearer ${E2E.agentToken}`, 'X-Lezer-Agent': 'e2e-vraag' },
    data: { boek: boeken().gewoon, citaat: { exact: zin } },
  });
  expect(res.ok()).toBe(true);
  return (await res.json()).annotatie.id;
}

test('Vraag: the panel opens at the message field, the answer lands in the thread', async ({
  page,
}) => {
  await vraagBijSelectie(page, alinea(1), 'Wat bedoelt de schrijver hier?');
  await expect(page.locator('.bericht-vraag')).toContainText('Wat bedoelt de schrijver hier?');
  const antwoord = page.locator('.bericht-antwoord');
  await expect(antwoord).toContainText('Antwoord op: Wat bedoelt de schrijver hier?', {
    timeout: 30_000,
  });
  await expect(antwoord).toContainText('Agent vraag');
  await controleerActies(page, '.paneel');
  await bewijs(page, 'paneel-antwoord');
});

test('a failed question: fout in plain words, Opnieuw vragen, then the answer', async ({
  page,
  request,
}) => {
  const id = await markeringVanAgent(request, alinea(13));
  await vraagBijMarkering(page, id, '[eerst-stil] tweede kans');
  const fout = page.locator('.bericht-fout');
  await expect(fout).toContainText('De agent gaf geen antwoord.', { timeout: 30_000 });
  await controleerActies(page, '.paneel');
  await bewijs(page, 'paneel-fout', 'Opnieuw vragen');
  await page.getByRole('button', { name: 'Opnieuw vragen' }).click();
  await expect(page.locator('.bericht-antwoord')).toContainText('Antwoord op:', {
    timeout: 30_000,
  });
  await expect(fout).toHaveCount(0);
});

test('the link of the push, from outside the reader: via /koppel back to the mark', async ({
  page,
  request,
}) => {
  const zin = alinea(9);
  const id = await markeringVanAgent(request, zin);
  const doel = `${E2E.origin}/boek/${boeken().gewoon}?annotatie=${id}`;
  const bezocht: string[] = [];
  page.on('request', (r) => {
    if (r.isNavigationRequest()) bezocht.push(new URL(r.url()).pathname);
  });
  // A page that is not the reader: the navigation it starts is cross-site, so the SameSite=Strict
  // cookie stays home, as with a tap on a push.
  await page.goto(`${E2E.origin.replace('127.0.0.1', 'localhost')}/offline.html`);
  await page.evaluate((href) => {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = 'Lezer: antwoord';
    document.body.append(a);
  }, doel);
  await page.getByText('Lezer: antwoord').click();
  await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.paneel blockquote')).toContainText(zin);
  expect(new URL(page.url()).pathname).toBe(`/boek/${boeken().gewoon}`);
  expect(bezocht).toContain('/koppel');
});

test('offline the link of the push opens the stored book at the mark', async ({
  page,
  context,
  request,
}) => {
  const zin = alinea(11);
  const id = await markeringVanAgent(request, zin);
  // Stored only what a page under the service worker fetched (tests-e2e/offline.test.ts).
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
  await openBoek(page, boeken().gewoon, 'Het zijn is het zijn');
  await context.setOffline(true);
  await page.goto(`/boek/${boeken().gewoon}?annotatie=${id}`);
  await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.paneel blockquote')).toContainText(zin);
  await context.setOffline(false);
});
