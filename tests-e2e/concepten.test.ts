import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { bewijsPad, boeken, controleerActies } from './hulp.ts';
import { E2E } from './omgeving.ts';

const alsAgent = { Authorization: `Bearer ${E2E.agentToken}`, 'X-Lezer-Agent': 'e2e-concept' };
const bericht = (page: Page) => page.locator('textarea[id^="bericht-"]');
const noot = (page: Page) => page.locator('textarea[id^="noot-"]');

async function markeer(request: APIRequestContext, alinea: number) {
  const res = await request.post('/api/annotaties', {
    headers: alsAgent,
    data: { boek: boeken().gewoon, citaat: { exact: `Alinea ${alinea}. Wie leest` } },
  });
  expect(res.ok()).toBe(true);
  return (await res.json()).annotatie.id as string;
}

async function open(page: Page, id: string) {
  await page.goto(`/boek/${boeken().gewoon}?annotatie=${id}`);
  await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible({ timeout: 20_000 });
}

test.use({ viewport: { width: 320, height: 640 } });

test('concepten blijven per markering en veld staan, tot bewaren of wissen', async ({
  page,
  request,
}) => {
  const offset = test.info().project.name === 'webkit-iphone' ? 0 : 1;
  const eerste = await markeer(request, 57 + offset);
  const tweede = await markeer(request, 59 + offset);
  try {
    await open(page, eerste);
    await bericht(page).fill('Bedoelt de auteur hiermee');
    await page.getByRole('button', { name: 'Noot toevoegen' }).click();
    await noot(page).fill('Dit nog verbinden met hoofdstuk 1');
    await page.keyboard.press('Escape');
    await expect(bericht(page)).toHaveCount(0);

    await open(page, tweede);
    await expect(bericht(page)).toHaveValue('');
    await expect(noot(page)).toHaveCount(0);

    await open(page, eerste);
    await expect(noot(page)).toHaveValue('Dit nog verbinden met hoofdstuk 1');
    await expect(bericht(page)).toHaveValue('Bedoelt de auteur hiermee');

    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await controleerActies(page, '.bericht-acties');
    await controleerActies(page, '.notitie-acties');
    const paneel = page.getByRole('complementary', { name: 'Markering' });
    await paneel.getByRole('button', { name: 'Volledig scherm' }).click();
    const groep = paneel.locator('.bericht-acties');
    const kop = paneel.locator('.kop');
    await expect.poll(async () => (await paneel.boundingBox())!.y).toBeLessThan(1);
    await groep.evaluate((el) => {
      const blad = el.closest<HTMLElement>('.paneel')!;
      const kop = blad.querySelector('.kop')!;
      blad.scrollTop += el.getBoundingClientRect().top - kop.getBoundingClientRect().bottom - 12;
    });
    await expect(groep).toBeInViewport({ ratio: 1 });
    await expect
      .poll(async () => {
        const { y, height } = (await kop.boundingBox())!;
        return (await groep.boundingBox())!.y - (y + height);
      })
      .toBeGreaterThan(0);
    if (test.info().project.name === 'webkit-iphone')
      await page.screenshot({ path: bewijsPad('lz-54-concepten', 'webkit-iphone') });

    await page.getByRole('button', { name: 'Bewaar noot' }).click();
    await expect(page.locator('.notitie')).toHaveText('Dit nog verbinden met hoofdstuk 1');
    await page.getByRole('button', { name: 'Notitie', exact: true }).click();
    await expect(page.locator('.bericht-reactie')).toContainText('Bedoelt de auteur hiermee');
    await expect(bericht(page)).toHaveValue('');

    await page.getByRole('button', { name: 'Bewerk noot' }).click();
    await noot(page).fill('Toch geen wijziging');
    await page.getByRole('button', { name: 'Annuleer' }).click();
    await bericht(page).fill('Dit hoeft ook niet');
    await page.getByRole('button', { name: 'Wis concept' }).click();
    await expect(bericht(page)).toBeFocused();
    await page.getByRole('button', { name: 'Sluit', exact: true }).click();

    await open(page, eerste);
    await expect(bericht(page)).toHaveValue('');
    await expect(noot(page)).toHaveCount(0);
    await expect(page.locator('.notitie')).toHaveText('Dit nog verbinden met hoofdstuk 1');
  } finally {
    for (const id of [eerste, tweede]) {
      const weg = await request.delete(`/api/annotaties/${id}`, {
        headers: { Origin: E2E.origin },
      });
      expect(weg.status()).toBe(200);
    }
  }
});
