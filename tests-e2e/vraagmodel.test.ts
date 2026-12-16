import { expect, test } from '@playwright/test';
import { bewijsPad, controleerActies } from './hulp.ts';

test.use({ viewport: { width: 320, height: 640 } });

test('UI-gate: boekvraagmodel kiezen en bewaren op 320 px bij 200% tekst', async ({
  page,
  request,
}, info) => {
  const pad = '/api/instellingen/vraagmodel';
  const begin = await request.get(pad);
  expect(begin.ok()).toBe(true);
  const { model: oorspronkelijk, standaard } = await begin.json();

  await page.goto('/');
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await page.getByRole('button', { name: 'Meer', exact: true }).click();
  await controleerActies(page, '.kop .acties');
  await page.getByRole('link', { name: 'Instellingen' }).click();
  await expect(page.getByRole('heading', { name: 'Instellingen' })).toBeVisible();

  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await expect(page.locator('html')).toHaveCSS('font-size', '32px');

  const veld = page.getByRole('group', { name: 'Model voor boekvragen' });
  const formulier = page.locator('form', { has: veld });
  const opties = veld.getByRole('radio');
  await expect(veld.locator(`[value="${oorspronkelijk}"]`)).toBeChecked();
  await expect(veld.getByText(`Volgt de server (nu ${standaard})`)).toBeVisible();
  await expect(opties).toHaveCount(5);
  await expect(opties.first()).toHaveAccessibleName(
    `Automatisch Volgt de server (nu ${standaard})`,
  );
  for (const naam of ['Astra', 'Fable', 'Opus', 'Sol']) {
    await expect(veld.getByRole('radio', { name: naam, exact: true })).toBeVisible();
  }
  const bewaren = formulier.getByRole('button', { name: 'Opslaan', exact: true });
  await expect(bewaren).toBeDisabled();

  const keuze = oorspronkelijk === 'fable' ? 'sol' : 'fable';
  try {
    await veld.locator(`[value="${keuze}"]`).check();
    await controleerActies(page, 'form .acties');
    for (const optie of await opties.all()) {
      const maat = await optie.locator('..').boundingBox();
      expect(maat?.width).toBeGreaterThanOrEqual(44);
      expect(maat?.height).toBeGreaterThanOrEqual(44);
    }
    await page.screenshot({
      path: bewijsPad('vraagmodel', `320-200-${info.project.name}`),
      fullPage: true,
    });
    await bewaren.click();
    await expect(formulier.getByRole('status')).toHaveText('Opgeslagen.');
    await page.reload();
    await expect(veld.locator(`[value="${keuze}"]`)).toBeChecked();
  } finally {
    const herstel = await request.put(pad, {
      headers: { Origin: new URL(page.url()).origin },
      data: { model: oorspronkelijk },
    });
    expect(herstel.ok()).toBe(true);
  }
});

test('focusrand volgt de modelkeuze bij pijltjestoetsen', async ({ page }, info) => {
  test.skip(info.project.name !== 'webkit-mac');
  await page.goto('/instellingen');

  const veld = page.getByRole('group', { name: 'Model voor boekvragen' });
  const automatisch = veld.getByRole('radio', { name: /^Automatisch/ });
  const astra = veld.getByRole('radio', { name: 'Astra', exact: true });
  await automatisch.focus();
  await expect(automatisch).toBeFocused();
  await expect(automatisch.locator('..')).toHaveCSS('outline-style', 'solid');

  await page.keyboard.press('ArrowDown');
  await expect(astra).toBeFocused();
  await expect(astra).toBeChecked();
  await expect(astra.locator('..')).toHaveCSS('outline-style', 'solid');
  await expect(automatisch.locator('..')).toHaveCSS('outline-style', 'none');
});

test('modelkeuze op desktop heeft twee kolommen en hover op de actieve bewaarknop', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'webkit-mac');
  await page.setViewportSize({ width: 900, height: 720 });
  await page.goto('/instellingen');
  const formulier = page.locator('form', {
    has: page.getByRole('group', { name: 'Model voor boekvragen' }),
  });
  const labels = formulier.locator('fieldset label');
  const kolom = await labels.nth(1).boundingBox();
  const rechts = await labels.nth(2).boundingBox();
  const onder = await labels.nth(3).boundingBox();
  expect(rechts?.y).toBe(kolom?.y);
  expect(onder?.x).toBe(kolom?.x);
  expect(onder!.y).toBeGreaterThan(kolom!.y);
  await page.screenshot({ path: bewijsPad('vraagmodel', 'desktop') });

  const bewaar = formulier.getByRole('button', { name: 'Opslaan', exact: true });
  await bewaar.hover();
  await expect(bewaar).toHaveCSS('box-shadow', 'none');
  await formulier.locator('input[type=radio]:not(:checked)').first().check();
  await bewaar.hover();
  await expect(bewaar).not.toHaveCSS('box-shadow', 'none');
});

test('UI-gate: opzoekmodel kiezen en bewaren op 320 px bij 200% tekst (LZ-62)', async ({
  page,
  request,
}, info) => {
  const pad = '/api/instellingen/opzoekmodel';
  const begin = await request.get(pad);
  expect(begin.ok()).toBe(true);
  const { model: oorspronkelijk, standaard } = await begin.json();

  await page.goto('/instellingen');
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  const veld = page.getByRole('group', { name: 'Model voor opzoeken' });
  const formulier = page.locator('form', { has: veld });
  const opties = veld.getByRole('radio');
  await expect(opties).toHaveCount(3);
  await expect(veld.locator(`[value="${oorspronkelijk}"]`)).toBeChecked();
  await expect(opties.first()).toHaveAccessibleName(
    `Automatisch Volgt de server (nu ${standaard})`,
  );
  for (const naam of ['Haiku', 'Sonnet'])
    await expect(veld.getByRole('radio', { name: naam, exact: true })).toBeVisible();
  const bewaren = formulier.getByRole('button', { name: 'Opslaan', exact: true });
  await expect(bewaren).toBeDisabled();

  const keuze = oorspronkelijk === 'sonnet' ? 'haiku' : 'sonnet';
  try {
    await veld.locator(`[value="${keuze}"]`).check();
    // The other setting is untouched: its Opslaan stays off.
    await expect(
      page
        .locator('form', { has: page.getByRole('group', { name: 'Model voor boekvragen' }) })
        .getByRole('button', { name: 'Opslaan', exact: true }),
    ).toBeDisabled();
    await controleerActies(page, 'form .acties');
    for (const optie of await opties.all()) {
      const maat = await optie.locator('..').boundingBox();
      expect(maat?.width).toBeGreaterThanOrEqual(44);
      expect(maat?.height).toBeGreaterThanOrEqual(44);
    }
    await bewaren.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: bewijsPad('lz-62-opzoeken', `instellingen-320-200-${info.project.name}`),
    });
    await bewaren.click();
    await expect(formulier.getByRole('status')).toHaveText('Opgeslagen.');
    await page.reload();
    await expect(veld.locator(`[value="${keuze}"]`)).toBeChecked();
  } finally {
    const herstel = await request.put(pad, {
      headers: { Origin: new URL(page.url()).origin },
      data: { model: oorspronkelijk },
    });
    expect(herstel.ok()).toBe(true);
  }
});
