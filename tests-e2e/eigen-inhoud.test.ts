// LZ-70 in WebKit: a contents set by an agent takes the place of the EPUB's in the panel. A tap
// goes to the heading itself, halfway a file, the panel marks it as the place you are, and it
// works the same offline from the stored page. Saves screenshots for the PR in
// lz-70-eigen-inhoud/ under the evidence folder (omgeving.ts).
import { expect, test, type Page } from '@playwright/test';
import { maakEpub } from '../tests/helpers/epub.ts';
import { bewijsPad, cspWacht, inBeeld, openBegin, toonBalken } from './hulp.ts';
import { E2E } from './omgeving.ts';

const agent = { Authorization: `Bearer ${E2E.agentToken}` };
const BEGIN = 'Dit boek heeft zijn koppen alleen in de lopende tekst.';
const alinea = (n: number) =>
  `<p>Alinea ${n}. Wie leest, schuift steeds een stukje op in de tekst, en de tekst schuift mee met wie leest. Een zin die eerst vanzelf sprak, vraagt bij de tweede lezing om een pauze.</p>`;
const stuk = (nr: number, titel: string) =>
  `<p>${nr}.</p><p>${titel}. Zo begint het stuk.</p>${Array.from({ length: 12 }, (_, i) => alinea(nr * 100 + i)).join('')}`;

const HOOFDSTUKKEN = [
  {
    titel: 'THE LICENSE',
    body: `<p>${BEGIN}</p>${stuk(1, 'Over de leraren')}${stuk(2, 'Over het geweten')}`,
  },
  { titel: '', body: `${stuk(3, 'Over de adel')}${stuk(4, 'Aan de realisten')}` },
];
const KOPPEN = [
  { titel: 'Eerste boek', citaat: BEGIN },
  { titel: '1. Over de leraren', niveau: 2 },
  { titel: '2. Over het geweten', niveau: 2 },
  { titel: '3. Over de adel', niveau: 2 },
  { titel: 'Tweede boek', citaat: '4. Aan de realisten' },
];

async function openInhoud(page: Page) {
  await toonBalken(page);
  await page.getByRole('button', { name: 'Inhoud', exact: true }).click();
  await page.getByRole('tab', { name: 'Inhoud' }).click();
}

async function metServiceWorker(page: Page) {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
  await page.reload();
}

test('een eigen inhoudsopgave: springen, hier ben je, offline, en terug naar die van het EPUB', async ({
  page,
  context,
  request,
}, info) => {
  const csp = cspWacht(page);
  const epub = await maakEpub({
    titel: `Zonder nav ${info.project.name}`,
    hoofdstukken: HOOFDSTUKKEN,
  });
  const geimporteerd = await request.post('/api/boeken', {
    headers: { ...agent, 'Content-Type': 'application/epub+zip' },
    data: Buffer.from(epub),
  });
  expect(geimporteerd.ok()).toBe(true);
  const id = ((await geimporteerd.json()) as { boek: { id: string } }).boek.id;
  try {
    const gezet = await request.put(`/api/boeken/${id}/inhoud`, {
      headers: agent,
      data: { koppen: KOPPEN },
    });
    expect(gezet.status(), await gezet.text()).toBe(200);

    await metServiceWorker(page);
    await openBegin(page, id, BEGIN);
    await openInhoud(page);
    const hier = page.locator('.navigatie [aria-current="location"]');
    await expect(page.locator('.navigatie .inhoud .regel')).toHaveCount(KOPPEN.length);
    await expect(page.locator('.navigatie')).not.toContainText('THE LICENSE');

    // Halfway the first file: the heading, not the start of the file.
    await page.getByRole('button', { name: '2. Over het geweten' }).click();
    await expect.poll(() => inBeeld(page, 'Over het geweten')).toBe(true);
    expect(await inBeeld(page, BEGIN)).toBe(false);
    await openInhoud(page);
    await expect(hier).toContainText('2. Over het geweten');
    await page.screenshot({ path: bewijsPad('lz-70-eigen-inhoud', info.project.name) });
    await page.keyboard.press('Escape');
    // Let the place be saved, then load once more: the stored page carries the position it had
    // when it was loaded, and offline the book opens there.
    await page.waitForTimeout(2_000);
    await page.reload();
    await expect.poll(() => inBeeld(page, 'Over het geweten')).toBe(true);

    await context.setOffline(true);
    await page.reload();
    await expect.poll(() => inBeeld(page, 'Over het geweten')).toBe(true);
    await openInhoud(page);
    await expect(hier).toContainText('2. Over het geweten');
    await page.getByRole('button', { name: 'Tweede boek' }).click();
    await expect.poll(() => inBeeld(page, 'Aan de realisten')).toBe(true);
    await openInhoud(page);
    await expect(hier).toContainText('Tweede boek');
    await context.setOffline(false);

    const gewist = await request.delete(`/api/boeken/${id}/inhoud`, {
      headers: { Origin: E2E.origin },
    });
    expect(gewist.status()).toBe(200);
    await page.reload();
    await expect(page.getByText('Boek laden…')).toBeHidden({ timeout: 15_000 });
    await openInhoud(page);
    await expect(page.locator('.navigatie .inhoud')).toContainText('THE LICENSE');
    expect(csp).toEqual([]);
  } finally {
    await context.setOffline(false);
    await request.delete(`/api/boeken/${id}`, { headers: { Origin: E2E.origin } });
  }
});
