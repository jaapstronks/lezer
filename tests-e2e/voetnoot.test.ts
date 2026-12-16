// LZ-24: a footnote without leaving the page. A tap on an EPUB3 noteref and on a classic
// superscript link shows the note in a sheet, as text, while the book stays where it was; "Ga
// naar de noot" jumps there and "Terug naar waar je was" brings back the same place. An ordinary
// link inside the book is such a jump too. The sheet follows the reading size (LZ-20) and passes
// the ui-action-layout gate at 320 px with 200% text. Screenshots for the PR in lz-24-voetnoot/.
import { expect, test, type Frame, type Page } from '@playwright/test';
import { OPSLAG, STANDAARD } from '../src/lib/lezer/leesinstellingen.ts';
import {
  bewijsPad,
  boeken,
  boekFrame,
  controleerActies,
  cspWacht,
  inBeeld,
  openBegin,
  voortgang,
} from './hulp.ts';

const ZIN = 'Een zin met een voetnoot';
const KLASSIEK = 'De klassieke noot.';

async function bewijs(page: Page, naam: string, mac = false) {
  const project = test.info().project.name;
  if (project === 'webkit-iphone')
    await page.screenshot({ path: bewijsPad('lz-24-voetnoot', naam) });
  else if (mac && project === 'webkit-mac')
    await page.screenshot({ path: bewijsPad('lz-24-voetnoot', `mac-${naam}`) });
}

/** Starts each test on the first page, even if the previous test failed in the notes chapter. */
async function openNoten(page: Page): Promise<Frame> {
  await openBegin(page, boeken().noten, ZIN);
  return boekFrame(page, ZIN);
}

test('een voetnoot verschijnt zonder de pagina te verlaten, en via Terug blijf je op je plek', async ({
  page,
}) => {
  const csp = cspWacht(page);
  const fouten: string[] = [];
  page.on('pageerror', (e) => fouten.push(e.message));
  const frame = await openNoten(page);
  const start = await voortgang(page);
  const noot = page.locator('.voetnoot');

  // EPUB3 noteref → an <aside> footnote. The backlink and the link out are plain text; the
  // link inside the book stays a link.
  await frame.locator('#ref1').click();
  await expect(page.getByRole('heading', { name: 'Voetnoot' })).toBeFocused();
  await expect(noot.locator('.tekst')).toHaveText(
    'De eerste noot, met ↩, een site en een link in het boek.',
  );
  await expect(noot.locator('.tekst button.link')).toHaveText(['een link in het boek']);
  await expect(noot.locator('.tekst a')).toHaveCount(0);
  await expect.poll(() => inBeeld(page, ZIN)).toBe(true);
  expect(await voortgang(page)).toBe(start);
  await bewijs(page, 'epub3', true);

  // Escape closes; nothing jumped.
  await page.keyboard.press('Escape');
  await expect(noot).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Terug naar waar je was' })).toHaveCount(0);

  // A classic superscript link to a numbered paragraph: the number linking back is text.
  await frame.locator('#ref2').click();
  await expect(page.getByRole('heading', { name: 'Noot', exact: true })).toBeFocused();
  await expect(noot.locator('.tekst')).toHaveText(`2 ${KLASSIEK}`);
  await expect(noot.locator('.tekst button.link')).toHaveCount(0);
  await bewijs(page, 'klassiek');

  // Ga naar de noot: the notes chapter, and the way back to the same place.
  await noot.getByRole('button', { name: 'Ga naar de noot' }).click();
  await expect(noot).toHaveCount(0);
  await expect.poll(() => inBeeld(page, KLASSIEK)).toBe(true);
  const terug = page.getByRole('button', { name: 'Terug naar waar je was' });
  await expect(terug).toBeFocused();
  await bewijs(page, 'na-sprong');
  await terug.click();
  await expect(terug).toHaveCount(0);
  await expect.poll(() => inBeeld(page, ZIN)).toBe(true);
  await expect.poll(() => voortgang(page)).toBe(start);

  // An ordinary link inside the book is a jump with the same way back. The chapter was loaded
  // anew on the way back: a frame of its own.
  await (await boekFrame(page, ZIN)).locator('#gewoon').click();
  await expect.poll(() => inBeeld(page, 'Noten')).toBe(true);
  await expect(noot).toHaveCount(0);
  await terug.click();
  await expect.poll(() => inBeeld(page, ZIN)).toBe(true);
  await expect.poll(() => voortgang(page)).toBe(start);

  // The hidden views the notes were laid out in are gone again.
  await expect(page.locator('.voetnoot-bron foliate-view')).toHaveCount(0);
  expect(csp).toEqual([]);
  expect(fouten).toEqual([]);
});

test('een verwijzing naar een noot die er niet is, wordt een sprong zonder achterblijvers', async ({
  page,
}) => {
  const fouten: string[] = [];
  page.on('pageerror', (e) => fouten.push(e.message));
  const frame = await openNoten(page);
  const start = await voortgang(page);
  const terug = page.getByRole('button', { name: 'Terug naar waar je was' });

  // EPUB3 noteref: foliate renders, but there is no note to cut out.
  await frame.locator('#ref3').click();
  await expect(terug).toBeVisible();
  await expect.poll(() => inBeeld(page, 'Noten')).toBe(true);
  await expect(page.locator('.voetnoot')).toHaveCount(0);
  await terug.click();
  await expect.poll(() => voortgang(page)).toBe(start);

  // A classic superscript link: foliate fails before it renders.
  await (await boekFrame(page, ZIN)).locator('#ref4').click();
  await expect(terug).toBeVisible();
  await expect.poll(() => inBeeld(page, 'Noten')).toBe(true);
  await expect(page.locator('.voetnoot')).toHaveCount(0);
  await terug.click();
  await expect.poll(() => voortgang(page)).toBe(start);

  await expect(page.locator('.voetnoot-bron foliate-view')).toHaveCount(0);
  expect(fouten).toEqual([]);
});

test('de noot volgt de lettergrootte uit Weergave', async ({ page }) => {
  await page.addInitScript(
    ([sleutel, waarde]) => localStorage.setItem(sleutel!, waarde!),
    [OPSLAG, JSON.stringify({ ...STANDAARD, grootte: 150 })],
  );
  const frame = await openNoten(page);
  await frame.locator('#ref1').click();
  const tekst = page.locator('.voetnoot .tekst');
  await expect(tekst).toBeVisible();
  const [noot, basis] = await tekst.evaluate((el) => [
    parseFloat(getComputedStyle(el).fontSize),
    parseFloat(getComputedStyle(document.documentElement).fontSize),
  ]);
  expect(noot).toBeCloseTo(basis! * 1.5, 1);
});

test.describe('smal', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('UI-gate: de noot op 320 px met 200% tekst', async ({ page }) => {
    const frame = await openNoten(page);
    // The note first, then 200%: the bigger header and footer make the paginator lay the book out
    // again, and a tap during that misses the reference. The sheet sizes in rem, so it follows.
    await frame.locator('#ref1').click();
    await expect(page.locator('.voetnoot')).toBeVisible();
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await controleerActies(page, '.voetnoot .balk');
    await controleerActies(page, '.voetnoot .acties');
    await bewijs(page, 'smal');
  });
});
