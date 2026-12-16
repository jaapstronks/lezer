// LZ-53 in WebKit: on a phone the grip at the top of Markering and In dit boek drags the sheet
// to the full screen and back; letting go settles at the nearest height, a tap switches. The
// sheet follows the finger while dragging, the thread still scrolls, and the book behind is on
// the same page after the round trip. UI-gate on 320 px with 200% text. Screenshots in
// lz-53-paneel/ under the evidence folder (omgeving.ts).
import { expect, test, type Locator, type Page } from '@playwright/test';
import { bewijsPad, boeken, controleerActies, toonBalken } from './hulp.ts';
import { E2E } from './omgeving.ts';

/** A different paragraph per project, so the two runs do not share a mark. */
const alinea = (n: number) =>
  `Alinea ${test.info().project.name === 'webkit-iphone' ? n : n + 1}. Wie leest`;

const alsAgent = { Authorization: `Bearer ${E2E.agentToken}`, 'X-Lezer-Agent': 'e2e-greep' };

async function markeer(request: any, zin: string, noot: string): Promise<string> {
  const res = await request.post('/api/annotaties', {
    headers: alsAgent,
    data: { boek: boeken().gewoon, citaat: { exact: zin }, kleur: 'geel', noot },
  });
  expect(res.ok()).toBe(true);
  return (await res.json()).annotatie.id;
}

/** Through the reader's own device, with its Origin: it may remove any mark. */
async function haalWeg(request: any, id: string) {
  const res = await request.delete(`/api/annotaties/${id}`, { headers: { Origin: E2E.origin } });
  expect(res.status()).toBe(200);
}

async function bewijs(page: Page, naam: string) {
  if (test.info().project.name === 'webkit-iphone')
    await page.screenshot({ path: bewijsPad('lz-53-paneel', naam) });
}

const hoogte = async (el: Locator) => (await el.boundingBox())!.height;

/**
 * Drags the grip by `dy` px (negative is up) in small steps, and waits before letting go, so the
 * nearest height decides and not a flick. `halverwege` runs with the finger still down.
 */
async function sleep(page: Page, greep: Locator, dy: number, halverwege?: () => Promise<void>) {
  const b = (await greep.boundingBox())!;
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(x, y + (dy * i) / 10);
    await page.waitForTimeout(16);
  }
  if (halverwege) await halverwege();
  await page.waitForTimeout(150);
  await page.mouse.up();
}

/** Waits until the sheet has settled at `doel` px high (within a pixel or two). */
async function staatOp(el: Locator, doel: number) {
  await expect.poll(() => hoogte(el), { timeout: 3_000 }).toBeGreaterThan(doel - 2);
  await expect.poll(() => hoogte(el), { timeout: 3_000 }).toBeLessThan(doel + 2);
}

async function openPaneel(page: Page, id: string) {
  await page.goto(`/boek/${boeken().gewoon}?annotatie=${id}`);
  await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible({ timeout: 20_000 });
}

test.describe('iPhone', () => {
  test.use({ viewport: { width: 393, height: 660 } });
  const H = 660;

  test('Markering: slepen naar volledig scherm en terug, tikken wisselt (LZ-53)', async ({
    page,
    request,
  }) => {
    const id = await markeer(request, alinea(37), 'Een lange draad.\n\n'.repeat(40));
    try {
      await openPaneel(page, id);
      const paneel = page.locator('aside.paneel');
      const greep = page.getByRole('button', { name: 'Volledig scherm' });
      await expect(greep).toHaveAttribute('aria-expanded', 'false');
      await staatOp(paneel, H * 0.55);
      await bewijs(page, 'iphone-markering-half');
      const voor = await page.locator('.voortgang').textContent();

      // Up: the sheet follows the finger, and settles at the full screen.
      await sleep(page, greep, -250, async () => {
        const nu = await hoogte(paneel);
        expect(nu).toBeGreaterThan(H * 0.55 + 200);
        expect(nu).toBeLessThan(H - 10);
      });
      const kleiner = page.getByRole('button', { name: 'Kleiner' });
      await expect(kleiner).toHaveAttribute('aria-expanded', 'true');
      await staatOp(paneel, H);
      await expect(page.getByRole('button', { name: 'Sluit' })).toBeInViewport();
      await bewijs(page, 'iphone-markering-vol');

      // The thread still scrolls under the grip: only the grip keeps the touch for itself.
      // Mobile WebKit in Playwright has no wheel and no touch drag; there the styles say it.
      if (test.info().project.name === 'webkit-iphone') {
        const aanraken = await paneel.evaluate((el) => ({
          paneel: getComputedStyle(el).touchAction,
          greep: getComputedStyle(el.querySelector('.greep')!).touchAction,
          scrolbaar: el.scrollHeight > el.clientHeight + 100,
        }));
        expect(aanraken).toEqual({ paneel: 'auto', greep: 'none', scrolbaar: true });
      } else {
        const draad = (await paneel.boundingBox())!;
        await page.mouse.move(draad.x + draad.width / 2, draad.y + draad.height / 2);
        await page.mouse.wheel(0, 600);
        await expect.poll(() => paneel.evaluate((el) => el.scrollTop)).toBeGreaterThan(100);
      }
      await expect(kleiner).toBeInViewport();

      // A short drag down does not go back: the full screen is still the nearest height.
      await sleep(page, kleiner, 60);
      await staatOp(paneel, H);
      // Far enough down: back to the sheet's own height, the book on the same page.
      await sleep(page, kleiner, 250);
      await expect(greep).toHaveAttribute('aria-expanded', 'false');
      await staatOp(paneel, H * 0.55);
      await expect(page.locator('.voortgang')).toHaveText(voor ?? '');

      // A tap switches, both ways; so does the keyboard.
      await greep.click();
      await staatOp(paneel, H);
      await kleiner.click();
      await staatOp(paneel, H * 0.55);
      await greep.focus();
      await page.keyboard.press('Enter');
      await expect(kleiner).toHaveAttribute('aria-expanded', 'true');
    } finally {
      await haalWeg(request, id);
    }
  });

  test('In dit boek: slepen naar volledig scherm en terug, tikken wisselt (LZ-53)', async ({
    page,
  }) => {
    await page.goto(`/boek/${boeken().gewoon}`);
    await expect(page.getByText('Boek laden…')).toBeHidden({ timeout: 15_000 });
    await toonBalken(page);
    await page.getByRole('button', { name: 'Inhoud', exact: true }).click();
    const navigatie = page.locator('.navigatie');
    const greep = navigatie.getByRole('button', { name: 'Volledig scherm' });
    await expect(greep).toHaveAttribute('aria-expanded', 'false');
    await staatOp(navigatie, H * 0.92);

    await sleep(page, greep, -40, async () => {
      expect(await hoogte(navigatie)).toBeGreaterThan(H * 0.92 + 20);
    });
    const kleiner = navigatie.getByRole('button', { name: 'Kleiner' });
    await expect(kleiner).toHaveAttribute('aria-expanded', 'true');
    await staatOp(navigatie, H);
    await bewijs(page, 'iphone-navigatie-vol');

    // A touch drag may end without a click. Suppress the mouse-generated click for this drag.
    await kleiner.evaluate((el) =>
      el.addEventListener('click', (event) => event.stopImmediatePropagation(), {
        capture: true,
        once: true,
      }),
    );
    await sleep(page, kleiner, 200);
    await staatOp(navigatie, H * 0.92);
    await greep.click();
    await staatOp(navigatie, H);
    await kleiner.click();
    await staatOp(navigatie, H * 0.92);
  });
});

test.describe('smal', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('UI-gate: greep, kop en Sluit op 320 px met 200% tekst (LZ-53)', async ({
    page,
    request,
  }) => {
    const id = await markeer(request, alinea(39), 'Een noot.');
    try {
      await openPaneel(page, id);
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      const paneel = page.locator('aside.paneel');
      await controleerActies(page, '.paneel .kop');
      await page.getByRole('button', { name: 'Volledig scherm' }).click();
      await staatOp(paneel, 640);
      await controleerActies(page, '.paneel .kop');
      await expect(page.getByRole('button', { name: 'Sluit' })).toBeInViewport();
      await bewijs(page, 'smal-markering-vol');
      await sleep(page, page.getByRole('button', { name: 'Kleiner' }), 250);
      await staatOp(paneel, 640 * 0.55);
      await page.getByRole('button', { name: 'Sluit' }).click();

      await toonBalken(page);
      await page.getByRole('button', { name: 'Inhoud', exact: true }).click();
      const navigatie = page.locator('.navigatie');
      await controleerActies(page, '.navigatie');
      await navigatie.getByRole('button', { name: 'Volledig scherm' }).click();
      await staatOp(navigatie, 640);
      await controleerActies(page, '.navigatie');
      await bewijs(page, 'smal-navigatie-vol');
    } finally {
      await haalWeg(request, id);
    }
  });
});

test.describe('breed', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('op een breed scherm geen greep: de panelen blijven kolommen (LZ-53)', async ({
    page,
    request,
  }) => {
    const id = await markeer(request, alinea(39), 'Een noot.');
    try {
      await openPaneel(page, id);
      await expect(page.locator('.paneel .greep')).toBeHidden();
      await page.getByRole('button', { name: 'Sluit' }).click();
      await page.getByRole('button', { name: 'Inhoud', exact: true }).click();
      await expect(page.locator('.navigatie .greep')).toBeHidden();
    } finally {
      await haalWeg(request, id);
    }
  });
});
