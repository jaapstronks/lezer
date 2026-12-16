// LZ-73 in WebKit: after a jump the bar with the way back makes the page lower, so the book falls
// into pages differently than when it opens again. Loading the book anew shows the passage Jaap
// jumped to, also with that bar still there.
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { maakEpub } from '../tests/helpers/epub.ts';
import { boekFrame, cspWacht, inBeeld, openBegin, toonBalken } from './hulp.ts';
import { E2E } from './omgeving.ts';

const agent = { Authorization: `Bearer ${E2E.agentToken}` };
const BEGIN = 'Dit boek heeft zijn koppen in de lopende tekst.';
const alinea = (n: number) =>
  `<p>Alinea ${n}. Wie leest, schuift steeds een stukje op in de tekst, en de tekst schuift mee met wie leest. Een zin die eerst vanzelf sprak, vraagt bij de tweede lezing om een pauze.</p>`;
// Many headings close together, at every height of the page: with the bar some of them end up on
// a page that begins on the previous page of the book without the bar.
const AANTAL = 12;
const titel = (n: number) => `Stuk ${String.fromCharCode(64 + n)} over lezen`;
const TITELS = Array.from({ length: AANTAL }, (_, i) => titel(i + 1));
// The links go to the heading itself or to an empty anchor in it, as in many an EPUB of Gutenberg.
const LINKS = TITELS.map((_, i) => `<a id="naar${i}" href="h1.xhtml#kop${i}">${i + 1}</a>`).join(
  ' - ',
);
const BODY = `<p>${BEGIN}</p><p>${LINKS}</p>${TITELS.map(
  (titel, i) =>
    `${i % 2 ? `<h2 id="kop${i}">` : `<h2><a id="kop${i}"></a>`}${titel}</h2>${Array.from({ length: 4 }, (_, j) => alinea(i * 10 + j)).join('')}`,
).join('')}`;

async function importeer(request: APIRequestContext, naam: string): Promise<string> {
  const epub = await maakEpub({
    titel: naam,
    hoofdstukken: [{ titel: 'Lopende tekst', body: BODY }],
  });
  const res = await request.post('/api/boeken', {
    headers: { ...agent, 'Content-Type': 'application/epub+zip' },
    data: Buffer.from(epub),
  });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { boek: { id: string } }).boek.id;
}

/** Loads the book anew with the bar still there; tells whether the heading is in view again. */
async function heropen(page: Page, titel: string): Promise<boolean> {
  await expect.poll(() => inBeeld(page, titel)).toBe(true);
  await expect(page.locator('.terug')).toBeVisible();
  // The position is saved 1.5 s after the last move.
  await page.waitForTimeout(1_800);
  await page.reload();
  await expect(page.getByText('Boek laden…')).toBeHidden({ timeout: 15_000 });
  await expect(page.locator('.terug')).toHaveCount(0);
  return inBeeld(page, titel);
}

test('na een sprong via Inhoud opent het boek weer bij de kop, ook als de balk nog stond', async ({
  page,
  request,
}, info) => {
  test.setTimeout(120_000);
  const csp = cspWacht(page);
  const id = await importeer(request, `Heropenen ${info.project.name}`);
  try {
    const gezet = await request.put(`/api/boeken/${id}/inhoud`, {
      headers: agent,
      data: { koppen: TITELS.map((titel) => ({ titel })) },
    });
    expect(gezet.status(), await gezet.text()).toBe(200);
    await openBegin(page, id, BEGIN);
    const mis: string[] = [];
    for (const titel of TITELS) {
      await toonBalken(page);
      await page.getByRole('button', { name: 'Inhoud', exact: true }).click();
      await page.getByRole('tab', { name: 'Inhoud' }).click();
      await page.locator('.navigatie').getByRole('button', { name: titel }).click();
      if (!(await heropen(page, titel))) mis.push(titel);
    }
    expect(mis).toEqual([]);
    expect(csp).toEqual([]);
  } finally {
    await request.delete(`/api/boeken/${id}`, { headers: { Origin: E2E.origin } });
  }
});

test('na een link in het boek naar een kop of een leeg anker ook', async ({
  page,
  request,
}, info) => {
  test.setTimeout(120_000);
  const id = await importeer(request, `Heropenen via link ${info.project.name}`);
  try {
    const mis: string[] = [];
    for (const [i, titel] of TITELS.entries()) {
      await openBegin(page, id, BEGIN);
      const frame = await boekFrame(page, BEGIN);
      // Held for longer than a frame, like a real tap. WebKit on Linux (CI) focuses a clicked
      // link, and foliate goes to what gets focus one frame later: after a click without any
      // duration that comes after the jump, and undoes it. Safari does not focus a tapped link.
      await frame.locator(`#naar${i}`).click({ delay: 100 });
      if (!(await heropen(page, titel))) mis.push(titel);
    }
    expect(mis).toEqual([]);
  } finally {
    await request.delete(`/api/boeken/${id}`, { headers: { Origin: E2E.origin } });
  }
});
