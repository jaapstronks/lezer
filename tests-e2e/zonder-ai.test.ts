import { expect, test } from '@playwright/test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { boeken, bewijsPad, controleerActies, openBoek, selecteer } from './hulp.ts';
import { E2E } from './omgeving.ts';

test.use({ viewport: { width: 320, height: 640 } });

test('UI-gate zonder AI: markeren en offline noteren op 320 px bij 200% tekst', async ({
  page,
  context,
  request,
}, info) => {
  const { gewoon } = boeken();
  const frame = await openBoek(page, gewoon, 'Het zijn is het zijn');
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await selecteer(
    frame,
    info.project.name === 'webkit-iphone' ? 'Het zijn is het zijn' : 'niet zelf een zijnde',
  );
  await expect(page.locator('.markeerbalk .acties .knop')).toHaveText(['Markeer', 'Noot']);
  await controleerActies(page, '.markeerbalk');
  await page.screenshot({ path: bewijsPad('lz-86-zonder-ai', 'markeer-' + info.project.name) });

  await page.getByRole('button', { name: 'Noot', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible();
  await page
    .locator('textarea[id^="noot-"]')
    .fill('Mijn noot met [een link](https://example.org/).');
  await page.getByRole('button', { name: 'Bewaar noot', exact: true }).click();
  const link = page.getByRole('link', { name: 'een link' });
  await expect(link.locator('.linktekst')).toHaveCSS('text-decoration-line', 'underline');
  await expect(page.getByRole('button', { name: 'Vraag de agent' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Opnieuw vragen' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Notitie', exact: true })).toBeVisible();
  await controleerActies(page, '.paneel');
  await page.getByRole('button', { name: 'Volledig scherm' }).click();
  await context.setOffline(true);
  await page.locator('textarea[id^="bericht-"]').fill('Een offline notitie zonder model.');
  const groep = page.locator('.bericht-acties');
  await expect(groep.locator('.knop')).toHaveText(['Notitie', 'Wis concept']);
  await controleerActies(page, '.bericht-acties');
  await groep.evaluate((el) => {
    const paneel = el.closest<HTMLElement>('.paneel')!;
    const kop = paneel.querySelector('.kop')!;
    paneel.scrollTop += el.getBoundingClientRect().top - kop.getBoundingClientRect().bottom - 12;
  });
  await page.screenshot({ path: bewijsPad('lz-86-zonder-ai', 'paneel-' + info.project.name) });
  await page.getByRole('button', { name: 'Notitie', exact: true }).click();
  await expect(page.getByText('Een offline notitie zonder model.')).toBeVisible();
  await context.setOffline(false);
  await expect
    .poll(async () => {
      const res = await request.get('/api/boeken/' + gewoon + '/annotaties', {
        headers: { Authorization: 'Bearer ' + E2E.agentToken },
      });
      const data = await res.json();
      return data.annotaties.some((a: { berichten: { soort: string; tekst: string }[] }) =>
        a.berichten.some(
          (b) => b.soort === 'reactie' && b.tekst === 'Een offline notitie zonder model.',
        ),
      );
    })
    .toBe(true);
  await page.goto('/instellingen');
  await expect(page.getByText('Er zijn geen AI-instellingen beschikbaar.')).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(0);
  await page.goto('/');
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await page.getByRole('button', { name: 'Meer', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Instellingen' })).toHaveCount(1);
  const apparaten = page.getByRole('link', { name: 'Apparaten', exact: true });
  await expect(apparaten).toHaveCSS('text-decoration-line', 'none');
  await expect(apparaten).toHaveAttribute('href', '/apparaten');
  await controleerActies(page, 'main');
  await page.screenshot({ path: bewijsPad('lz-86-zonder-ai', 'bibliotheek-' + info.project.name) });
  await page.goto('/instellingen');
  await page.locator('#taal').selectOption('en');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(page.getByText('No AI settings are available.')).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  const engels = await openBoek(page, gewoon, 'Het zijn is het zijn');
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await selecteer(engels, 'niet zelf een zijnde');
  await expect(page.locator('.markeerbalk .acties .knop')).toHaveText(['Highlight', 'Note']);
  await controleerActies(page, '.markeerbalk');
  await page.screenshot({ path: bewijsPad('lz-86-zonder-ai', 'english-' + info.project.name) });
  expect(existsSync(join(E2E.thuis, 'aanroepen.jsonl'))).toBe(false);
});

test('een nieuwe live-verbinding ververst de eerder ontvangen AI-beschikbaarheid', async ({
  page,
}) => {
  // Emulate flags received before a server restart. The server itself has all AI disabled.
  await page.route('**/api/ai', (route) =>
    route.fulfill({ json: { vraag: true, opzoeken: true, inhoud: true } }),
  );
  const frame = await openBoek(page, boeken().gewoon, 'Het zijn is het zijn');
  await selecteer(frame, 'Het zijn is het zijn');
  const opzoeken = page.getByRole('button', { name: 'Opzoeken', exact: true });
  await expect(opzoeken).toBeVisible();
  await page.unroute('**/api/ai');
  // Safari closes and reopens its live connection across a pagehide/pageshow cycle.
  await page.evaluate(() => {
    dispatchEvent(new Event('pagehide'));
    dispatchEvent(new Event('pageshow'));
  });
  await expect(opzoeken).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Markeer', exact: true })).toBeVisible();
});
