// LZ-22: the panel of a mark no longer covers the mark. Marks the last paragraph on the page
// (on the Mac the right column of the spread, where the side panel lands; on the iPhone the
// bottom of the page, where the sheet lands), opens the panel and sees the mark in the part of
// the book that stays free; closing brings back the same page. Saves screenshots for the PR in
// lz-22-paneel/ under the evidence folder (omgeving.ts).
import { expect, test, type Frame, type Page } from '@playwright/test';
import { bewijsPad, blader, boeken, openBoek, selecteer } from './hulp.ts';
import { E2E } from './omgeving.ts';

interface Vak {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Page rectangles of the opening words of every paragraph ("Alinea n. Wie leest, schuift steeds
 * een stukje op"): long enough to run across most of a column, so on the Mac a mark in the
 * right column reaches under where the side panel lands.
 */
async function alineas(frame: Frame): Promise<{ tekst: string; vak: Vak }[]> {
  const iframe = await (await frame.frameElement()).boundingBox();
  const binnen = await frame.evaluate(() => {
    const uit: { tekst: string; x: number; y: number; width: number; height: number }[] = [];
    const loper = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t = loper.nextNode(); t; t = loper.nextNode()) {
      const m = /^Alinea \d+\. Wie leest, schuift steeds een stukje op/.exec(t.nodeValue ?? '');
      if (!m) continue;
      const r = document.createRange();
      r.setStart(t, 0);
      r.setEnd(t, m[0].length);
      const rect = r.getBoundingClientRect();
      if (rect.width > 0)
        uit.push({ tekst: m[0], x: rect.x, y: rect.y, width: rect.width, height: rect.height });
    }
    return uit;
  });
  return binnen.map(({ tekst, ...vak }) => ({
    tekst,
    vak: { ...vak, x: vak.x + iframe!.x, y: vak.y + iframe!.y },
  }));
}

const binnen = (a: Vak, b: Vak) =>
  a.x >= b.x - 0.5 &&
  a.y >= b.y - 0.5 &&
  a.x + a.width <= b.x + b.width + 0.5 &&
  a.y + a.height <= b.y + b.height + 0.5;

const overlapt = (a: Vak, b: Vak) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Where `tekst` is now, if it is inside the visible book area. */
async function zichtbaar(page: Page, frame: Frame, tekst: string): Promise<Vak | null> {
  const boek = await page.locator('.boekvlak').boundingBox();
  const plek = (await alineas(frame)).find((a) => a.tekst === tekst);
  return plek && boek && binnen(plek.vak, boek) ? plek.vak : null;
}

/**
 * To the first page of the chapter, where its heading is in view: an earlier test may have left
 * the position further on. An offer from another device is declined first, so the layout holds.
 */
async function naarBegin(page: Page, frame: Frame): Promise<void> {
  for (let i = 0; i < 30; i++) {
    const blijf = page.getByRole('button', { name: 'Blijf hier' });
    if (await blijf.isVisible()) await blijf.click();
    const boek = (await page.locator('.boekvlak').boundingBox())!;
    const iframe = (await (await frame.frameElement()).boundingBox())!;
    const kop = await frame.evaluate(() => {
      const r = document.querySelector('h1')!.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
    if (binnen({ ...kop, x: kop.x + iframe.x, y: kop.y + iframe.y }, boek)) return;
    await blader(page, 'vorige', { via: 'foliate' });
    await page.waitForTimeout(150);
  }
  throw new Error('begin van het hoofdstuk niet gevonden');
}

test('the panel leaves the mark in view, and closing brings back the same page', async ({
  page,
  request,
}) => {
  const { gewoon } = boeken();
  const frame = await openBoek(page, gewoon, 'Het zijn is het zijn');
  const iphone = test.info().project.name === 'webkit-iphone';
  const scherm = page.viewportSize()!;
  await naarBegin(page, frame);

  // The last paragraph that starts on this page: right column on the Mac, bottom on the iPhone.
  const boek = (await page.locator('.boekvlak').boundingBox())!;
  const opPagina = (await alineas(frame)).filter((a) => binnen(a.vak, boek));
  const doel = opPagina.at(-1)!;
  expect(doel, 'een alinea op deze pagina').toBeTruthy();
  // Without LZ-22 the panel would cover it: under the side column (26rem) or the sheet.
  if (iphone) expect(doel.vak.y).toBeGreaterThan(scherm.height * 0.45);
  else expect(doel.vak.x + doel.vak.width).toBeGreaterThan(scherm.width - 26 * 16);
  const voor = await page.locator('.voortgang').textContent();

  await selecteer(frame, doel.tekst);
  const antwoord = page.waitForResponse(
    (r) => r.url().endsWith('/api/annotaties') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Noot', exact: true }).click();
  const { annotatie } = await (await antwoord).json();
  const paneel = page.locator('aside.paneel');
  await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible();

  // The mark is in the free part of the book, and nowhere under the panel.
  let plek: Vak | null = null;
  await expect
    .poll(
      async () => {
        plek = await zichtbaar(page, frame, doel.tekst);
        const vak = await paneel.boundingBox();
        return !!plek && !!vak && !overlapt(plek, vak);
      },
      { timeout: 5_000 },
    )
    .toBe(true);
  await page.screenshot({
    path: bewijsPad('lz-22-paneel', iphone ? 'iphone-paneel-open' : 'mac-paneel-open'),
  });

  // Closing gives the space back: the same page as before, the mark still on it.
  await page.getByRole('button', { name: 'Sluit' }).click();
  await expect(paneel).toBeHidden();
  await expect(page.locator('.voortgang')).toHaveText(voor ?? '');
  await expect.poll(() => zichtbaar(page, frame, doel.tekst)).not.toBeNull();
  await page.screenshot({
    path: bewijsPad('lz-22-paneel', iphone ? 'iphone-paneel-dicht' : 'mac-paneel-dicht'),
  });

  // Clean up for the next project.
  const weg = await request.delete(`/api/annotaties/${annotatie.id}`, {
    headers: { Origin: E2E.origin },
  });
  expect(weg.status()).toBe(200);
});
