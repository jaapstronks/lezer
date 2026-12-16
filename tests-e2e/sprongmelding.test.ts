// LZ-63: the way back after a jump, per book. By itself it is off once the book is read; Jaap
// can turn it on or off for one book in Weergave → Dit boek, and that choice is the server's,
// so another device sees it too. With it off a jump is just a jump; turned back on, the way back
// is there again. The choice group passes the ui-action-layout gate at 320 px with 200% text.
// Each project imports a book of its own, so the other tests keep the way back they expect.
// Saves screenshots for the PR in lz-63-sprongmelding/ under the evidence folder (omgeving.ts).
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { maakEpub } from '../tests/helpers/epub.ts';
import {
  bewijsPad,
  boeken,
  controleerActies,
  cspWacht,
  inBeeld,
  openBoek,
  toonBalken,
} from './hulp.ts';
import { E2E } from './omgeving.ts';

const BEGIN = 'Sprongproef begint hier.';
const TWEEDE = 'Het tweede hoofdstuk van de sprongproef.';
// Words of its own: the library search tests count hits over every book in the library.
const alinea = (n: number) =>
  `<p>Bladerregel ${n}. Wie bladert, slaat iets na en gaat weer verder, zonder plek om naar terug te keren.</p>`;

async function importeerBoek(request: APIRequestContext, titel: string): Promise<string> {
  const epub = await maakEpub({
    titel,
    hoofdstukken: [
      {
        titel: 'Eerste hoofdstuk',
        body: `<h1>Eerste hoofdstuk</h1><p>${BEGIN}</p>${Array.from({ length: 30 }, (_, i) => alinea(i + 1)).join('')}`,
      },
      {
        titel: 'Tweede hoofdstuk',
        body: `<h1>Tweede hoofdstuk</h1><p>${TWEEDE}</p>${Array.from({ length: 30 }, (_, i) => alinea(i + 31)).join('')}`,
      },
    ],
  });
  const res = await request.post('/api/boeken', {
    headers: {
      Authorization: 'Bearer ' + E2E.agentToken,
      'Content-Type': 'application/epub+zip',
    },
    data: Buffer.from(epub),
  });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { boek: { id: string } }).boek.id;
}

async function naarHoofdstuk(page: Page, hoofdstuk: 'Eerste hoofdstuk' | 'Tweede hoofdstuk') {
  await toonBalken(page);
  await page.getByRole('button', { name: 'Inhoud', exact: true }).click();
  await page.getByRole('tab', { name: 'Inhoud' }).click();
  await page.getByRole('button', { name: hoofdstuk }).click();
  await expect(page.locator('.navigatie')).toHaveCount(0);
  await expect
    .poll(() => inBeeld(page, hoofdstuk === 'Eerste hoofdstuk' ? BEGIN : TWEEDE))
    .toBe(true);
}

async function openDitBoek(page: Page) {
  await toonBalken(page);
  await page.getByRole('button', { name: 'Weergave', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Weergave' })).toBeFocused();
  return page.getByRole('region', { name: 'Dit boek' });
}

async function sluitWeergave(page: Page) {
  await page.keyboard.press('Escape');
  await expect(page.locator('.weergave')).toHaveCount(0);
}

test('de weg terug na een sprong: vanzelf uit bij gelezen, met de hand uit en weer aan', async ({
  page,
  request,
}, info) => {
  test.setTimeout(120_000);
  const csp = cspWacht(page);
  const id = await importeerBoek(request, 'Sprongproef ' + info.project.name);
  const terug = page.getByRole('button', { name: 'Terug naar waar je was' });
  const melding = page.locator('.melding.terug');
  await openBoek(page, id, BEGIN);

  // An unread book: a jump offers the way back, as before.
  await naarHoofdstuk(page, 'Tweede hoofdstuk');
  await expect(terug).toBeFocused();
  await melding.getByRole('button', { name: 'Blijf hier' }).click();
  await expect(melding).toHaveCount(0);

  // Read: Vanzelf follows the status and says so; a jump is just a jump.
  let ditBoek = await openDitBoek(page);
  const groep = ditBoek.getByRole('group', { name: 'Terug na een sprong' });
  await expect(groep.getByRole('button', { name: 'Vanzelf (aan)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await ditBoek.getByRole('button', { name: 'Markeer als gelezen' }).click();
  await expect(ditBoek.getByRole('button', { name: 'Markeer als ongelezen' })).toBeVisible();
  await expect(groep.getByRole('button', { name: 'Vanzelf (uit)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await sluitWeergave(page);
  await naarHoofdstuk(page, 'Eerste hoofdstuk');
  await expect(melding).toHaveCount(0);

  // Turned on by hand in the read book: the way back is there again, and works.
  ditBoek = await openDitBoek(page);
  await groep.getByRole('button', { name: 'Aan', exact: true }).click();
  await expect(groep.getByRole('button', { name: 'Aan', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await sluitWeergave(page);
  await naarHoofdstuk(page, 'Tweede hoofdstuk');
  await expect(terug).toBeFocused();
  await terug.click();
  await expect(melding).toHaveCount(0);
  await expect.poll(() => inBeeld(page, BEGIN)).toBe(true);

  // Unread again, and off by hand: Jaap's own choice outlasts the status.
  ditBoek = await openDitBoek(page);
  await ditBoek.getByRole('button', { name: 'Markeer als ongelezen' }).click();
  await expect(ditBoek.getByRole('button', { name: 'Markeer als gelezen' })).toBeVisible();
  await expect(groep.getByRole('button', { name: 'Aan', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await groep.getByRole('button', { name: 'Uit', exact: true }).click();
  await expect(groep.getByRole('button', { name: 'Uit', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await sluitWeergave(page);
  await naarHoofdstuk(page, 'Tweede hoofdstuk');
  await expect(melding).toHaveCount(0);

  // The choice is the server's: after a reload it still holds.
  await openBoek(page, id, BEGIN);
  await naarHoofdstuk(page, 'Tweede hoofdstuk');
  await expect(melding).toHaveCount(0);

  // Another device sets it back to Vanzelf: this one follows on its next opening.
  const anders = { Origin: E2E.origin, Authorization: 'Bearer ' + boeken().anderApparaat };
  const res = await request.patch('/api/boeken/' + id, {
    headers: anders,
    data: { sprongmelding: 'vanzelf' },
  });
  expect(res.ok()).toBeTruthy();
  await openBoek(page, id, BEGIN);
  await naarHoofdstuk(page, 'Tweede hoofdstuk');
  await expect(terug).toBeFocused();

  // Switched off while the way back shows: it goes at once.
  ditBoek = await openDitBoek(page);
  await expect(groep.getByRole('button', { name: 'Vanzelf (aan)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(melding).toBeVisible();
  await groep.getByRole('button', { name: 'Uit', exact: true }).click();
  await expect(melding).toHaveCount(0);

  expect(csp).toEqual([]);
});

test.describe('smal', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('UI-gate: Terug na een sprong op 320 px met 200% tekst', async ({ page, request }, info) => {
    const id = await importeerBoek(request, 'Sprongproef smal ' + info.project.name);
    await openBoek(page, id, BEGIN);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    const ditBoek = await openDitBoek(page);
    const groep = ditBoek.getByRole('group', { name: 'Terug na een sprong' });
    // The legend at the top of the sheet, for the first screenshot; the buttons come later.
    await groep.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await controleerActies(page, '.dit-boek');
    // The longest label, at its longest: Vanzelf with what it follows now.
    for (const naam of ['Vanzelf (aan)', 'Aan', 'Uit']) {
      const vak = await groep.getByRole('button', { name: naam, exact: true }).boundingBox();
      expect(vak!.width).toBeGreaterThanOrEqual(44);
      expect(vak!.height).toBeGreaterThanOrEqual(44);
      expect(vak!.x + vak!.width).toBeLessThanOrEqual(320);
    }
    // The explanation is read out with the group and is whole on screen.
    await expect(groep).toHaveAccessibleDescription(
      /Vanzelf staat dat uit zodra het boek gelezen is/,
    );
    await page.screenshot({
      path: bewijsPad('lz-63-sprongmelding', '320-200-' + info.project.name),
    });
    // Keyboard: Enter chooses, the choice is marked, and focus stays on it while it saves
    // (aria-disabled, not disabled: WebKit drops focus from a button that becomes disabled).
    const aan = groep.getByRole('button', { name: 'Aan', exact: true });
    await groep.getByRole('button', { name: 'Uit', exact: true }).scrollIntoViewIfNeeded();
    await aan.focus();
    await page.keyboard.press('Enter');
    await expect(aan).toHaveAttribute('aria-pressed', 'true');
    await expect(aan).toBeFocused();
    await expect(groep.getByRole('button', { name: /^Vanzelf/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await page.screenshot({
      path: bewijsPad('lz-63-sprongmelding', '320-200-aan-' + info.project.name),
    });
  });
});
