// LZ-25: searching in the reader. A word gives a list of hits with context; a tap on the second
// jumps there (the navigation jump, with the way back) and lights it up; the hit bar steps to the
// next and previous hit; Klaar ends the search. The sheet, the field and the hit bar pass the
// ui-action-layout gate at 320 px with 200% text. Screenshots for the PR in lz-25-zoeken/.
import { expect, test, type Page } from '@playwright/test';
import {
  bewijsPad,
  blader,
  controleerActies,
  cspWacht,
  inBeeld,
  openBegin,
  toonBalken,
  voortgang,
} from './hulp.ts';

const ZIN = 'Het zijn is het zijn';
// "Alinea 1" is in Alinea 1 and 10 to 19 of the first chapter: 11 hits, the second on a later
// page than the first on a phone.
const VRAAG = 'alinea 1';

async function bewijs(page: Page, naam: string, mac = false) {
  const project = test.info().project.name;
  if (project === 'webkit-iphone') await page.screenshot({ path: bewijsPad('lz-25-zoeken', naam) });
  else if (mac && project === 'webkit-mac')
    await page.screenshot({ path: bewijsPad('lz-25-zoeken', `mac-${naam}`) });
}

const zoekKnop = (page: Page) => page.getByRole('button', { name: 'Zoek', exact: true });
const veld = (page: Page) => page.getByRole('searchbox', { name: 'Zoekwoorden' });
const balk = (page: Page) => page.getByRole('group', { name: 'Zoektreffers' });

async function zoek(page: Page, vraag: string) {
  await toonBalken(page);
  await zoekKnop(page).click();
  await expect(veld(page)).toBeFocused();
  await veld(page).fill(vraag);
  await veld(page).press('Enter');
}

/** Whether the hit on screen is lit up: foliate's overlayer of a loaded section draws it. */
const opgelicht = (page: Page) =>
  page.evaluate(() => {
    const view = document.querySelector('foliate-view') as unknown as {
      renderer: { getContents(): { overlayer?: { element: SVGElement } }[] };
    };
    return view.renderer
      .getContents()
      .some((c) => !!c.overlayer?.element.querySelector('g[fill="#d9822b"]'));
  });

test('zoeken, naar de tweede treffer springen, verder en terug stappen, en klaar', async ({
  page,
}) => {
  const csp = cspWacht(page);
  await openBegin(page);
  const start = await voortgang(page);
  if (test.info().project.name === 'webkit-iphone')
    expect(await inBeeld(page, 'Alinea 10.')).toBe(false);

  await zoek(page, VRAAG);
  await expect(page.locator('.zoeken .status')).toHaveText('11 treffers');
  const treffers = page.locator('.zoeken .regel');
  await expect(treffers).toHaveCount(11);
  // Context around the match, as text, under its chapter.
  await expect(treffers.nth(1)).toContainText('Alinea 10. Wie leest');
  await expect(treffers.nth(1).locator('mark')).toHaveText('Alinea 1');
  await expect(page.locator('.zoeken h3')).toHaveText(['Eerste hoofdstuk']);
  await bewijs(page, 'lijst', true);

  // The second hit: in view, lit up, the bar says where you are, focus on Volgende.
  await treffers.nth(1).click();
  await expect(page.locator('.zoeken')).toHaveCount(0);
  await expect.poll(() => inBeeld(page, 'Alinea 10.')).toBe(true);
  await expect.poll(() => opgelicht(page)).toBe(true);
  await expect(balk(page)).toContainText('2 van 11');
  await expect(page.getByRole('button', { name: 'Volgende treffer' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Terug naar waar je was' })).toBeVisible();
  await bewijs(page, 'treffer', true);
  // The light goes out again.
  await expect.poll(() => opgelicht(page), { timeout: 5_000 }).toBe(false);

  await page.getByRole('button', { name: 'Volgende treffer' }).click();
  await expect(balk(page)).toContainText('3 van 11');
  await expect.poll(() => inBeeld(page, 'Alinea 11.')).toBe(true);
  await page.getByRole('button', { name: 'Vorige treffer' }).click();
  await expect(balk(page)).toContainText('2 van 11');
  await expect.poll(() => inBeeld(page, 'Alinea 10.')).toBe(true);

  // The list again: the same query, the hit you are at marked.
  await toonBalken(page);
  await zoekKnop(page).click();
  await expect(veld(page)).toHaveValue(VRAAG);
  await expect(page.locator('.zoeken .regel[aria-current]')).toContainText('Alinea 10.');
  await page.keyboard.press('Escape');
  await expect(page.locator('.zoeken')).toHaveCount(0);
  await expect(zoekKnop(page)).toBeFocused();

  // Klaar: the bar goes; the way back still brings you to where you were reading.
  await page.getByRole('button', { name: 'Klaar met zoeken' }).click();
  await expect(balk(page)).toHaveCount(0);
  await expect(zoekKnop(page)).toBeFocused();
  await page.getByRole('button', { name: 'Terug naar waar je was' }).click();
  await expect.poll(() => voortgang(page)).toBe(start);
  await expect.poll(() => inBeeld(page, ZIN)).toBe(true);

  expect(csp).toEqual([]);
});

/** Capture the actual spread, page offset and text coordinates after browser layout settles. */
const boekligging = (page: Page) =>
  page.evaluate(async () => {
    await new Promise<void>((ready) =>
      requestAnimationFrame(() => requestAnimationFrame(() => ready())),
    );
    const view = document.querySelector('foliate-view') as unknown as {
      lastLocation?: { cfi: string };
      renderer: HTMLElement & { start: number; getContents(): { doc: Document }[] };
    };
    const vlak = document.querySelector('.boekvlak')!.getBoundingClientRect();
    const regels = view.renderer.getContents().flatMap(({ doc }) => {
      const iframe = doc.defaultView!.frameElement!.getBoundingClientRect();
      return Array.from(doc.querySelectorAll('p')).flatMap((p) => {
        const tekst = doc.createRange();
        tekst.selectNodeContents(p);
        return Array.from(tekst.getClientRects()).flatMap(({ x, y, width, height }) => {
          const links = x + iframe.x;
          const boven = y + iframe.y;
          if (links < vlak.left - 1 || links + width > vlak.right + 1) return [];
          if (boven < vlak.top - 1 || boven + height > vlak.bottom + 1) return [];
          return [[links, boven, width, height]];
        });
      });
    });
    return { vlak: vlak.toJSON(), cfi: view.lastLocation?.cfi, start: view.renderer.start, regels };
  });

for (const verderBladeren of [false, true]) {
  const positie = verderBladeren ? 'na zelf verder bladeren' : 'op de gekozen treffer';
  test(`Klaar behoudt de zichtbare boekregels ${positie}`, async ({ page }) => {
    if (test.info().project.name === 'webkit-mac') {
      // Wider than two normal text columns, with the desktop toolbars.
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    await openBegin(page);
    await zoek(page, VRAAG);
    await expect(page.locator('.zoeken .status')).toHaveText('11 treffers');
    await page.locator('.zoeken .regel').nth(1).click();
    await expect.poll(() => inBeeld(page, 'Alinea 10.')).toBe(true);
    await expect(balk(page)).toContainText('2 van 11');
    if (verderBladeren) {
      const start = (await boekligging(page)).start;
      await blader(page, 'volgende');
      await expect.poll(async () => (await boekligging(page)).start).not.toBe(start);
    }

    const vóór = await boekligging(page);
    const trefferbalk = (await balk(page).boundingBox())!;
    expect(vóór.regels.length).toBeGreaterThan(0);
    expect(vóór.regels.every(([, boven, , hoogte]) => boven! + hoogte! <= trefferbalk.y)).toBe(
      true,
    );
    if (test.info().project.name === 'webkit-mac') {
      const midden = vóór.vlak.x + vóór.vlak.width / 2;
      expect(vóór.regels.some(([links]) => links! < midden)).toBe(true);
      expect(vóór.regels.some(([links]) => links! >= midden)).toBe(true);
    }
    await page.getByRole('button', { name: 'Klaar met zoeken' }).click();
    await expect(balk(page)).toHaveCount(0);
    await expect(zoekKnop(page)).toBeFocused();
    expect(await boekligging(page)).toEqual(vóór);
  });
}

test('niets gevonden zegt dat, zonder trefferbalk; Volgende zonder keuze begint bij deze pagina', async ({
  page,
}) => {
  await openBegin(page);
  await zoek(page, 'xyzzy');
  await expect(page.locator('.zoeken .status')).toHaveText('Niets gevonden voor “xyzzy”.');
  await expect(page.locator('.zoeken .regel')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(balk(page)).toHaveCount(0);

  // Diacritics and case do not matter; closing the list keeps the hits in the bar.
  await zoek(page, 'TWEEDE LEZING');
  await expect(page.locator('.zoeken .status')).toHaveText('60 treffers');
  await page.getByRole('button', { name: 'Sluit' }).click();
  await expect(balk(page)).toContainText('60 treffers');
  await page.getByRole('button', { name: 'Volgende treffer' }).click();
  await expect(balk(page)).toContainText('1 van 60');
  // The hit itself, the first "tweede lezing" of the chapter (in Alinea 1): the start of that
  // paragraph can be on the page before, depending on how much room the book has.
  await expect.poll(() => inBeeld(page, 'tweede lezing')).toBe(true);
  await page.getByRole('button', { name: 'Klaar met zoeken' }).click();
  await page.locator('.terug').getByRole('button', { name: 'Blijf hier' }).click();
});

test('snel na elkaar zoeken: alleen de laatste vraag telt, in de lijst en in het boek', async ({
  page,
}) => {
  await openBegin(page);
  await toonBalken(page);
  await zoekKnop(page).click();
  // Three queries in one go, before the first is through the book: the earlier two must stop,
  // and none of their outlines may stay.
  await page.evaluate(() => {
    const invoer = document.querySelector<HTMLInputElement>('.zoeken input')!;
    for (const vraag of ['tweede lezing', 'het zijn', 'alinea 1']) {
      invoer.value = vraag;
      invoer.dispatchEvent(new Event('input', { bubbles: true }));
      invoer.form!.requestSubmit();
    }
  });
  await expect(page.locator('.zoeken .status')).toHaveText('11 treffers');
  await expect(page.locator('.zoeken .regel mark')).toHaveText(Array(11).fill('Alinea 1'));
  // Every outline in the book is for "alinea 1": as many as its hits on the pages loaded.
  const omlijnd = () =>
    page.evaluate(() => {
      const view = document.querySelector('foliate-view') as unknown as {
        renderer: { getContents(): { doc: Document; overlayer?: { element: SVGElement } }[] };
      };
      return view.renderer.getContents().map((c) => ({
        omlijningen: c.overlayer?.element.querySelectorAll('g[stroke="#d9822b"]').length ?? 0,
        alineas: (c.doc.body.textContent?.match(/alinea 1/gi) ?? []).length,
      }));
    });
  await expect
    .poll(async () => (await omlijnd()).every((s) => s.omlijningen === s.alineas))
    .toBe(true);
});

test('Cmd/Ctrl+F opent het zoeken', async ({ page }) => {
  await openBegin(page);
  await page.keyboard.press('ControlOrMeta+f');
  await expect(veld(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.zoeken')).toHaveCount(0);
});

test.describe('smal', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('UI-gate: zoekknop, zoekblad en trefferbalk op 320 px met 200% tekst', async ({ page }) => {
    await openBegin(page);
    // 200% once the book is ready; the next tap is on the bar, not in the book, which is laid
    // out again for the bigger header and footer.
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await controleerActies(page, '.boven');
    await zoek(page, VRAAG);
    await expect(page.locator('.zoeken .status')).toHaveText('11 treffers');
    await controleerActies(page, '.zoeken .balk');
    await controleerActies(page, '.zoeken .veld');
    const regels = await page.locator('.zoeken .regel').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { hoog: r.height >= 44, binnen: r.right <= document.documentElement.clientWidth };
      }),
    );
    expect(regels.length).toBe(11);
    expect(regels.every((r) => r.hoog && r.binnen)).toBe(true);
    await bewijs(page, 'smal-lijst');
    await page.locator('.zoeken .regel').nth(1).click();
    await expect(balk(page)).toContainText('2 van 11');
    await controleerActies(page, '.trefferbalk');
    await controleerActies(page, '.terug');
    const geraakt = await balk(page).evaluate((balk) =>
      [balk, ...balk.querySelectorAll('.positie, button')].map((el) => {
        const { top, bottom, left, right } = el.getBoundingClientRect();
        const x = (left + right) / 2;
        return [top + 2, (top + bottom) / 2, bottom - 2].every((y) => {
          const raak = document.elementFromPoint(x, y);
          return raak !== null && el.contains(raak);
        });
      }),
    );
    expect(geraakt).toEqual([true, true, true, true, true]);
    await bewijs(page, 'smal-treffer');
    await page.getByRole('button', { name: 'Vorige treffer' }).click();
    await expect(balk(page)).toContainText('1 van 11');
    await page.getByRole('button', { name: 'Volgende treffer' }).click();
    await expect(balk(page)).toContainText('2 van 11');
    await page.getByRole('button', { name: 'Klaar met zoeken' }).click();
    await page.getByRole('button', { name: 'Terug naar waar je was' }).click();
  });
});
