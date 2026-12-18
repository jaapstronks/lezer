// LZ-5 in WebKit: pairing, an ordinary book under the CSP without a single violation, the
// boobytrap EPUB that runs nothing, "verder waar je was", an agent's highlight with its note,
// and marking a repeated phrase so the server keeps the reader's CFI.
import { expect, test } from '@playwright/test';
import { blader, boeken, boekFrame, cspWacht, openBoek, selecteer } from './hulp.ts';
import { E2E } from './omgeving.ts';

test('without a paired device every page leads to /koppel, and pairing goes back to where you were going', async ({
  browser,
}) => {
  const context = await browser.newContext({
    locale: 'nl-NL',
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await page.goto(`${E2E.origin}/`);
  await expect(page).toHaveURL(/\/koppel$/);
  await page.goto(`${E2E.origin}/boek/${boeken().gewoon}`);
  await expect(page).toHaveURL(
    `${E2E.origin}/koppel?terug=${encodeURIComponent(`/boek/${boeken().gewoon}`)}`,
  );
  await page.getByLabel('Naam van dit apparaat').fill('Koppeltest');
  // One attempt per project: /api/koppel allows five a minute for everyone together (a wrong
  // token is covered by tests/auth.test.ts).
  await page.getByLabel('Koppeltoken').fill(E2E.koppelToken);
  await page.getByRole('button', { name: 'Koppel' }).click();
  await expect(page).toHaveURL(`${E2E.origin}/boek/${boeken().gewoon}`);
  await expect(page.locator('.titel')).toHaveText('Gewoon boek');
  await context.close();
});

test('without a cookie the hook closes every route but /koppel and /health, not the static files', async ({
  browser,
}) => {
  // LZ-11: the hook demands the device, not each page. The PWA's own files are served before
  // the hook (adapter-node), so /koppel, the offline page and a fresh install still work.
  const context = await browser.newContext({
    locale: 'nl-NL',
    storageState: { cookies: [], origins: [] },
  });
  const haal = (pad: string) => context.request.get(pad, { maxRedirects: 0 });
  for (const pad of [
    '/koppel',
    '/health',
    '/manifest.webmanifest',
    '/offline.html',
    '/service-worker.js',
  ])
    expect((await haal(pad)).status(), pad).toBe(200);
  for (const [pad, naar] of [
    ['/apparaten', '/koppel?terug=%2Fapparaten'],
    ['/bestaat-niet', '/koppel?terug=%2Fbestaat-niet'],
    // SvelteKit cannot decode this one: the hook answers it itself, not with a 500.
    ['/%zz', '/koppel?terug=%2F%25zz'],
    ['/apparaten/__data.json', null],
  ] as const) {
    const res = await haal(pad);
    if (naar === null) {
      // A client-side navigation asks for data: SvelteKit turns the redirect into JSON.
      expect(res.status(), pad).toBe(200);
      expect(await res.json(), pad).toMatchObject({
        type: 'redirect',
        location: '/koppel?terug=%2Fapparaten',
      });
      continue;
    }
    expect(res.status(), pad).toBe(303);
    expect(res.headers()['location'], pad).toBe(naar);
  }
  // A remote function call takes its route id from a header the client writes: claiming an
  // open route does not open it (a 404 here would mean the hook let it through).
  for (const claim of ['/koppel', '/api/koppel']) {
    const res = await context.request.get('/_app/remote/abc/def', {
      headers: { 'x-sveltekit-pathname': claim },
      maxRedirects: 0,
    });
    expect(res.status(), claim).toBe(200);
    expect(await res.json(), claim).toMatchObject({ type: 'redirect', status: 303 });
  }
  await context.close();
});

test('a name typed before the page comes alive is not replaced by the default name', async ({
  browser,
}) => {
  const context = await browser.newContext({
    locale: 'nl-NL',
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  // The app's code arrives late, as on a slow connection: the server-rendered form is there
  // first, and the name is typed before onMount sets its default (LZ-12).
  let laat!: () => void;
  const losgelaten = new Promise<void>((klaar) => (laat = klaar));
  await page.route('**/_app/immutable/**', async (route) => {
    await losgelaten;
    await route.continue();
  });
  const wie = page.waitForRequest('**/api/wie');
  await page.goto(`${E2E.origin}/koppel`, { waitUntil: 'commit' });
  const naam = page.getByLabel('Naam van dit apparaat');
  await naam.fill('Mijn tablet');
  laat();
  await wie; // onMount has run
  await expect(naam).toHaveValue('Mijn tablet');
  await context.close();
});

test('an ordinary book opens and pages under the CSP with zero violations', async ({ page }) => {
  const overtredingen = cspWacht(page);
  const frame = await openBoek(page, boeken().gewoon, 'Het zijn is het zijn');
  const voor = await frame.evaluate(() => document.body.textContent?.length);
  expect(voor).toBeGreaterThan(0);
  const pct = page.locator('.voortgang');
  const eerst = await pct.textContent();
  await blader(page, 'volgende');
  await page.waitForTimeout(300);
  await blader(page, 'volgende');
  await expect(pct).not.toHaveText(eerst ?? '');
  await page.keyboard.press('ArrowLeft');
  expect(overtredingen).toEqual([]);
});

test('the boobytrap EPUB runs nothing: no inline script, no onerror, no javascript: link', async ({
  page,
}) => {
  const overtredingen = cspWacht(page);
  await page.goto('/');
  const titel = await page.title();
  const frame = await openBoek(page, boeken().boobytrap, 'Dit boek probeert code te draaien');
  await frame.locator('#valstrik').click();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { __geraakt?: string }).__geraakt)).toBe(
    undefined,
  );
  expect(await page.title()).not.toBe('geraakt');
  expect(await page.title()).toContain('Valstrik');
  expect(titel).not.toBe('geraakt');
  // The policy did see the attempts and refused them.
  expect(overtredingen.length).toBeGreaterThan(0);
});

test('pages and the EPUB itself are served with nosniff', async ({ request }) => {
  // script-src 'self' also covers the book's own bytes on this origin; nosniff keeps them from
  // ever counting as a script (src/hooks.server.ts).
  for (const pad of ['/', '/koppel', `/api/boeken/${boeken().boobytrap}/bestand`]) {
    const res = await request.get(pad);
    expect(res.status(), pad).toBe(200);
    expect(res.headers()['x-content-type-options'], pad).toBe('nosniff');
  }
});

test('a link out of the book opens in a tab that cannot reach the reader', async ({
  page,
  context,
}) => {
  const frame = await openBoek(page, boeken().boobytrap, 'Dit boek probeert code te draaien');
  const geopend = context.waitForEvent('page');
  await frame.locator('#uitgang').click();
  const tab = await geopend;
  await tab.waitForLoadState();
  expect(tab.url()).toBe(`${E2E.origin}/health`);
  // No window.opener: the opened site cannot navigate the reader's tab away (tabnabbing), and
  // no referrer: it does not learn where the reader lives.
  expect(await tab.evaluate(() => window.opener === null)).toBe(true);
  expect(await tab.evaluate(() => document.referrer)).toBe('');
  await tab.close();
});

test('verder waar je was: another device that is further on is offered, and the agent note opens', async ({
  page,
  request,
}) => {
  const { gewoon, anderApparaat } = boeken();
  const { annotaties } = await (
    await request.get(`/api/boeken/${gewoon}/annotaties`, {
      headers: { Authorization: `Bearer ${E2E.agentToken}` },
    })
  ).json();
  const agentMarkering = annotaties.find((a: { auteur: string }) => a.auteur === 'agent:claude');
  // The other device moves on just now, so it is the newest position.
  const zet = await request.put(`/api/boeken/${gewoon}/positie`, {
    headers: { Authorization: `Bearer ${anderApparaat}` },
    data: { cfi: agentMarkering.cfi, fractie: 0.6 },
  });
  expect(zet.status()).toBe(200);

  await openBoek(page, gewoon, 'Het zijn is het zijn');
  await expect(page.getByText('Op Telefoon was je verder: 60%.')).toBeVisible();
  // LZ-19: the other device reads on while the book is open; the offer follows it live.
  const verderOp = await request.put(`/api/boeken/${gewoon}/positie`, {
    headers: { Authorization: `Bearer ${anderApparaat}` },
    data: { cfi: agentMarkering.cfi, fractie: 0.7 },
  });
  expect(verderOp.status()).toBe(200);
  await expect(page.getByText('Op Telefoon was je verder: 70%.')).toBeVisible();
  await page.getByRole('button', { name: 'Ga daarheen' }).click();
  await expect(page.getByText(/was je verder/)).toBeHidden();
  const frame = await boekFrame(page, 'Een markering zonder noot');

  // Tap the agent's highlight: the panel shows its note.
  const punt = await frame.evaluate((tekst) => {
    const loper = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t = loper.nextNode(); t; t = loper.nextNode()) {
      const i = (t.nodeValue ?? '').indexOf(tekst);
      if (i === -1) continue;
      const r = document.createRange();
      r.setStart(t, i);
      r.setEnd(t, i + tekst.length);
      const rect = r.getClientRects()[0]!;
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }
    throw new Error('niet gevonden');
  }, 'Een markering');
  const vak = await (await frame.frameElement()).boundingBox();
  await page.mouse.click(vak!.x + punt.x, vak!.y + punt.y);
  await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible();
  await expect(page.getByText('Agent claude')).toBeVisible();
  await expect(page.locator('.paneel .notitie')).toHaveText('Een noot van de agent.');
});

test('marking the second "het zijn": the server keeps the CFI of the occurrence under the selection', async ({
  page,
  request,
}) => {
  const { gewoon } = boeken();
  const frame = await openBoek(page, gewoon, 'Het zijn is het zijn');
  await selecteer(frame, 'het zijn van een zijnde', 1);
  const antwoord = page.waitForResponse(
    (r) => r.url().endsWith('/api/annotaties') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Markeer', exact: true }).click();
  const res = await antwoord;
  expect([200, 201]).toContain(res.status());
  const { annotatie } = await res.json();
  expect(annotatie.auteur).toBe('jaap');
  expect(annotatie.citaat.exact).toBe('het zijn van een zijnde');
  // The second occurrence: "...zegt de eerste zin, en " comes before it.
  expect(annotatie.citaat.voor).toContain('zegt de eerste zin, en');

  // It is drawn and survives a reload (the agent can read it too).
  const { annotaties } = await (
    await request.get(`/api/boeken/${gewoon}/annotaties`, {
      headers: { Authorization: `Bearer ${E2E.agentToken}` },
    })
  ).json();
  expect(annotaties.some((a: { id: string }) => a.id === annotatie.id)).toBe(true);
  // Clean up for the next project.
  const weg = await request.delete(`/api/annotaties/${annotatie.id}`, {
    headers: { Origin: E2E.origin },
  });
  expect(weg.status()).toBe(200);
});
