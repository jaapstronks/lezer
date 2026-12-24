// LZ-100: another device's offer ("Op Telefoon was je verder") and the way back after a jump are
// one message, never two stacked. A jump answers the standing offer; an offer that arrives while
// the way back shows joins it, with one primary button and one Blijf hier that answers both. The
// three buttons pass the ui-action-layout gate at 320 px with 200% text, in both languages.
// Each test imports a book of its own. Saves screenshots for the PR in lz-100-leesplekmelding/
// under the evidence folder (omgeving.ts).
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { maakEpub } from '../tests/helpers/epub.ts';
import { bewijsPad, boeken, controleerActies, inBeeld, openBoek, toonBalken } from './hulp.ts';
import { TAAL_COOKIE, TAAL_OPSLAG, teksten } from '../src/i18n/taal.ts';
import { E2E } from './omgeving.ts';

const BEGIN = 'Leesplekproef begint hier.';
const TWEEDE = 'Het tweede hoofdstuk van de leesplekproef.';
const VERDEROP = 'Hier las de telefoon.';
const regels = (n: number) =>
  Array.from(
    { length: n },
    (_, i) => `<p>Wachtregel ${i + 1}. Er komt nog een bladzijde.</p>`,
  ).join('');
const alsAgent = { Authorization: 'Bearer ' + E2E.agentToken };

/** A book of its own, and the CFI the other device will be at: that of an agent's mark. */
async function maakBoek(request: APIRequestContext, titel: string, nav?: string) {
  const epub = await maakEpub({
    titel,
    nav,
    hoofdstukken: [
      {
        titel: 'Eerste hoofdstuk',
        body: `<h1>Eerste hoofdstuk</h1><p>${BEGIN}</p>${regels(30)}`,
      },
      {
        titel: 'Tweede hoofdstuk',
        body: `<h1>Tweede hoofdstuk</h1><p>${TWEEDE}</p>${regels(60)}<p>${VERDEROP}</p>`,
      },
    ],
  });
  const boek = await request.post('/api/boeken', {
    headers: { ...alsAgent, 'Content-Type': 'application/epub+zip' },
    data: Buffer.from(epub),
  });
  expect(boek.ok()).toBeTruthy();
  const { id } = ((await boek.json()) as { boek: { id: string } }).boek;
  const merk = await request.post('/api/annotaties', {
    headers: alsAgent,
    data: { boek: id, citaat: { exact: VERDEROP } },
  });
  expect(merk.ok()).toBeTruthy();
  const lijst = await request.get(`/api/boeken/${id}/annotaties`, { headers: alsAgent });
  const { annotaties } = (await lijst.json()) as { annotaties: { cfi: string }[] };
  return { id, cfi: annotaties[0]!.cfi };
}

async function leesOpTelefoon(
  request: APIRequestContext,
  boek: { id: string; cfi: string },
  fractie: number,
) {
  const res = await request.put(`/api/boeken/${boek.id}/positie`, {
    headers: { Authorization: 'Bearer ' + boeken().anderApparaat },
    data: { cfi: boek.cfi, fractie },
  });
  expect(res.ok()).toBeTruthy();
}

async function naarHoofdstuk(page: Page, naam: string, tekst: string) {
  await toonBalken(page);
  await page
    .locator('.onder')
    .getByRole('button')
    .filter({ hasText: /Inhoud|Contents/ })
    .click();
  await page.locator('.navigatie').getByRole('button', { name: naam }).click();
  await expect(page.locator('.navigatie')).toHaveCount(0);
  await expect.poll(() => inBeeld(page, tekst)).toBe(true);
}

/** This device's own place is saved 1.5 s after a move; the other device must come after it. */
const laatBewaren = (page: Page) => page.waitForTimeout(2_000);

test('aanbod en weg terug zijn één melding, en elke knop beantwoordt hem', async ({
  page,
  request,
}, info) => {
  test.setTimeout(90_000);
  const boek = await maakBoek(request, 'Leesplekproef ' + info.project.name);
  const melding = page.locator('.leesplek');
  const knoppen = melding.getByRole('button');
  const terug = melding.getByRole('button', { name: 'Terug naar waar je was' });
  await openBoek(page, boek.id, BEGIN);
  await laatBewaren(page);

  // Only the offer; a jump answers it, so only the way back is left.
  await leesOpTelefoon(request, boek, 0.9);
  await expect(knoppen).toHaveText(['Ga daarheen', 'Blijf hier']);
  await naarHoofdstuk(page, 'Tweede hoofdstuk', TWEEDE);
  await expect(knoppen).toHaveText(['Terug naar waar je was', 'Blijf hier']);
  await expect(terug).toBeFocused();
  await expect(terug).toHaveClass(/knop-primair/);

  // The other device reads on: its offer joins the way back, which keeps the focus.
  await laatBewaren(page);
  await leesOpTelefoon(request, boek, 0.95);
  await expect(knoppen).toHaveText(['Ga daarheen', 'Terug naar waar je was', 'Blijf hier']);
  await expect(melding).toHaveCount(1);
  await expect(melding.locator('p')).toHaveText('Op Telefoon was je verder: 95%.');
  await expect(melding.locator('.knop-primair')).toHaveText(['Ga daarheen']);
  await expect(terug).toBeFocused();
  await page.screenshot({ path: bewijsPad('lz-100-leesplekmelding', info.project.name) });
  if (info.project.name === 'webkit-mac') {
    // Room enough: the text and the buttons share one line.
    const tekst = (await melding.locator('p').boundingBox())!;
    for (const knop of await knoppen.all()) {
      const vak = (await knop.boundingBox())!;
      expect(vak.y).toBeLessThan(tekst.y + tekst.height);
      expect(vak.y + vak.height).toBeGreaterThan(tekst.y);
    }
  }

  // Blijf hier answers both.
  await melding.getByRole('button', { name: 'Blijf hier' }).click();
  await expect(melding).toHaveCount(0);
  expect(await inBeeld(page, TWEEDE)).toBe(true);

  // So does the way back.
  await naarHoofdstuk(page, 'Eerste hoofdstuk', BEGIN);
  await laatBewaren(page);
  await leesOpTelefoon(request, boek, 0.96);
  await expect(knoppen).toHaveCount(3);
  await terug.click();
  await expect(melding).toHaveCount(0);
  await expect.poll(() => inBeeld(page, TWEEDE)).toBe(true);

  // And going to the other device's place.
  await naarHoofdstuk(page, 'Eerste hoofdstuk', BEGIN);
  await laatBewaren(page);
  await leesOpTelefoon(request, boek, 0.97);
  await expect(knoppen).toHaveCount(3);
  await melding.getByRole('button', { name: 'Ga daarheen' }).click();
  await expect(melding).toHaveCount(0);
  await expect.poll(() => inBeeld(page, VERDEROP)).toBe(true);
});

test('een mislukte sprong laat het aanbod staan', async ({ page, request }, info) => {
  const nav =
    '<li><a href="h1.xhtml">Eerste hoofdstuk</a></li>' +
    '<li><a href="weg.xhtml">Ontbrekend hoofdstuk</a></li>';
  const boek = await maakBoek(request, 'Leesplekproef mislukt ' + info.project.name, nav);
  const knoppen = page.locator('.leesplek').getByRole('button');
  await openBoek(page, boek.id, BEGIN);
  await laatBewaren(page);
  await leesOpTelefoon(request, boek, 0.9);
  await expect(knoppen).toHaveText(['Ga daarheen', 'Blijf hier']);

  await toonBalken(page);
  await page.locator('.onder').getByRole('button').filter({ hasText: 'Inhoud' }).click();
  await page.locator('.navigatie').getByRole('button', { name: 'Ontbrekend hoofdstuk' }).click();
  await expect(page.getByText('Die plek is niet (meer) in dit boek te vinden.')).toBeVisible();
  await expect(knoppen).toHaveText(['Ga daarheen', 'Blijf hier']);
  expect(await inBeeld(page, BEGIN)).toBe(true);
});

test.describe('smal', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  for (const taal of ['nl', 'en'] as const) {
    test(`UI-gate: drie knoppen op 320 px met 200% tekst (${taal})`, async ({
      page,
      context,
      request,
    }, info) => {
      const { lezer } = teksten[taal].copy;
      const boek = await maakBoek(request, `Leesplekproef smal ${taal} ${info.project.name}`);
      await context.addCookies([{ name: TAAL_COOKIE, value: taal, url: E2E.origin }]);
      await context.addInitScript(({ sleutel, waarde }) => localStorage.setItem(sleutel, waarde), {
        sleutel: TAAL_OPSLAG,
        waarde: taal,
      });
      await openBoek(page, boek.id, BEGIN);
      await naarHoofdstuk(page, 'Tweede hoofdstuk', TWEEDE);
      await laatBewaren(page);
      await leesOpTelefoon(request, boek, 0.9);
      const knoppen = page.locator('.leesplek').getByRole('button');
      await expect(knoppen).toHaveText([lezer.gaDaarheen, lezer.terugNaarPlek, lezer.blijfHier]);
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await controleerActies(page, '.leesplek');
      await page.screenshot({
        path: bewijsPad('lz-100-leesplekmelding', `320-200-${taal}-${info.project.name}`),
      });
    });
  }
});
