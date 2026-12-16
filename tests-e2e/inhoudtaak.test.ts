// LZ-72 in WebKit against the built server: Jaap adds a book whose contents names only the title
// page, and without him doing anything an agent (the fake claude) gives it one that works.
import { expect, test } from '@playwright/test';
import { maakEpub } from '../tests/helpers/epub.ts';
import { cspWacht, inBeeld, openBegin, toonBalken } from './hulp.ts';
import { E2E } from './omgeving.ts';

const BEGIN = 'Dit boek noemt alleen zijn titelpagina.';
const alineas = 'Wie leest, schuift steeds een stukje op in de tekst. '.repeat(8);
const hoofdstuk = (n: number) =>
  `<p>Hoofdstuk ${n}</p><p>Opening van deel ${n}.</p>${`<p>${alineas}</p>`.repeat(20)}`;

test('een boek met een slechte inhoudsopgave krijgt er na de import vanzelf een', async ({
  page,
  request,
}, info) => {
  const csp = cspWacht(page);
  const titel = `Alleen titelpagina (${info.project.name})`;
  const epub = await maakEpub({
    titel,
    hoofdstukken: [
      { titel: 'Title Page', body: `<p>${BEGIN}</p>${hoofdstuk(1)}${hoofdstuk(2)}${hoofdstuk(3)}` },
    ],
  });
  await page.goto('/');
  const meer = page.getByRole('button', { name: 'Meer', exact: true });
  if (await meer.isVisible()) await meer.click();
  await page.getByLabel('Boek toevoegen').setInputFiles({
    name: 'titelpagina.epub',
    mimeType: 'application/epub+zip',
    buffer: Buffer.from(epub),
  });
  await expect(page.getByRole('link', { name: titel, exact: false })).toBeVisible();

  const agent = { Authorization: `Bearer ${E2E.agentToken}` };
  const { boeken } = (await (await request.get('/api/boeken', { headers: agent })).json()) as {
    boeken: { id: string; titel: string }[];
  };
  const id = boeken.find((b) => b.titel === titel)!.id;
  try {
    const bron = async () =>
      (await (await request.get(`/api/boeken/${id}`, { headers: agent })).json()).boek.inhoud_bron;
    await expect.poll(bron, { timeout: 20_000 }).toBe('eigen');

    await openBegin(page, id, BEGIN);
    await toonBalken(page);
    await page.getByRole('button', { name: 'Inhoud', exact: true }).click();
    await page.getByRole('tab', { name: 'Inhoud' }).click();
    await expect(page.locator('.navigatie .inhoud .regel')).toHaveCount(3);
    await page.getByRole('button', { name: 'Hoofdstuk 2' }).click();
    await expect.poll(() => inBeeld(page, 'Opening van deel 2.')).toBe(true);
    expect(csp).toEqual([]);
  } finally {
    await request.delete(`/api/boeken/${id}`, { headers: { Origin: E2E.origin } });
  }
});
