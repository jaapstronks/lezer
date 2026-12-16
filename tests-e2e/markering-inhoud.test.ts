// LZ-49 in WebKit: a mark with a note or a thread is drawn apart from its colour (a dotted line
// under it and a dot after it, in the theme's ink), so two marks of one colour still differ.
// Adding a note redraws the mark. In the panel the bar with Sluit stays in view while the
// thread scrolls. Screenshots in lz-49-markering-inhoud/ under .scratch/e2e-bewijs/.
import { expect, test, type Page } from '@playwright/test';
import { bewijsPad, boeken, openBoek } from './hulp.ts';
import { E2E } from './omgeving.ts';

/** A different paragraph per project, so the two runs do not share a mark. */
const alinea = (n: number) =>
  `Alinea ${test.info().project.name === 'webkit-iphone' ? n : n + 1}. Wie leest`;

const alsAgent = { Authorization: `Bearer ${E2E.agentToken}`, 'X-Lezer-Agent': 'e2e-inhoud' };

async function markeer(request: any, zin: string, noot?: string): Promise<string> {
  const res = await request.post('/api/annotaties', {
    headers: alsAgent,
    data: { boek: boeken().gewoon, citaat: { exact: zin }, kleur: 'geel', ...(noot && { noot }) },
  });
  expect(res.ok()).toBe(true);
  return (await res.json()).annotatie.id;
}

// foliate attaches closed shadow roots; in this test they open, so the overlay can be counted.
test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    const eigen = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (opties: ShadowRootInit) {
      return eigen.call(this, { ...opties, mode: 'open' });
    };
  }),
);

/** The drawings in foliate's overlay, through its shadow roots: per mark, with or without content. */
const tekeningen = (page: Page) =>
  page.evaluate(() => {
    const uit = { gewoon: 0, inhoud: 0, stippen: 0, lijnen: 0 };
    const loop = (root: Document | ShadowRoot | Element) => {
      for (const el of root.querySelectorAll('*')) {
        if (el.shadowRoot) loop(el.shadowRoot);
        if (el instanceof SVGGElement && el.getAttribute('fill') && !el.closest('[data-inhoud]'))
          uit.gewoon++;
        if (el instanceof SVGGElement && el.hasAttribute('data-inhoud')) {
          uit.inhoud++;
          uit.stippen += el.querySelectorAll('circle').length;
          uit.lijnen += el.querySelectorAll('line').length;
          const inkt = getComputedStyle(el.querySelector('circle')!).fill;
          if (!inkt || inkt === 'none') throw new Error('the dot has no ink');
        }
      }
    };
    loop(document);
    return uit;
  });

/** What the server holds for the first section: marks with and without a note or thread. */
async function verwacht(request: any) {
  const { annotaties } = await (
    await request.get(`/api/boeken/${boeken().gewoon}/annotaties`, { headers: alsAgent })
  ).json();
  // One drawing per place: marks on the same CFI share it, with content when one has it.
  const plekken = new Map<string, boolean>();
  for (const a of annotaties as {
    sectie_idx: number;
    cfi: string;
    noot: string | null;
    berichten: unknown[];
  }[])
    if (a.sectie_idx === 1)
      plekken.set(a.cfi, Boolean(plekken.get(a.cfi) || a.noot?.trim() || a.berichten.length));
  const inhoud = [...plekken.values()].filter(Boolean).length;
  return { gewoon: plekken.size - inhoud, inhoud, stippen: inhoud };
}

test('a mark with a note gets a line and a dot; one without stays a plain highlight', async ({
  page,
  request,
}) => {
  const zonder = alinea(15);
  await markeer(request, zonder);
  const met = await markeer(request, alinea(17), 'Met een noot eronder.');
  const stand = await verwacht(request);
  expect(stand.inhoud).toBeGreaterThanOrEqual(1);
  expect(stand.gewoon).toBeGreaterThanOrEqual(1);
  await openBoek(page, boeken().gewoon, zonder);

  // The overlay draws every mark of the section, also those of the other project's run.
  await expect.poll(() => tekeningen(page)).toMatchObject(stand);
  expect((await tekeningen(page)).lijnen).toBeGreaterThanOrEqual(stand.inhoud);
  if (test.info().project.name !== 'webkit-iphone') return;
  // Evidence: both on screen, the one without and the one with a note right under it.
  await page.goto(`/boek/${boeken().gewoon}?annotatie=${met}`);
  await page.getByRole('button', { name: 'Sluit' }).click();
  await page.screenshot({ path: bewijsPad('lz-49-markering-inhoud', 'licht') });

  // Dark, through the menu as Jaap does it: the ink follows the theme.
  await page.getByRole('button', { name: 'Weergave' }).click();
  await page.getByRole('button', { name: 'Donker' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).toHaveAttribute('data-thema', 'donker');
  await page.waitForTimeout(300);
  await page.screenshot({ path: bewijsPad('lz-49-markering-inhoud', 'donker') });
});

test('adding a note redraws the mark with its line and dot', async ({ page, request }) => {
  const id = await markeer(request, alinea(19));
  const voor = await verwacht(request);
  await page.goto(`/boek/${boeken().gewoon}?annotatie=${id}`);
  await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => tekeningen(page)).toMatchObject(voor);

  // Another test may have marked the same words: this mark's own button.
  await page.locator(`#bewerk-${id}`).click();
  await page.locator(`#noot-${id}`).fill('Later nalezen.');
  await page.getByRole('button', { name: 'Bewaar noot' }).click();
  await expect
    .poll(() => tekeningen(page))
    .toMatchObject({ gewoon: voor.gewoon - 1, inhoud: voor.inhoud + 1, stippen: voor.inhoud + 1 });
});

test('Sluit stays in view when the thread in the panel scrolls', async ({ page, request }) => {
  const id = await markeer(request, alinea(41), 'Een lange noot.\n\n'.repeat(40));
  await page.goto(`/boek/${boeken().gewoon}?annotatie=${id}`);
  await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible({ timeout: 20_000 });
  const paneel = page.locator('.paneel');
  await paneel.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect.poll(() => paneel.evaluate((el) => el.scrollTop)).toBeGreaterThan(200);

  const sluit = page.getByRole('button', { name: 'Sluit' });
  const vak = await paneel.boundingBox();
  const knop = await sluit.boundingBox();
  expect(knop!.y).toBeGreaterThanOrEqual(vak!.y);
  // At the top: on a phone under the grip (LZ-53, at least 44 px), on the Mac right there.
  expect(knop!.y + knop!.height).toBeLessThan(vak!.y + 130);
  // Nothing of the thread lies over it: the tap reaches the button.
  const bovenop = await sluit.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el;
  });
  expect(bovenop).toBe(true);
  if (test.info().project.name === 'webkit-iphone')
    await page.screenshot({ path: bewijsPad('lz-49-markering-inhoud', 'paneel-gescrold') });
  await sluit.click();
  await expect(paneel).toHaveCount(0);
});
