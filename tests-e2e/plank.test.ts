import sharp from 'sharp';
import { expect, test } from '@playwright/test';
import { boeken, bewijsPad, controleerActies, toonBalken } from './hulp.ts';
import { maakEpub } from '../tests/helpers/epub.ts';
import { E2E } from './omgeving.ts';

test.use({ viewport: { width: 320, height: 640 } });
test('raster, lijst, filters en boekacties op 320 px bij 200% tekst, met gesynchroniseerde leesstatus', async ({
  page,
  request,
}, info) => {
  const titel = 'Plankproef ' + info.project.name;
  const agent = {
    Authorization: 'Bearer ' + E2E.agentToken,
    'Content-Type': 'application/epub+zip',
  };
  const omslag = await sharp({
    create: { width: 80, height: 120, channels: 3, background: 'navy' },
  })
    .png()
    .toBuffer();
  const res = await request.post('/api/boeken', {
    headers: agent,
    data: Buffer.from(await maakEpub({ titel, onderwerp: 'Fiction', omslag })),
  });
  expect(res.ok()).toBeTruthy();
  const { boek } = await res.json();
  const pad = '/api/boeken/' + boek.id;
  const headers = { Origin: E2E.origin, Authorization: 'Bearer ' + boeken().anderApparaat };
  const plek = { fractie: 0.37, cfi: 'epubcfi(/6/4!/4)' };
  expect((await request.put(pad + '/positie', { headers, data: plek })).ok()).toBeTruthy();
  await page.goto('/');
  const filterknop = page.getByRole('button', { name: /^Boeken filteren/ });
  const meer = page.getByRole('button', { name: 'Meer', exact: true });
  const lijstknop = page.getByRole('button', { name: 'Lijst', exact: true });
  const rasterknop = page.getByRole('button', { name: 'Raster', exact: true });
  const filters = page.getByRole('group', { name: 'Boeken filteren' });
  const tegel = page
    .locator('.plank li')
    .filter({ has: page.locator(`a[href="/boek/${boek.id}"]`) });
  const boeklink = tegel.locator('a.boek');
  await expect(filterknop).toBeHidden();
  await expect(filters).toBeHidden();
  await expect(page.locator('.plank a.boek').first()).toBeInViewport({ ratio: 0.25 });
  await expect(page.locator('.plank .omslag strong').first()).toBeVisible();
  await expect(page.locator('.plank details')).toHaveCount(0);
  await expect(boeklink).toHaveAccessibleName(titel);
  await expect(boeklink.getByText(titel, { exact: true })).toHaveCount(0);
  if (info.project.name === 'webkit-iphone') {
    await page.screenshot({ path: bewijsPad('lz-56-mobiel', 'bibliotheek-bij-openen') });
  }

  await page.addStyleTag({ content: 'html {font-size:200% !important}' });
  await meer.click();
  await expect(filterknop).toHaveAttribute('aria-expanded', 'false');
  await filterknop.click();
  await expect(filters).toBeVisible();
  await filters.getByLabel('Genre').selectOption({ label: 'Fictie' });
  const leesstatus = page.getByRole('combobox', { name: 'Leesstatus', exact: true });
  const statusveld = filters.locator('label').filter({ has: leesstatus });
  await leesstatus.selectOption({ label: 'Aan het lezen' });
  const statuswaarde = statusveld.locator('.filterwaarde');
  await expect(statuswaarde).toHaveText('Aan het lezen');
  await expect(statuswaarde).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const maat = await statuswaarde.evaluate((waarde) => {
    const tekst = document.createRange();
    tekst.selectNodeContents(waarde);
    const vak = waarde.getBoundingClientRect();
    return {
      tekstPast: Array.from(tekst.getClientRects()).every(
        (regel) => regel.left >= vak.left - 0.5 && regel.right <= vak.right + 0.5,
      ),
      tekstBreedte: waarde.scrollWidth,
      vakBreedte: waarde.clientWidth,
      paginaBreedte: document.documentElement.scrollWidth,
      vensterBreedte: document.documentElement.clientWidth,
    };
  });
  expect(maat.tekstPast).toBe(true);
  expect(maat.tekstBreedte).toBeLessThanOrEqual(maat.vakBreedte);
  expect(maat.vensterBreedte).toBe(320);
  expect(maat.paginaBreedte).toBe(maat.vensterBreedte);
  const tikvlak = await leesstatus.boundingBox();
  expect(tikvlak?.width).toBeGreaterThanOrEqual(44);
  expect(tikvlak?.height).toBeGreaterThanOrEqual(44);
  await statusveld.screenshot({
    path: bewijsPad('lz-55-plank', 'leesstatus-' + info.project.name),
  });
  await expect(tegel).toBeVisible();
  await expect(filterknop).toHaveText('Boeken filteren (2)');
  await filterknop.click();
  await expect(filters).toBeHidden();
  await expect(tegel).toBeVisible();
  await expect(filterknop).toHaveText('Boeken filteren (2)');
  await controleerActies(page, 'main');
  await page.screenshot({ path: bewijsPad('lz-56-mobiel', 'filters-dicht-' + info.project.name) });
  await lijstknop.click();
  await expect(boeklink.getByText(titel, { exact: true })).toBeVisible();
  await expect(boeklink.locator('img')).toBeVisible();
  await expect(filterknop).toHaveText('Boeken filteren (2)');
  await expect(filters).toBeHidden();
  await controleerActies(page, 'main');
  if (info.project.name === 'webkit-iphone') {
    await page.screenshot({
      path: bewijsPad('lz-57-weergaven', 'lijst-320-200'),
      fullPage: true,
      scale: 'css',
    });
  }
  await rasterknop.click();
  await expect(boeklink.getByText(titel, { exact: true })).toHaveCount(0);
  if (info.project.name === 'webkit-iphone') {
    await page.screenshot({
      path: bewijsPad('lz-57-weergaven', 'raster-320-200'),
      fullPage: true,
      scale: 'css',
    });
  }
  await filterknop.click();
  await expect(leesstatus).toHaveValue('bezig');
  await tegel.locator('img').scrollIntoViewIfNeeded();
  await expect
    .poll(() => tegel.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBe(80);
  expect((await request.patch(pad, { headers, data: { status: 'gelezen' } })).ok()).toBeTruthy();
  await expect(tegel).toHaveCount(0);
  await leesstatus.selectOption({ label: 'Gelezen' });
  await controleerActies(page, '.filters');
  for (const veld of await filters.locator('select').all()) {
    const vak = await veld.boundingBox();
    expect(vak?.width).toBeGreaterThanOrEqual(44);
    expect(vak?.height).toBeGreaterThanOrEqual(44);
  }
  await expect(tegel).toContainText('Gelezen');
  await lijstknop.click();
  await expect(page.locator('.plank details')).toHaveCount(0);
  await expect(boeklink.getByText(titel, { exact: true })).toBeVisible();

  await boeklink.click();
  await expect(page.getByText('Boek laden…')).toBeHidden({ timeout: 15_000 });
  await toonBalken(page);
  await page.getByRole('button', { name: 'Weergave', exact: true }).click();
  const ditBoek = page.getByRole('region', { name: 'Dit boek' });
  const genre = ditBoek.getByRole('combobox', { name: 'Genre' });
  const markeerOngelezen = ditBoek.getByRole('button', { name: 'Markeer als ongelezen' });
  const markeerGelezen = ditBoek.getByRole('button', { name: 'Markeer als gelezen' });
  await expect(genre).toHaveValue('fictie');
  // Reapply large text because the library link may have opened a new document.
  await page.addStyleTag({ content: 'html {font-size:200% !important}' });
  await genre.selectOption({ label: 'Non-fictie' });
  await expect(genre).toHaveValue('non-fictie');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await controleerActies(page, '.dit-boek');
  const veld = await genre.boundingBox();
  const knop = await markeerOngelezen.boundingBox();
  expect(veld?.width).toBeGreaterThanOrEqual(44);
  expect(veld?.height).toBeGreaterThanOrEqual(44);
  expect(veld!.y + veld!.height).toBeLessThan(knop!.y);
  expect(await genre.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(320);
  await markeerOngelezen.scrollIntoViewIfNeeded();
  await page.screenshot({ path: bewijsPad('lz-58-dit-boek', '320-200-' + info.project.name) });

  // Offline edits report a network error, restore the picker and keep the status unchanged.
  await page.context().setOffline(true);
  try {
    await genre.selectOption({ label: 'Onbekend' });
    await expect(ditBoek.getByRole('alert')).toContainText('De lezer is niet bereikbaar');
    await expect(genre).toHaveValue('non-fictie');
    await markeerOngelezen.click();
    await expect(ditBoek.getByRole('alert')).toContainText('De lezer is niet bereikbaar');
    await expect(markeerOngelezen).toBeEnabled();
  } finally {
    await page.context().setOffline(false);
  }
  await markeerOngelezen.click();
  await expect(markeerGelezen).toBeVisible();
  await expect(ditBoek.getByRole('alert')).toHaveCount(0);
  await page.getByRole('link', { name: 'Bibliotheek' }).click();
  await expect(tegel).toContainText('Ongelezen');
  await meer.click();
  await filterknop.click();
  await filters.getByLabel('Genre').selectOption({ label: 'Non-fictie' });
  await expect(tegel).toBeVisible();
  const { posities } = await (await request.get(pad + '/posities', { headers })).json();
  expect(posities).toEqual(expect.arrayContaining([expect.objectContaining(plek)]));
  await page.reload();
  await meer.click();
  await expect(rasterknop).toBeVisible();
  await expect(boeklink.getByText(titel, { exact: true })).toBeVisible();
  await rasterknop.click();
  await expect(filters).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(filterknop).toBeVisible();
  await expect(filters).toBeHidden();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const kolommen = await page
    .locator('.plank')
    .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  expect(kolommen).toBeGreaterThanOrEqual(6);
  await page.evaluate(() => window.scrollTo(0, 0));
  const zoekvak = await page.getByRole('searchbox').boundingBox();
  const filtervak = await filterknop.boundingBox();
  expect(Math.abs(zoekvak!.y - filtervak!.y)).toBeLessThan(3);
  const plank = await page.locator('.plank').boundingBox();
  expect(plank!.y).toBeLessThan(240);
  await page.screenshot({
    path: bewijsPad('bibliotheek-desktop', info.project.name),
    scale: 'css',
  });
  await filterknop.click();
  await expect(filters).toBeVisible();
  expect((await request.delete(pad, { headers })).ok()).toBeTruthy();
});
