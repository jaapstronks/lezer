// LZ-8 in WebKit: an agent makes the open reader jump. From the library the reader loads the
// book at the mark and opens its panel; on the book itself it jumps without a reload, also to a
// mark the agent made a moment ago (the server sends its CFI, sync brings the mark).
import { expect, test, type APIRequestContext } from '@playwright/test';
import { boeken, boekFrame, openBoek } from './hulp.ts';
import { E2E } from './omgeving.ts';

const agent = { Authorization: `Bearer ${E2E.agentToken}` };

/** POST /api/live/open until this page's live connection is there (409 until then). */
async function openAlsAgent(request: APIRequestContext, data: Record<string, unknown>) {
  let status = 0;
  await expect
    .poll(
      async () => {
        const res = await request.post('/api/live/open', { headers: agent, data });
        status = res.status();
        return status;
      },
      { timeout: 10_000 },
    )
    .toBe(200);
  return status;
}

test('from the library, an agent opens the book at its mark with the note in view', async ({
  page,
  request,
}) => {
  const { gewoon } = boeken();
  const { annotaties } = await (
    await request.get(`/api/boeken/${gewoon}/annotaties`, { headers: agent })
  ).json();
  const markering = annotaties.find((a: { noot: string | null }) =>
    a.noot?.startsWith('Een noot van de agent'),
  );

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Bibliotheek' })).toBeVisible();
  await openAlsAgent(request, { boek: gewoon, annotatie: markering.id });

  await expect(page).toHaveURL(new RegExp(`/boek/${gewoon}$`), { timeout: 15_000 });
  await boekFrame(page, 'Een markering zonder noot');
  await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible();
  await expect(page.getByText('Agent claude')).toBeVisible();
  await expect(page.locator('.paneel .notitie')).toHaveText('Een noot van de agent.');
});

test('on the book itself the reader jumps without a reload, to a mark made just now', async ({
  page,
  request,
}) => {
  const { gewoon } = boeken();
  await openBoek(page, gewoon, 'Het zijn is het zijn');
  await page.evaluate(
    () => ((window as unknown as { __zelfdePagina: boolean }).__zelfdePagina = true),
  );

  const res = await request.post('/api/annotaties', {
    headers: agent,
    data: {
      boek: gewoon,
      citaat: { exact: 'Alinea 52. Wie leest' },
      noot: 'Kijk hier eens naar.',
      kleur: 'groen',
    },
  });
  expect([200, 201]).toContain(res.status());
  const { annotatie } = await res.json();
  await openAlsAgent(request, { boek: gewoon, annotatie: annotatie.id });

  await expect(page.locator('.paneel .notitie')).toHaveText('Kijk hier eens naar.');
  await boekFrame(page, 'Alinea 52.');
  expect(
    await page.evaluate(() => (window as unknown as { __zelfdePagina?: boolean }).__zelfdePagina),
  ).toBe(true);
  await expect(page).toHaveURL(new RegExp(`/boek/${gewoon}$`));
});
