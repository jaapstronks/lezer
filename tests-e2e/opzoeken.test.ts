// LZ-62 in WebKit: Opzoeken in the selection bar. The server starts the fake claude of the unit
// tests (playwright.config.ts), which answers in three lines. The card sits on the bar above the
// buttons; a tap beside the selection takes bar and card away; the same selection again comes
// from the page's memory; offline gives the connection message and nothing in the write queue.
// UI-gate at 320 px with 200% text, screenshots for the PR in lz-62-opzoeken/ under
// .scratch/e2e-bewijs/, or elsewhere with LEZER_BEWIJS=<dir> (omgeving.ts).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Frame, type Locator, type Page } from '@playwright/test';
import {
  bewijsPad,
  boeken,
  boekFrame,
  controleerActies,
  openBegin,
  openBoek,
  selecteer,
} from './hulp.ts';
import { E2E } from './omgeving.ts';
import { fouten } from '../src/i18n/nl.ts';
import { teksten } from '../src/i18n/taal.ts';

test.use({ viewport: { width: 320, height: 640 } });

const groot = (page: Page) => page.addStyleTag({ content: 'html { font-size: 200% !important; }' });

async function bewijs(page: Page, naam: string, map = 'lz-62-opzoeken') {
  if (test.info().project.name !== 'webkit-iphone') return;
  await page.screenshot({ path: bewijsPad(map, naam) });
}

async function controleerKaart(kaart: Locator) {
  await expect(kaart).toBeInViewport({ ratio: 1 });
  expect(
    await kaart.evaluate((el) => el.scrollHeight - el.clientHeight),
    'the complete lookup text fits in the card',
  ).toBeLessThanOrEqual(1);
  const balk = kaart.locator('..');
  expect(
    await balk.evaluate((el) => el.scrollHeight - el.clientHeight),
    'the card and all actions fit in the bar together',
  ).toBeLessThanOrEqual(1);
}

/** What the fake claude saw, one entry per lookup that reached it. */
const verslagen = (): { selectie: string; prompt: string }[] => {
  const pad = join(E2E.thuis, 'opzoek-verslag.jsonl');
  if (!existsSync(pad)) return [];
  return readFileSync(pad, 'utf8')
    .trim()
    .split('\n')
    .map((r) => JSON.parse(r));
};
const aanroepen = (selectie: string) => verslagen().filter((v) => v.selectie === selectie).length;

/**
 * A tap in the book beside the selection, as a finger would: on a word that is in view, outside
 * the selection and not under the bar.
 */
async function tikErnaast(page: Page, boek: Frame) {
  const iframe = (await (await boek.frameElement()).boundingBox())!;
  const vlak = (await page.locator('.boekvlak').boundingBox())!;
  const balk = (await page.locator('.markeerbalk').boundingBox())!;
  const woorden = await boek.evaluate(() => {
    const sel = document.getSelection();
    const gekozen = sel?.rangeCount ? sel.getRangeAt(0) : null;
    const uit: { x: number; y: number }[] = [];
    const loper = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t = loper.nextNode(); t; t = loper.nextNode()) {
      for (const m of (t.nodeValue ?? '').matchAll(/\S+/g)) {
        const r = document.createRange();
        r.setStart(t, m.index);
        r.setEnd(t, m.index + m[0].length);
        // Overlap: the word ends after the selection starts and starts before it ends.
        const overlapt =
          gekozen &&
          r.compareBoundaryPoints(Range.START_TO_END, gekozen) > 0 &&
          r.compareBoundaryPoints(Range.END_TO_START, gekozen) < 0;
        if (overlapt) continue;
        const { x, y, width, height } = r.getBoundingClientRect();
        if (width > 0) uit.push({ x: x + width / 2, y: y + height / 2 });
      }
    }
    return uit;
  });
  const binnen = (p: { x: number; y: number }, b: typeof vlak) =>
    p.x > b.x && p.x < b.x + b.width && p.y > b.y && p.y < b.y + b.height;
  const plek = woorden
    .map((w) => ({ x: iframe.x + w.x, y: iframe.y + w.y }))
    .find((p) => binnen(p, vlak) && !binnen(p, balk));
  expect(plek, 'a word in view beside the bar').toBeTruthy();
  await page.mouse.click(plek!.x, plek!.y);
}

/** The writes waiting in this device's queue (IndexedDB, LZ-7). */
const inWachtrij = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((klaar, fout) => {
        const open = indexedDB.open('lezer');
        open.onerror = () => fout(open.error);
        open.onsuccess = () => {
          const d = open.result;
          if (!d.objectStoreNames.contains('rij')) return klaar(0);
          const tel = d.transaction('rij').objectStore('rij').count();
          tel.onsuccess = () => klaar(tel.result);
          tel.onerror = () => fout(tel.error);
        };
      }),
  );

test('Opzoeken: the answer in the card, the bar stays; a tap beside takes both away', async ({
  page,
}) => {
  // At the first page: the selection and the words beside it are in view.
  await openBegin(page);
  const boek = await boekFrame(page, 'Het zijn is het zijn');
  await selecteer(boek, 'zijnde');
  const knop = page.getByRole('button', { name: 'Opzoeken', exact: true });
  const kaart = page.locator('.markeerbalk .opzoek');
  const voor = aanroepen('zijnde');
  await knop.click();
  await expect(kaart).toContainText('zijnde (nep, zelfstandig naamwoord)');
  await expect(kaart.locator('.eerste')).toHaveText('zijnde (nep, zelfstandig naamwoord)');
  await expect(kaart).toHaveAttribute('aria-live', 'polite');
  // Plain text: the fake's ** came out on the server, nothing became markup.
  await expect(kaart.locator('strong, b, em, a')).toHaveCount(0);
  expect(aanroepen('zijnde')).toBe(voor + 1);
  // The text around the selection went along, from the book itself.
  const prompt = verslagen().findLast((v) => v.selectie === 'zijnde')!.prompt;
  expect(prompt).toContain('<<<voor\nEerste hoofdstuk Het zijn is het zijn van een\n>>>');
  expect(prompt).toMatch(/<<<na\n, zegt de eerste zin, en het zijn van een zijnde is niet zelf/);
  expect(prompt).toContain('Titel: Gewoon boek');
  // The selection stays: marking it is still possible.
  await expect(page.getByRole('button', { name: 'Markeer', exact: true })).toBeEnabled();
  await controleerActies(page, '.markeerbalk');
  await bewijs(page, 'kaartje-gewoon');

  await tikErnaast(page, boek);
  await expect(page.locator('.markeerbalk')).toHaveCount(0);
  await expect(kaart).toHaveCount(0);

  // The same selection again: from this page's memory, no new call.
  await selecteer(boek, 'zijnde');
  await knop.click();
  await expect(kaart.locator('.eerste')).toHaveText('zijnde (nep, zelfstandig naamwoord)');
  expect(aanroepen('zijnde')).toBe(voor + 1);
  // Another selection clears the card.
  await selecteer(boek, 'eerste zin');
  await expect(kaart).toBeEmpty();
});

test('UI-gate: four buttons and the card at 320 px with 200% text', async ({ page }) => {
  const boek = await openBoek(page, boeken().gewoon, 'Het zijn is het zijn');
  await groot(page);
  await selecteer(boek, 'niet zelf');
  await expect(page.getByRole('button', { name: 'Opzoeken', exact: true })).toBeVisible();
  await controleerActies(page, '.markeerbalk');
  await bewijs(page, 'markeerbalk');
  await page.getByRole('button', { name: 'Opzoeken', exact: true }).click();
  const kaart = page.locator('.markeerbalk .opzoek');
  await expect(kaart.locator('p')).toHaveText([
    'niet zelf (nep, zelfstandig naamwoord)',
    'De betekenis hier, volgens de nep-claude.',
    'NL: nep',
  ]);
  await controleerKaart(kaart);
  await controleerActies(page, '.markeerbalk');
  await bewijs(page, 'antwoord', 'lz-67-opzoekkaartje');
  await bewijs(page, 'kaartje');
});

test.describe('Lookup server error', () => {
  // The reader's service worker otherwise handles this request before Playwright can mock it.
  test.use({ serviceWorkers: 'block' });

  for (const [code, status, taal, bericht] of [
    ['even_wachten', 429, 'nl', fouten.evenWachten],
    ['model_onbeschikbaar', 403, 'nl', fouten.modelOnbeschikbaar],
    ['model_onbeschikbaar', 403, 'en', teksten.en.fouten.modelOnbeschikbaar],
  ] as const) {
    test(`UI-gate: ${code} fits at 320 px with 200% text in ${taal}`, async ({ page }) => {
      if (taal === 'en') {
        await page.goto('/instellingen');
        await page.locator('#taal').selectOption('en');
        await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
      }
      const boek = await openBoek(page, boeken().gewoon, 'Het zijn is het zijn');
      await groot(page);
      await page.route('**/api/opzoeken', (route) =>
        route.fulfill({ status, json: { fout: { code, bericht } } }),
      );
      await selecteer(boek, 'zijnde');
      await page
        .getByRole('button', { name: teksten[taal].copy.lezer.opzoeken.knop, exact: true })
        .click();
      const kaart = page.locator('.markeerbalk .opzoek');
      await expect(kaart).toHaveText(bericht);
      await controleerKaart(kaart);
      await controleerActies(page, '.markeerbalk');
      await bewijs(
        page,
        code === 'even_wachten' ? 'foutmelding' : `opzoekmodel-onbeschikbaar-${taal}`,
        code === 'even_wachten' ? 'lz-67-opzoekkaartje' : 'lz-93',
      );
    });
  }
});

test('Opzoeken offline: the connection message, nothing in the queue; too long: a message', async ({
  page,
  context,
}) => {
  const boek = await openBoek(page, boeken().gewoon, 'Het zijn is het zijn');
  await groot(page);
  const kaart = page.locator('.markeerbalk .opzoek');
  const knop = page.getByRole('button', { name: 'Opzoeken', exact: true });

  // More than 300 characters: three paragraphs.
  await boek.evaluate(() => {
    const alineas = Array.from(document.querySelectorAll('p')).filter((p) =>
      /^Alinea [123]\./.test(p.textContent ?? ''),
    );
    const r = document.createRange();
    r.setStartBefore(alineas[0]!);
    r.setEndAfter(alineas[2]!);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(r);
  });
  await knop.click();
  await expect(kaart).toHaveText('Selecteer hooguit een zin of twee om op te zoeken.');
  await controleerKaart(kaart);

  await context.setOffline(true);
  try {
    const voor = aanroepen('pauze');
    const wacht = await inWachtrij(page);
    await selecteer(boek, 'pauze');
    await knop.click();
    await expect(kaart).toHaveText('Opzoeken vraagt verbinding.');
    await controleerKaart(kaart);
    await controleerActies(page, '.markeerbalk');
    await bewijs(page, 'offline');
    await bewijs(page, 'offline', 'lz-67-opzoekkaartje');
    expect(await inWachtrij(page)).toBe(wacht);
    await expect(page.locator('.sync')).toHaveCount(0);
    expect(aanroepen('pauze')).toBe(voor);
  } finally {
    await context.setOffline(false);
  }
});
