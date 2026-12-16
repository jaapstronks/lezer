// LZ-46 in WebKit: the message field of the panel after Jaap's toets of LZ-27. Vraag de agent
// shows Versturen… until the server has it, then a waiting bubble with its running time where the
// answer will come (still dots under reduced motion); Notitie is a message without a task and
// gets no answer; an empty note stays folded behind Noot toevoegen; Verwijder markering sits
// apart at the bottom; in the dark scheme the field stands out (LZ-48). Action groups at 320 px
// with 200% text (ui-action-layout), screenshots in lz-46-vraag-notitie/ under
// .scratch/e2e-bewijs/, or elsewhere with LEZER_BEWIJS=<dir>.
import { expect, test, type Page } from '@playwright/test';
import { bewijsPad, boeken, controleerActies, openBoek, selecteer } from './hulp.ts';
import { E2E } from './omgeving.ts';

test.use({ viewport: { width: 320, height: 640 } });

const groot = (page: Page) => page.addStyleTag({ content: 'html { font-size: 200% !important; }' });

async function bewijs(page: Page, naam: string, inBeeld?: string) {
  if (test.info().project.name !== 'webkit-iphone') return;
  if (inBeeld) await page.locator(inBeeld).first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: bewijsPad('lz-46-vraag-notitie', naam) });
}

/** A different paragraph per project, so the two runs do not share a mark. */
const alinea = (n: number) =>
  `Alinea ${test.info().project.name === 'webkit-iphone' ? n : n + 1}. Wie leest`;

const alsAgent = { Authorization: `Bearer ${E2E.agentToken}`, 'X-Lezer-Agent': 'e2e-notitie' };

async function markeringVanAgent(request: any, zin: string): Promise<string> {
  const res = await request.post('/api/annotaties', {
    headers: alsAgent,
    data: { boek: boeken().gewoon, citaat: { exact: zin } },
  });
  expect(res.ok()).toBe(true);
  return (await res.json()).annotatie.id;
}

async function openMarkering(page: Page, id: string) {
  await page.goto(`/boek/${boeken().gewoon}?annotatie=${id}`);
  await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible({ timeout: 20_000 });
  await groot(page);
}

const veld = (page: Page) => page.locator('textarea[id^="bericht-"]');

test('Vraag de agent: Versturen…, then a waiting bubble until the answer is there', async ({
  page,
}) => {
  const zin = alinea(27);
  const boek = await openBoek(page, boeken().gewoon, zin);
  await groot(page);
  await selecteer(boek, zin);
  await page.getByRole('button', { name: 'Vraag' }).click();
  await expect(veld(page)).toBeFocused();
  // An empty thread: the plain label; an empty note: folded behind Noot toevoegen.
  await expect(page.getByLabel('Vraag of notitie')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Noot toevoegen' })).toBeVisible();
  await expect(page.locator('textarea[id^="noot-"]')).toHaveCount(0);
  await expect(page.getByText('Een notitie blijft bij de markering')).toBeVisible();
  await controleerActies(page, '.paneel');
  await bewijs(page, 'paneel-leeg', '.bericht-acties');

  // Hold the message a moment on its way, so Versturen… can be seen.
  let doorlaten: () => void = () => {};
  const vastgehouden = new Promise<void>((r) => (doorlaten = r));
  await page.route('**/berichten', async (route) => {
    await vastgehouden;
    await route.continue();
  });
  await veld(page).fill('[traag] Waar komt dit beeld vandaan?');
  await page.getByRole('button', { name: 'Vraag de agent' }).click();
  const versturen = page.getByRole('button', { name: 'Versturen…' });
  await expect(versturen).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Notitie', exact: true })).toBeDisabled();
  await controleerActies(page, '.bericht-acties');
  await bewijs(page, 'versturen', '.bericht-acties');
  doorlaten();
  await page.unroute('**/berichten');

  // The waiting bubble where the answer will come, with a running time that counts.
  const wacht = page.locator('.bericht-wacht');
  await expect(wacht).toContainText('Agent leest mee…');
  await expect(wacht.locator('.looptijd')).toHaveText(/· \d+ s/);
  await expect(page.getByLabel('Vraag door of noteer iets')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Vraag de agent' })).toBeEnabled();
  await expect(wacht.locator('.puntjes span').first()).not.toHaveCSS('animation-name', 'none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(wacht.locator('.puntjes span').first()).toHaveCSS('animation-name', 'none');
  await page.emulateMedia({ reducedMotion: null });
  await controleerActies(page, '.paneel');
  await bewijs(page, 'wachtbubbel', '.bericht-wacht');

  // The answer takes its place.
  await expect(page.locator('.bericht-antwoord')).toContainText('Antwoord op:', {
    timeout: 30_000,
  });
  await expect(wacht).toHaveCount(0);
});

test('Notitie: in the thread as Notitie · Jij, without a task and without an answer', async ({
  page,
  request,
}) => {
  const id = await markeringVanAgent(request, alinea(29));
  await openMarkering(page, id);
  await veld(page).fill('Lijkt op §12, later nalezen.');
  await page.getByRole('button', { name: 'Notitie', exact: true }).click();
  const notitie = page.locator('.bericht-reactie');
  await expect(notitie).toContainText('Lijkt op §12, later nalezen.');
  await expect(notitie).toContainText('Notitie · Jij');
  await expect(page.locator('.bericht-wacht')).toHaveCount(0);
  await expect(veld(page)).toHaveValue('');
  await controleerActies(page, '.paneel');
  await bewijs(page, 'notitie', '.bericht-reactie');

  // The server holds a reactie, no open question, and no task to start again.
  const { annotaties } = await (
    await request.get(`/api/boeken/${boeken().gewoon}/annotaties`, { headers: alsAgent })
  ).json();
  const markering = annotaties.find((a: { id: string }) => a.id === id);
  expect(markering.open_vraag).toBe(false);
  expect(markering.berichten.map((b: { soort: string }) => b.soort)).toEqual(['reactie']);
  const taak = await request.post(`/api/vraagtaken/${markering.berichten[0].id}/opnieuw`, {
    headers: { Origin: E2E.origin },
  });
  expect(taak.status()).toBe(404);
  await page.waitForTimeout(2_000);
  await expect(page.locator('.bericht-antwoord')).toHaveCount(0);
});

test('an empty note folds behind Noot toevoegen; Verwijder markering apart at the bottom', async ({
  page,
  request,
}) => {
  const id = await markeringVanAgent(request, alinea(31));
  await openMarkering(page, id);
  const toevoegen = page.getByRole('button', { name: 'Noot toevoegen' });
  await expect(page.locator('textarea[id^="noot-"]')).toHaveCount(0);
  const verwijder = page.getByRole('button', { name: 'Verwijder markering' });
  await expect(verwijder).toHaveClass(/knop-stil/);
  // Last in the panel, under the message buttons.
  const onder = (await page.locator('.bericht-acties').boundingBox())!;
  expect((await verwijder.boundingBox())!.y).toBeGreaterThan(onder.y + onder.height);
  await controleerActies(page, '.paneel');
  await bewijs(page, 'verwijder-onderaan', '.weg');

  await toevoegen.click();
  const vak = page.locator('textarea[id^="noot-"]');
  await expect(vak).toBeFocused();
  await controleerActies(page, '.paneel');
  await bewijs(page, 'noot-toevoegen', '.notitie-acties');
  // Annuleer folds it again, the keyboard back on Noot toevoegen.
  await page.getByRole('button', { name: 'Annuleer' }).click();
  await expect(vak).toHaveCount(0);
  await expect(toevoegen).toBeFocused();
  // Bewaar noot shows the note, with Bewerk noot.
  await toevoegen.click();
  await vak.fill('Kort.');
  await page.getByRole('button', { name: 'Bewaar noot' }).click();
  await expect(page.getByRole('button', { name: 'Bewerk noot' })).toBeFocused();
  await expect(page.locator('.notitie')).toContainText('Kort.');
});

// LZ-48: in the dark scheme the message field vanished into the panel (edge 1.35:1). Fields now
// have their own fill and an edge of 3:1 (tests/kleurcontrast.test.ts checks the tokens).
test('dark scheme: the message field stands out from the panel', async ({ page, request }) => {
  const id = await markeringVanAgent(request, alinea(35));
  await openMarkering(page, id);
  await page.evaluate(() => (document.documentElement.dataset.thema = 'donker'));
  const stijl = await veld(page).evaluate((el) => {
    const s = getComputedStyle(el);
    return { rand: s.borderTopColor, vulling: s.backgroundColor };
  });
  const paneel = await page
    .locator('.paneel')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(stijl.rand).toBe('rgb(125, 117, 107)');
  expect(stijl.vulling).toBe('rgb(25, 24, 22)');
  expect(stijl.vulling).not.toBe(paneel);
  await bewijs(page, 'veld-donker', 'textarea[id^="bericht-"]');
});
