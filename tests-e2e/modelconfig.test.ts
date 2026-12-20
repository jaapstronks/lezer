import { expect, test } from '@playwright/test';
import { teksten } from '../src/i18n/taal.ts';
import { bewijsPad, controleerActies } from './hulp.ts';
import { E2E } from './omgeving.ts';

test.use({ viewport: { width: 320, height: 640 } });

const variant = process.env.LEZER_E2E_AI ?? 'beide';
const opties =
  variant === 'codex'
    ? ['standaard', 'astra', 'sol']
    : variant === 'claude'
      ? ['standaard', 'fable', 'opus']
      : ['standaard', 'astra', 'fable', 'opus', 'sol'];

for (const taal of ['nl', 'en'] as const) {
  test(`${variant}: model choices and saving at 320 px / 200% in ${taal}`, async ({
    page,
    request,
  }, info) => {
    const copy = teksten[taal].copy.instellingen;
    const pad = '/api/instellingen/vraagmodel';
    const origineel = await (await request.get(pad)).json();
    expect(origineel.modellen).toEqual(opties);
    await page.goto('/instellingen');
    await page.locator('#taal').selectOption(taal);
    await expect(page.getByRole('heading', { name: copy.titel })).toBeVisible();
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await expect(page.locator('html')).toHaveCSS('font-size', '32px');
    const groep = page.getByRole('group', { name: copy.vraagmodel });
    const formulier = page.locator('form', { has: groep });
    await expect(groep.getByRole('radio')).toHaveCount(opties.length);
    await expect(groep.getByText(copy.standaard(origineel.standaard))).toBeVisible();
    const lookup = page.getByRole('group', { name: copy.opzoekmodel });
    if (variant === 'codex') await expect(lookup).toHaveCount(0);
    else await expect(lookup.getByRole('radio')).toHaveCount(3);
    for (const radio of await page.getByRole('radio').all()) {
      const label = radio.locator('..');
      const maat = (await label.boundingBox())!;
      expect(maat.height).toBeGreaterThanOrEqual(44);
      expect(maat.width).toBeGreaterThanOrEqual(44);
      expect(maat.x).toBeGreaterThanOrEqual(0);
      expect(maat.x + maat.width).toBeLessThanOrEqual(320);
      expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
    const terug = page.getByRole('link', { name: copy.terug });
    await expect(terug).toHaveAttribute('href', '/');
    await expect(terug.locator('span')).toHaveText('←');
    const keuze = opties.find((optie) => optie !== origineel.model)!;
    try {
      await groep.locator(`[value="${keuze}"]`).check();
      await controleerActies(page, 'form .acties');
      await page.screenshot({
        path: bewijsPad('lz-93', `${variant}-${taal}-${info.project.name}`),
        fullPage: true,
      });
      await formulier.getByRole('button', { name: copy.bewaar }).click();
      await expect(formulier.getByRole('status')).toHaveText(copy.bewaard);
      await page.reload();
      await expect(groep.locator(`[value="${keuze}"]`)).toBeChecked();
    } finally {
      expect(
        (
          await request.put(pad, {
            headers: { Origin: new URL(page.url()).origin },
            data: { model: origineel.model },
          })
        ).ok(),
      ).toBe(true);
    }
  });
}

if (variant === 'claude' || variant === 'codex') {
  test.describe('unavailable stored model', () => {
    test.use({ serviceWorkers: 'block' });
    for (const taal of ['nl', 'en'] as const) {
      test(`${variant}: unavailable stored choice stays visible in ${taal}`, async ({
        page,
        request,
      }, info) => {
        const copy = teksten[taal].copy.instellingen;
        const pad = '/api/instellingen/vraagmodel';
        const opgeslagen = await (await request.get(pad)).json();
        const ontbreekt = variant === 'claude' ? 'sol' : 'opus';
        const ontoegestaan = await request.put(pad, {
          headers: { Origin: E2E.origin },
          data: { model: ontbreekt },
        });
        expect(ontoegestaan.status()).toBe(400);
        await page.route('**/api/instellingen/vraagmodel', async (route) => {
          if (route.request().method() === 'GET')
            await route.fulfill({ json: { ...opgeslagen, model: ontbreekt } });
          else await route.continue();
        });
        await page.goto('/instellingen');
        await page.locator('#taal').selectOption(taal);
        await expect(page.getByRole('heading', { name: copy.titel })).toBeVisible();
        await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
        const groep = page.getByRole('group', { name: copy.vraagmodel });
        await expect(groep.getByRole('alert')).toHaveText(
          copy.modelOnbeschikbaar(copy.modellen[ontbreekt]),
        );
        await expect(groep.locator('input:checked')).toHaveCount(0);
        await expect(groep.locator(`[value="${ontbreekt}"]`)).toHaveCount(0);
        await controleerActies(page, 'form .acties');
        await page.screenshot({
          path: bewijsPad('lz-93', `${variant}-onbeschikbaar-${taal}-${info.project.name}`),
          fullPage: true,
        });
        const formulier = page.locator('form', { has: groep });
        await groep.locator('[value="standaard"]').check();
        await formulier.getByRole('button', { name: copy.bewaar }).click();
        await expect(formulier.getByRole('status')).toHaveText(copy.bewaard);
        await expect(groep.getByRole('alert')).toHaveCount(0);
      });
    }
  });
}
