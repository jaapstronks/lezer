// LZ-79 in WebKit: deleting a book from the library. Two editions share the first words of their
// title; the dialog names the whole title and what is in the book. Cancelling keeps it, deleting
// takes it off the shelf, out of the search and off this device, also on a second paired device;
// without a connection nothing happens. Passes the ui-action-layout gate at 320 px with 200% text.
import sharp from 'sharp';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { maakEpub } from '../tests/helpers/epub.ts';
import { bewijsPad, boeken, controleerActies, openBoek } from './hulp.ts';
import { E2E } from './omgeving.ts';

const agent = { 'Content-Type': 'application/json', Authorization: `Bearer ${E2E.agentToken}` };
const LANG = 'De menselijke conditie, een collegeboek in vier edities: proef met';
const WOORD = 'kwartelslag';
const ZIN = `Een ${WOORD} is hier het woord om op te zoeken.`;

async function importeer(request: APIRequestContext, titel: string, omslag?: Buffer) {
  const epub = Buffer.from(
    await maakEpub({
      titel,
      omslag,
      hoofdstukken: [{ titel: 'Een', body: `<p>${titel}. ${ZIN}</p>` }],
    }),
  );
  const voegToe = async () => {
    const res = await request.post('/api/boeken', {
      headers: { ...agent, 'Content-Type': 'application/epub+zip' },
      data: epub,
    });
    expect(res.ok(), await res.text()).toBe(true);
    return ((await res.json()) as { boek: { id: string } }).boek.id;
  };
  return { id: await voegToe(), opnieuw: voegToe };
}
const ruimOp = (request: APIRequestContext, id: string) =>
  request.delete(`/api/boeken/${id}`, { headers: { Origin: E2E.origin } });

const tegel = (page: Page, id: string) =>
  page.locator('.plank li').filter({ has: page.locator(`a[href="/boek/${id}"]`) });
const venster = (page: Page) => page.getByRole('dialog', { name: 'Boek verwijderen?' });

/** The shelf with its delete buttons; on a phone the way there is under Meer. */
async function begin(page: Page) {
  const knop = page.getByRole('button', { name: 'Boek verwijderen', exact: true });
  const klaar = page.getByRole('button', { name: 'Klaar met verwijderen', exact: true });
  // Again until it took: a tap before the page is hydrated does nothing.
  await expect(async () => {
    if (!(await knop.isVisible()))
      await page.getByRole('button', { name: 'Meer', exact: true }).click();
    await knop.click({ timeout: 500 });
    await expect(klaar).toBeVisible({ timeout: 500 });
  }).toPass();
}

test('een boek verwijderen: de volledige titel, wat erin staat, annuleren en weg', async ({
  page,
  request,
  browser,
}, info) => {
  // With a cover, as Jaap's editions have: the shelf itself then does not show the title.
  const omslag = await sharp({
    create: { width: 80, height: 120, channels: 3, background: 'darkgreen' },
  })
    .png()
    .toBuffer();
  const weg = await importeer(request, `${LANG} dia's ${info.project.name}`, omslag);
  const blijft = await importeer(request, `${LANG} diaspeler ${info.project.name}`);
  const ander = await browser.newContext({
    locale: 'nl-NL',
    storageState: undefined,
    baseURL: E2E.origin,
  });
  try {
    // A mark by the agent and a bookmark by this device.
    const mark = await request.post('/api/annotaties', {
      headers: agent,
      data: { boek: weg.id, citaat: { exact: WOORD } },
    });
    expect(mark.status(), await mark.text()).toBe(201);
    const { annotatie } = await mark.json();
    const bladwijzer = await request.post('/api/bladwijzers', {
      headers: { Origin: E2E.origin },
      data: { boek: weg.id, sectie: annotatie.sectie_idx, cfi: annotatie.cfi, fractie: 0 },
    });
    expect(bladwijzer.status(), await bladwijzer.text()).toBe(201);

    const positie = await request.put(`/api/boeken/${weg.id}/positie`, {
      headers: { Origin: E2E.origin },
      data: { cfi: annotatie.cfi, fractie: 0.37 },
    });
    expect(positie.status()).toBe(200);

    await ander.clearCookies();
    await ander.addCookies([
      {
        name: 'lezer_apparaat',
        value: boeken().anderApparaat,
        url: E2E.origin,
        httpOnly: true,
        sameSite: 'Strict',
      },
    ]);
    const tweede = await ander.newPage();
    await tweede.goto('/');
    await expect(tegel(tweede, weg.id)).toBeVisible();

    // Without the mode a tile has no button of its own.
    await page.goto('/');
    await expect(tegel(page, weg.id).getByRole('button')).toHaveCount(0);
    await begin(page);
    const knop = tegel(page, weg.id).getByRole('button', { name: /^Verwijder De menselijke/ });
    await expect(tegel(page, weg.id).locator('.titel')).toHaveText(
      `${LANG} dia's ${info.project.name}`,
    );

    // Cancel with the button and with Escape: nothing changes.
    for (const sluit of [
      () => venster(page).getByRole('button', { name: 'Nee, bewaar' }).click(),
      () => page.keyboard.press('Escape'),
    ]) {
      await knop.click();
      await expect(venster(page)).toContainText(`${LANG} dia's ${info.project.name}`);
      await expect(venster(page)).toContainText('Er staan 1 markering en 1 bladwijzer in.');
      await expect(venster(page).getByRole('button', { name: 'Ja, verwijder' })).toBeEnabled();
      await sluit();
      await expect(venster(page)).toHaveCount(0);
      await expect(knop).toBeFocused();
    }
    expect((await request.get(`/api/boeken/${weg.id}`, { headers: agent })).status()).toBe(200);

    await page.screenshot({ path: bewijsPad('lz-79-verwijderen', `${info.project.name}-plank`) });
    await knop.click();
    await expect(venster(page)).toContainText('1 markering en 1 bladwijzer');
    await page.screenshot({ path: bewijsPad('lz-79-verwijderen', `${info.project.name}-vraag`) });
    await venster(page).getByRole('button', { name: 'Ja, verwijder' }).click();
    await expect(venster(page)).toHaveCount(0);
    await expect(tegel(page, weg.id)).toHaveCount(0);
    await expect(tegel(page, blijft.id)).toBeVisible();
    await expect(page.locator('.importstatus')).toHaveText(
      `${LANG} dia's ${info.project.name} is verwijderd.`,
    );
    await expect(
      page.getByRole('button', { name: 'Klaar met verwijderen', exact: true }),
    ).toBeFocused();

    // Out of the library search too.
    const { treffers } = await (
      await request.get(`/api/zoek?q=${WOORD}`, { headers: agent })
    ).json();
    const gevonden = (treffers as { boek_id: string }[]).map((t) => t.boek_id);
    expect(gevonden).toContain(blijft.id);
    expect(gevonden).not.toContain(weg.id);

    // The second device: gone after a reload.
    await tweede.reload();
    await expect(tegel(tweede, blijft.id)).toBeVisible();
    await expect(tegel(tweede, weg.id)).toHaveCount(0);

    await page.getByRole('button', { name: 'Klaar met verwijderen', exact: true }).click();
    await expect(page.locator('.plank li').getByRole('button')).toHaveCount(0);

    const bak = page.getByRole('button', { name: 'Prullenbak' });
    await bak.click();
    const dialoog = page.getByRole('dialog', { name: 'Prullenbak' });
    const herstel = dialoog.getByRole('button', {
      name: `Zet terug: ${LANG} dia's ${info.project.name}`,
    });
    await expect(herstel).toBeVisible();
    await expect(dialoog).not.toContainText(`${LANG} diaspeler ${info.project.name}`);
    await page.screenshot({ path: bewijsPad('lz-97', `${info.project.name}-prullenbak`) });
    await herstel.click();
    await expect(bak).toBeFocused();
    await expect(tegel(page, weg.id)).toBeVisible();
    await expect(tegel(tweede, weg.id)).toBeVisible();
    const pad = `/api/boeken/${weg.id}`;
    expect((await (await request.get(pad + '/bladwijzers')).json()).bladwijzers).toHaveLength(1);
    expect((await (await request.get(pad + '/posities')).json()).posities[0].fractie).toBe(0.37);
    expect((await request.get(pad + '/bestand')).status()).toBe(200);
    const terug = await (
      await request.get(`/api/boeken/${weg.id}/annotaties`, { headers: agent })
    ).json();
    expect(terug.annotaties).toHaveLength(1);
    expect(terug.annotaties[0].id).toBe(annotatie.id);

    // Agent removal reaches an open library and the same file still restores the original id.
    expect((await request.delete(pad, { headers: agent })).status()).toBe(200);
    await expect(tegel(page, weg.id)).toHaveCount(0);
    expect(await weg.opnieuw()).toBe(weg.id);
    await expect(tegel(page, weg.id)).toBeVisible();
  } finally {
    await ander.close();
    await ruimOp(request, weg.id);
    await ruimOp(request, blijft.id);
  }
});

test('zonder verbinding blijft het boek staan; na verwijderen is ook de offline kopie weg', async ({
  page,
  context,
  request,
}, info) => {
  const titel = `Offline weg ${info.project.name}`;
  const { id } = await importeer(request, titel);
  try {
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
      .toBe(true);
    await openBoek(page, id, WOORD);
    await page.goto('/');
    const bewaard = () =>
      page.evaluate(async (id) => {
        const cache = await caches.open('lezer-data');
        const plank = await cache.match('/');
        return {
          boek: (await cache.keys()).filter((r) => r.url.includes(id)).length,
          plank: plank ? (await plank.text()).includes(id) : null,
        };
      }, id);
    await expect.poll(bewaard).toEqual({ boek: 2, plank: true });

    await begin(page);
    const knop = tegel(page, id).getByRole('button', { name: `Verwijder ${titel}` });
    const ja = venster(page).getByRole('button', { name: 'Ja, verwijder' });

    // No connection when the dialog opens: it cannot say what is in the book, so no deleting.
    await context.setOffline(true);
    await knop.click();
    await expect(venster(page).getByRole('alert')).toContainText(
      'Verwijderen kan alleen met verbinding',
    );
    await expect(ja).toBeDisabled();
    await venster(page).getByRole('button', { name: 'Nee, bewaar' }).click();
    await expect(tegel(page, id)).toBeVisible();

    // The connection goes while the dialog is open.
    await context.setOffline(false);
    await knop.click();
    await expect(venster(page)).toContainText('Er staan geen markeringen of bladwijzers in.');
    await context.setOffline(true);
    await ja.click();
    await expect(venster(page).getByRole('alert')).toContainText('Het boek staat er nog.');
    await context.setOffline(false);
    expect((await request.get(`/api/boeken/${id}`, { headers: agent })).status()).toBe(200);

    // Once more, now with a connection.
    await ja.click();
    await expect(tegel(page, id)).toHaveCount(0);
    await expect.poll(bewaard).toEqual({ boek: 0, plank: false });

    await context.setOffline(true);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Bibliotheek' })).toBeVisible();
    await expect(tegel(page, id)).toHaveCount(0);
    await page.goto(`/boek/${id}`);
    await expect(page.getByRole('heading', { name: 'Geen verbinding' })).toBeVisible();
  } finally {
    await context.setOffline(false);
    await ruimOp(request, id);
  }
});

test.describe('traag', () => {
  // The service worker would do the request itself, out of sight of page.route.
  test.use({ serviceWorkers: 'block' });

  // LZ-80: WebKit lets a page hold back one Escape and closes the dialog on the next.
  test('Escape tijdens het verwijderen: de melding komt alsnog en opnieuw proberen werkt', async ({
    page,
    request,
  }, info) => {
    const titel = `Traag weg ${info.project.name}`;
    const { id } = await importeer(request, titel);
    try {
      let mislukt = true;
      await page.route(`**/api/boeken/${id}`, async (route) => {
        if (route.request().method() !== 'DELETE') return route.continue();
        await new Promise((klaar) => setTimeout(klaar, 1500));
        if (mislukt) await route.fulfill({ status: 500, json: { message: 'Kapot' } });
        else await route.continue();
      });
      await page.goto('/');
      await begin(page);
      const knop = tegel(page, id).getByRole('button', { name: `Verwijder ${titel}` });
      const verwijderMetEscape = async () => {
        await knop.click();
        await venster(page).getByRole('button', { name: 'Ja, verwijder' }).click();
        await expect(venster(page).getByRole('button', { name: 'Verwijderen…' })).toBeVisible();
        for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');
      };

      await verwijderMetEscape();
      await expect(venster(page).getByRole('alert')).toBeVisible();
      expect((await request.get(`/api/boeken/${id}`, { headers: agent })).status()).toBe(200);
      await page.keyboard.press('Escape');
      await expect(venster(page)).toHaveCount(0);
      await expect(knop).toBeFocused();

      // Again, and now it succeeds: the dialog does not come back.
      mislukt = false;
      await verwijderMetEscape();
      await expect(tegel(page, id)).toHaveCount(0);
      await expect(venster(page)).toHaveCount(0);
      await expect(page.locator('.importstatus')).toHaveText(`${titel} is verwijderd.`);
      await expect(
        page.getByRole('button', { name: 'Klaar met verwijderen', exact: true }),
      ).toBeFocused();
      expect((await request.get(`/api/boeken/${id}`, { headers: agent })).status()).toBe(404);
    } finally {
      await ruimOp(request, id);
    }
  });
});

test.describe('smal', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('UI-gate: plank en venster op 320 px met 200% tekst', async ({ page, request }, info) => {
    const { id } = await importeer(request, `${LANG} smalle dia's ${info.project.name}`);
    try {
      await page.goto('/');
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      // A long title on a tile without a cover stays inside the tile.
      const past = await tegel(page, id)
        .locator('.omslag')
        .evaluate((el) => {
          const vak = el.getBoundingClientRect();
          return Array.from(el.children).every((kind) => {
            const r = kind.getBoundingClientRect();
            return r.top >= vak.top && r.bottom <= vak.bottom;
          });
        });
      expect(past).toBe(true);
      for (const weergave of ['Lijst', 'Raster']) {
        await begin(page);
        await page.getByRole('button', { name: weergave, exact: true }).click();
        await controleerActies(page, 'main');
        const knop = tegel(page, id).getByRole('button', { name: /^Verwijder De menselijke/ });
        await knop.scrollIntoViewIfNeeded();
        await page.screenshot({
          path: bewijsPad('lz-79-verwijderen', `${info.project.name}-320-200-${weergave}`),
        });
        await knop.click();
        await expect(venster(page).getByRole('button', { name: 'Ja, verwijder' })).toBeEnabled();
        await controleerActies(page, 'dialog');
        // It opens at the top: what goes is read before the buttons.
        await expect(venster(page).getByRole('heading')).toBeFocused();
        await expect(venster(page).getByRole('heading')).toBeInViewport({ ratio: 1 });
        // No word of the heading is broken over two lines.
        const gebroken = await venster(page)
          .getByRole('heading')
          .evaluate((el) => {
            const tekst = el.firstChild!;
            return [...tekst.nodeValue!.matchAll(/\S+/g)].some((m) => {
              const r = document.createRange();
              r.setStart(tekst, m.index);
              r.setEnd(tekst, m.index + m[0].length);
              return new Set(Array.from(r.getClientRects(), (x) => Math.round(x.top))).size > 1;
            });
          });
        expect(gebroken).toBe(false);
        // Every line of the dialog is in reach: it scrolls inside the screen.
        const inScherm = await venster(page).evaluate((el) => {
          const r = el.getBoundingClientRect();
          return r.top >= 0 && r.bottom <= innerHeight && el.scrollWidth <= el.clientWidth + 1;
        });
        expect(inScherm).toBe(true);
        const nee = venster(page).getByRole('button', { name: 'Nee, bewaar' });
        await page.screenshot({
          path: bewijsPad('lz-79-verwijderen', `${info.project.name}-320-200-venster`),
        });
        await nee.scrollIntoViewIfNeeded();
        await expect(nee).toBeInViewport({ ratio: 1 });
        await page.screenshot({
          path: bewijsPad('lz-79-verwijderen', `${info.project.name}-320-200-venster-onder`),
        });
        await nee.click();
        // Closing Meer ends the mode: the way out would be out of sight.
        await page.getByRole('button', { name: 'Meer', exact: true }).click();
        await expect(page.locator('.plank li').getByRole('button')).toHaveCount(0);
      }
      expect((await request.delete(`/api/boeken/${id}`, { headers: agent })).status()).toBe(200);
      await page.getByRole('button', { name: 'Meer', exact: true }).click();
      const bak = page.getByRole('button', { name: 'Prullenbak' });
      await bak.focus();
      await page.keyboard.press('Enter');
      const dialoog = page.getByRole('dialog', { name: 'Prullenbak' });
      const herstel = dialoog.getByRole('button', {
        name: `Zet terug: ${LANG} smalle dia's ${info.project.name}`,
      });
      await expect(herstel).toBeVisible();
      await controleerActies(page, 'dialog');
      await page.keyboard.press('Tab');
      // Safari with limited keyboard navigation includes buttons with Option-Tab.
      if (!(await herstel.evaluate((el) => document.activeElement === el))) {
        await dialoog.getByRole('button', { name: 'Sluiten' }).focus();
        await page.keyboard.press('Alt+Tab');
      }
      await expect(herstel).toBeFocused();
      await expect(herstel).toHaveCSS('outline-style', 'solid');
      await herstel.scrollIntoViewIfNeeded();
      await page.screenshot({ path: bewijsPad('lz-97', `${info.project.name}-320-200`) });
      await page.keyboard.press('Enter');
      await expect(tegel(page, id)).toBeVisible();
      await expect(bak).toBeFocused();
    } finally {
      await ruimOp(request, id);
    }
  });
});
