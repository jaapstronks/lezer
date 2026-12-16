// LZ-44 in WebKit: an agent links a mark to a Dash document. The link it gets back opens the book
// on the mark with the note in view; the note shows its link with "Dash" as destination; Bewerk
// noot opens the textarea with Bewaar and Annuleer; Kopieer link copies the mark's address and
// Kopieer link naar deze plek (navigation panel, Bladwijzers) the start of the page, which opens
// the same place again. Both action groups pass the ui-action-layout gate at 320 px with 200%
// text. Screenshots for the PR in lz-44-links/ under the evidence folder (omgeving.ts).
import { expect, test, type Page } from '@playwright/test';
import {
  bewijsPad,
  boekFrame,
  boeken,
  controleerActies,
  inBeeld,
  openBegin,
  toonBalken,
} from './hulp.ts';
import { E2E } from './omgeving.ts';

const DASH = 'https://dash.example:8788/open/document/lezer-analyse-e2e';
const HOOFDSTUK = 'Een markering zonder noot is een vraag die nog niet gesteld is.';
const agent = { Authorization: `Bearer ${E2E.agentToken}`, 'X-Lezer-Agent': 'e2e-links' };

test.use({ viewport: { width: 320, height: 640 } });

/** What the page copies lands in window.__gekopieerd instead of the system clipboard. */
async function vangKlembord(page: Page) {
  await page.addInitScript(() => {
    const schrijf = async (tekst: string) => {
      (window as unknown as { __gekopieerd?: string }).__gekopieerd = tekst;
    };
    if (navigator.clipboard)
      Object.defineProperty(navigator.clipboard, 'writeText', { value: schrijf });
    else Object.defineProperty(navigator, 'clipboard', { value: { writeText: schrijf } });
  });
}

const gekopieerd = (page: Page) =>
  page.evaluate(() => (window as unknown as { __gekopieerd?: string }).__gekopieerd ?? null);

async function groot(page: Page) {
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
}

async function bewijs(page: Page, naam: string, inBeeldKnop?: string) {
  if (test.info().project.name !== 'webkit-iphone') return;
  if (inBeeldKnop) await page.getByRole('button', { name: inBeeldKnop }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: bewijsPad('lz-44-links', naam) });
}

test('a mark linked to a Dash document: link back, note with Dash, edit, copy', async ({
  page,
  request,
}) => {
  const iphone = test.info().project.name === 'webkit-iphone';
  const res = await request.post('/api/annotaties', {
    headers: agent,
    data: {
      boek: boeken().gewoon,
      citaat: { exact: `Alinea ${iphone ? 33 : 34}. Wie leest` },
      noot: `Zie [Analyse alinea](${DASH}).`,
    },
  });
  expect(res.ok()).toBe(true);
  const { annotatie } = await res.json();
  // What the agent puts in the document: the address of the mark.
  expect(annotatie.link).toBe(`${E2E.origin}/boek/${boeken().gewoon}?annotatie=${annotatie.id}`);

  await vangKlembord(page);
  await page.goto(annotatie.link);
  await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible({ timeout: 20_000 });

  // The note as Markdown: the link opens the document outside the reader, named Dash.
  const noot = page.locator('.paneel .notitie');
  const link = noot.getByRole('link');
  await expect(link).toHaveAttribute('href', DASH);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveText(/Analyse alinea\s*\(Dash\)/);
  await expect(page.locator('textarea[id^="noot-"]')).toHaveCount(0);

  await groot(page);
  await controleerActies(page, '.notitie-acties');
  await bewijs(page, 'noot-met-dash', 'Bewerk noot');

  // Kopieer link: the same address the agent got, and a short confirmation.
  await page.getByRole('button', { name: 'Kopieer link' }).click();
  await expect(page.locator('.notitie-acties [data-kopieer]')).toHaveText('Gekopieerd');
  expect(await gekopieerd(page)).toBe(annotatie.link);
  await controleerActies(page, '.notitie-acties');
  await bewijs(page, 'gekopieerd', 'Bewerk noot');

  // Bewerk noot: the textarea with the note, Annuleer goes back without a change.
  await page.getByRole('button', { name: 'Bewerk noot' }).click();
  const vak = page.locator('textarea[id^="noot-"]');
  await expect(vak).toBeFocused();
  await expect(vak).toHaveValue(`Zie [Analyse alinea](${DASH}).`);
  await controleerActies(page, '.notitie-acties');
  await bewijs(page, 'noot-bewerken', 'Annuleer');
  await vak.fill('Iets anders');
  await page.getByRole('button', { name: 'Annuleer' }).click();
  await expect(noot).toContainText('Analyse alinea');
  await expect(page.getByRole('button', { name: 'Bewerk noot' })).toBeFocused();

  // Bewaar: the new note shows, and the server has it.
  await page.getByRole('button', { name: 'Bewerk noot' }).click();
  await vak.fill('Een **nieuwe** noot.');
  await page.getByRole('button', { name: 'Bewaar noot' }).click();
  await expect(noot.locator('strong')).toHaveText('nieuwe');
  await expect
    .poll(async () => {
      const { annotaties } = await (
        await request.get(`/api/boeken/${boeken().gewoon}/annotaties`, { headers: agent })
      ).json();
      return annotaties.find((a: { id: string }) => a.id === annotatie.id)?.noot;
    })
    .toBe('Een **nieuwe** noot.');
});

test('Kopieer link naar deze plek: the start of the page, which opens there again', async ({
  page,
}) => {
  await vangKlembord(page);
  await openBegin(page);
  await toonBalken(page);
  await page.getByRole('button', { name: 'Inhoud', exact: true }).click();
  await page.getByRole('tab', { name: /^Bladwijzers/ }).click();
  await groot(page);
  await controleerActies(page, '.plek');
  await page.getByRole('button', { name: 'Kopieer link naar deze plek' }).click();
  await expect(page.locator('.plek [data-kopieer]')).toHaveText('Gekopieerd');
  await controleerActies(page, '.plek');
  await bewijs(page, 'plek-gekopieerd');

  const plek = await gekopieerd(page);
  expect(plek).toMatch(new RegExp(`^${E2E.origin}/boek/${boeken().gewoon}\\?cfi=epubcfi`));
  // Read on in the second chapter first (its position is saved), so only the link can bring
  // the reader back to the start of the first. A reload drops the 200% text first.
  await page.reload();
  await boekFrame(page, '');
  await toonBalken(page);
  await page.getByRole('button', { name: 'Inhoud', exact: true }).click();
  await page.getByRole('tab', { name: 'Inhoud' }).click();
  await page.getByRole('button', { name: 'Tweede hoofdstuk' }).click();
  await expect.poll(() => inBeeld(page, HOOFDSTUK)).toBe(true);
  await page.locator('.terug').getByRole('button', { name: 'Blijf hier' }).click();
  await page.waitForTimeout(2_000);
  await page.goto('/');
  await page.goto(plek!);
  await expect.poll(() => inBeeld(page, 'Het zijn is het zijn'), { timeout: 20_000 }).toBe(true);
  await expect(page.getByText('Die plek is niet (meer) in dit boek te vinden.')).toHaveCount(0);
});
