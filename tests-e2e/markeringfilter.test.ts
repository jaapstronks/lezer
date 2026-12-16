// LZ-32: the tab Markeringen filters on colour and on who marked (you or an agent), so Jaap's
// own marks do not drown among an agent's. A filter shows only its marks, the choice is visible
// (the select's value, and a status line for screen readers says how many of how many), and
// Toon alle brings everything back in one tap. Since LZ-52 the filter is one select with Toon
// alle beside it, the tabs one segmented row; both under the ui-action-layout gate at 320 px
// with 200% text, and on one line at iPhone width.
// LZ-64: beside it the select Noot of vraag (Met noot, Met vraag aan agent), combined with the
// first; options with nothing to show next to the other filter are disabled.
// Saves screenshots for the PR in lz-32-markeringfilter/ under the evidence folder (omgeving.ts).
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { E2E } from './omgeving.ts';
import {
  bewijsPad,
  boekFrame,
  boeken,
  controleerActies,
  openBegin,
  selecteer,
  toonBalken,
} from './hulp.ts';

/**
 * As the agent, through plain fetch: Playwright's request context carries the device cookie,
 * and with it the server takes the call for the device's, which may not remove an agent's mark.
 */
const alsAgent = (pad: string, init: RequestInit = {}) =>
  fetch(`${E2E.origin}${pad}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${E2E.agentToken}`,
      'Content-Type': 'application/json',
    },
  });
const JIJ = 'niet zelf een zijnde';
const AGENT_GEEL = 'Alinea 3. Wie leest';
const AGENT_BLAUW = 'Een markering zonder noot';

async function bewijs(page: Page, naam: string, map = 'lz-32-markeringfilter') {
  if (test.info().project.name === 'webkit-iphone')
    await page.screenshot({ path: bewijsPad(map, naam) });
}
const LZ64 = 'lz-64-filter-vraag';

/** Jaap's own yellow mark through the reader, and a yellow one of the agent through the API. */
async function zetMarkeringen(page: Page, request: APIRequestContext): Promise<string[]> {
  await openBegin(page);
  const frame = await boekFrame(page, 'Het zijn is het zijn');
  await selecteer(frame, JIJ);
  const antwoord = page.waitForResponse(
    (r) => r.url().endsWith('/api/annotaties') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Markeer', exact: true }).click();
  const eigen = (await (await antwoord).json()).annotatie.id as string;
  const res = await alsAgent('/api/annotaties', {
    method: 'POST',
    body: JSON.stringify({ boek: boeken().gewoon, citaat: { exact: AGENT_GEEL }, kleur: 'geel' }),
  });
  expect(res.status).toBe(201);
  const vanAgent = ((await res.json()) as { annotatie: { id: string } }).annotatie.id;
  // The live connection brings the agent's mark in; reopening makes sure.
  await openBegin(page);
  return [eigen, vanAgent];
}

async function ruimOp(request: APIRequestContext, [eigen, vanAgent]: string[]) {
  const weg = await request.delete(`/api/annotaties/${eigen}`, {
    headers: { Origin: E2E.origin },
  });
  expect(weg.status()).toBe(200);
  expect((await alsAgent(`/api/annotaties/${vanAgent}`, { method: 'DELETE' })).status).toBe(200);
}

async function openMarkeringen(page: Page) {
  await toonBalken(page);
  await page.getByRole('button', { name: 'Inhoud', exact: true }).click();
  await page.getByRole('tab', { name: /^Markeringen/ }).click();
}

const markering = (page: Page, tekst: string) =>
  page.locator('.navigatie .markering', { hasText: tekst });

const keuze = (page: Page) => page.getByRole('combobox', { name: 'Toon markeringen' });
const erbij = (page: Page) => page.getByRole('combobox', { name: 'Noot of vraag' });

/**
 * Every option that would show nothing next to the other select is disabled, and only those:
 * the count in its label is 0. The neutral options never are.
 */
async function nulIsUit(page: Page) {
  const opties = await page
    .locator('.navigatie .filter option')
    .evaluateAll((os) =>
      (os as HTMLOptionElement[])
        .filter((o) => o.value !== 'alles')
        .map((o) => [o.textContent!.trim(), o.disabled] as const),
    );
  expect(opties.length).toBeGreaterThan(0);
  for (const [tekst, uit] of opties) expect(uit, tekst).toBe(/\(0\)$/.test(tekst));
}

/** A question to an agent in the thread of Jaap's own mark, as the device asks it. */
async function stelVraag(request: APIRequestContext, id: string) {
  const res = await request.post(`/api/annotaties/${id}/berichten`, {
    headers: { Origin: E2E.origin },
    data: { soort: 'vraag', tekst: 'Wat bedoelt de schrijver hier?' },
  });
  expect(res.status()).toBe(201);
}

test('filteren op kleur en op wie markeerde, en in één tik terug naar alles', async ({
  page,
  request,
}) => {
  const ids = await zetMarkeringen(page, request);
  try {
    await openMarkeringen(page);
    const filter = keuze(page);
    await expect(markering(page, JIJ)).toHaveCount(1);
    await expect(markering(page, AGENT_GEEL)).toHaveCount(1);
    await expect(markering(page, AGENT_BLAUW)).toHaveCount(1);
    await bewijs(page, 'na-alles');

    // Alle at the start, without Toon alle; the colours and the authors that occur are there.
    await expect(filter).toHaveValue('alles');
    await expect(filter.locator('option', { hasText: /^Paars/ })).toHaveCount(0);
    await expect(filter.locator('option', { hasText: /^Geel/ })).toHaveCount(1);
    await expect(filter.locator('option', { hasText: /^Jij/ })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Toon alle' })).toHaveCount(0);

    // Geel: both yellow marks, not the blue one; the choice is visible.
    await filter.selectOption('kleur:geel');
    await expect(filter).toHaveValue('kleur:geel');
    await expect(markering(page, JIJ)).toHaveCount(1);
    await expect(markering(page, AGENT_GEEL)).toHaveCount(1);
    await expect(markering(page, AGENT_BLAUW)).toHaveCount(0);
    await expect(page.locator('.navigatie .filterstand')).toContainText('Alleen geel');
    await expect(page.getByRole('button', { name: 'Toon alle' })).toBeVisible();
    await bewijs(page, 'na-geel');

    // Jij: only Jaap's own.
    await filter.selectOption('jij');
    await expect(markering(page, JIJ)).toHaveCount(1);
    await expect(markering(page, AGENT_GEEL)).toHaveCount(0);
    await expect(markering(page, AGENT_BLAUW)).toHaveCount(0);
    await bewijs(page, 'na-jij');

    // The filter stays when the panel closes and opens again.
    await page.keyboard.press('Escape');
    await openMarkeringen(page);
    await expect(filter).toHaveValue('jij');
    await expect(markering(page, AGENT_BLAUW)).toHaveCount(0);

    // Toon alle: one tap, everything back.
    await page.getByRole('button', { name: 'Toon alle' }).click();
    await expect(filter).toHaveValue('alles');
    await expect(markering(page, JIJ)).toHaveCount(1);
    await expect(markering(page, AGENT_GEEL)).toHaveCount(1);
    await expect(markering(page, AGENT_BLAUW)).toHaveCount(1);
    await expect(page.locator('.navigatie .filterstand')).toHaveText('');
  } finally {
    await ruimOp(request, ids);
  }
});

test('filteren op noot en op vraag aan agent, ook samen met kleur (LZ-64)', async ({
  page,
  request,
}) => {
  const ids = await zetMarkeringen(page, request);
  try {
    // Jaap's own yellow mark gets a question; the agent's blue one (opzet.ts) has a note.
    await stelVraag(request, ids[0]!);
    await openBegin(page);
    await openMarkeringen(page);
    const filter = keuze(page);
    const wat = erbij(page);
    await expect(wat).toHaveValue('alles');
    await expect(wat.locator('option', { hasText: /^Met noot \(\d+\)$/ })).toHaveCount(1);
    await expect(wat.locator('option', { hasText: /^Met vraag aan agent \(\d+\)$/ })).toHaveCount(
      1,
    );
    await expect(page.locator('.navigatie .filter .kiezer').nth(1)).toContainText('Noot of vraag');

    // Met vraag aan agent: only the marks with a question in their thread (other tests of the
    // run may leave some in this book), as many as the option says.
    await wat.selectOption('vraag');
    await expect(markering(page, JIJ)).toHaveCount(1);
    const metVraag = Number(
      /\((\d+)\)$/.exec((await wat.locator('option:checked').textContent())!.trim())![1],
    );
    await expect(page.locator('.navigatie .markering')).toHaveCount(metVraag);
    await expect(markering(page, AGENT_GEEL)).toHaveCount(0);
    await expect(markering(page, AGENT_BLAUW)).toHaveCount(0);
    await expect(page.locator('.navigatie .filterstand')).toContainText(
      'Alleen markeringen met een vraag aan een agent',
    );
    await expect(page.getByRole('button', { name: 'Toon alle' })).toBeVisible();
    await bewijs(page, 'na-vraag', LZ64);

    // Met noot: only the mark with a note.
    await wat.selectOption('noot');
    await expect(markering(page, AGENT_BLAUW)).toHaveCount(1);
    await expect(markering(page, JIJ)).toHaveCount(0);
    await expect(markering(page, AGENT_GEEL)).toHaveCount(0);
    await expect(page.locator('.navigatie .filterstand')).toContainText(
      'Alleen markeringen met noot',
    );
    await bewijs(page, 'na-noot', LZ64);

    // Combined with a colour: yellow with a question. Blue has no question, so it is disabled.
    await wat.selectOption('vraag');
    await filter.selectOption('kleur:geel');
    await expect(markering(page, JIJ)).toHaveCount(1);
    await expect(markering(page, AGENT_GEEL)).toHaveCount(0);
    await expect(page.locator('.navigatie .filterstand')).toContainText(
      'Alleen geel met een vraag aan een agent',
    );
    await nulIsUit(page);
    // And with who marked.
    await filter.selectOption('jij');
    await expect(markering(page, JIJ)).toHaveCount(1);
    await nulIsUit(page);

    // Both stay when the panel closes and opens again; Toon alle clears both in one tap.
    await page.keyboard.press('Escape');
    await openMarkeringen(page);
    await expect(filter).toHaveValue('jij');
    await expect(wat).toHaveValue('vraag');
    await page.getByRole('button', { name: 'Toon alle' }).click();
    await expect(filter).toHaveValue('alles');
    await expect(wat).toHaveValue('alles');
    await expect(markering(page, JIJ)).toHaveCount(1);
    await expect(markering(page, AGENT_GEEL)).toHaveCount(1);
    await expect(markering(page, AGENT_BLAUW)).toHaveCount(1);
    await expect(page.locator('.navigatie .filterstand')).toHaveText('');
  } finally {
    await ruimOp(request, ids);
  }
});

test.describe('smal', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('UI-gate: de filterregel op 320 px met 200% tekst', async ({ page, request }) => {
    const ids = await zetMarkeringen(page, request);
    try {
      await stelVraag(request, ids[0]!);
      await openBegin(page);
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      await openMarkeringen(page);
      await controleerActies(page, '.navigatie .tabs');
      await controleerActies(page, '.navigatie .filter');
      await keuze(page).selectOption('agent');
      await controleerActies(page, '.navigatie .filter');
      await keuze(page).selectOption('kleur:blauw');
      await controleerActies(page, '.navigatie .filter');
      await expect(markering(page, JIJ)).toHaveCount(0);
      await bewijs(page, 'smal-filter');
      // LZ-64: the longest choice of the second filter beside a colour, and Toon alle.
      await keuze(page).selectOption('kleur:geel');
      await erbij(page).selectOption('vraag');
      await expect(markering(page, JIJ)).toHaveCount(1);
      await controleerActies(page, '.navigatie .filter');
      await page.locator('.navigatie .filter').scrollIntoViewIfNeeded();
      await bewijs(page, 'smal', LZ64);
      await keuze(page).selectOption('alles');
      await erbij(page).selectOption('noot');
      await controleerActies(page, '.navigatie .filter');
    } finally {
      await ruimOp(request, ids);
    }
  });
});

test.describe('iPhone', () => {
  test.use({ viewport: { width: 393, height: 660 } });

  test('tabs op één rij, de twee keuzelijsten op één regel (LZ-52, LZ-64)', async ({
    page,
    request,
  }) => {
    const ids = await zetMarkeringen(page, request);
    try {
      await stelVraag(request, ids[0]!);
      await openBegin(page);
      await openMarkeringen(page);
      await keuze(page).selectOption('kleur:geel');
      // One line: every element overlaps the vertical middle of the first.
      const opEenRegel = (sel: string) =>
        page.locator(sel).evaluateAll((els) => {
          const r = els.map((el) => el.getBoundingClientRect());
          const midden = r[0]!.top + r[0]!.height / 2;
          return r.length > 1 && r.every((x) => x.top < midden && x.bottom > midden);
        });
      expect(await opEenRegel('.navigatie .tabs .knop')).toBe(true);
      // The two selects share a line; Toon alle sits beside them while it fits and otherwise
      // goes whole to the next line (with counts of two digits it does not fit at this width).
      expect(await opEenRegel('.navigatie .filter .kiezer')).toBe(true);
      await controleerActies(page, '.navigatie .tabs');
      await controleerActies(page, '.navigatie .filter');
      await bewijs(page, 'iphone-compact');
      // Also with the longest choice of the second select, the case LZ-64 is for.
      await erbij(page).selectOption('vraag');
      expect(await opEenRegel('.navigatie .filter .kiezer')).toBe(true);
      await controleerActies(page, '.navigatie .filter');
      await bewijs(page, 'iphone', LZ64);
    } finally {
      await ruimOp(request, ids);
    }
  });
});
