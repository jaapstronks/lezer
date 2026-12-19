import { expect, test, type Page } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { controleerActies, boekFrame, selecteer, toonBalken, inBeeld } from '../tests-e2e/hulp.ts';
import anchors from './anchors.json' with { type: 'json' };
import { collapse, compare } from '../src/lib/vendor/foliate-js/epubcfi.js';

const origin = 'http://127.0.0.1:5193';

function bewaak(page: Page) {
  const fouten: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return;
    if (
      url.origin !== origin ||
      r.method() !== 'GET' ||
      !/^\/lezer\/(?:$|assets\/|books\/|licenses\/)/.test(url.pathname)
    )
      fouten.push(`${r.method()} ${r.url()}`);
  });
  page.on('console', (m) => {
    if (/Content Security Policy|Refused to/i.test(m.text())) fouten.push(m.text());
  });
  page.on('pageerror', (e) => fouten.push(e.message));
  return fouten;
}

async function openVoorbeeld(page: Page, boek = 'alice', annotatie = 'alice-curiosity') {
  await page.goto(`?boek=${boek}&annotatie=${annotatie}`);
  await expect(page.getByRole('heading', { name: 'Highlight', exact: true })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByText('Sample highlight · prewritten')).toBeVisible();
}

async function openInhoud(page: Page) {
  await toonBalken(page);
  await page.getByRole('button', { name: 'Contents', exact: true }).click();
}

async function checkSampleHeadings(page: Page, taal: string) {
  const headings = page.locator('.paneel article h3');
  await expect(headings).toHaveText(taal === 'en' ? ['Note', 'Thread'] : ['Noot', 'Draad']);
  for (const heading of await headings.all()) {
    const { above, below, weight, textWeight } = await heading.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const previous = el.previousElementSibling!;
      return {
        above: rect.top - previous.getBoundingClientRect().bottom,
        below: el.nextElementSibling!.getBoundingClientRect().top - rect.bottom,
        weight: Number(getComputedStyle(el).fontWeight),
        textWeight: Number(getComputedStyle(previous).fontWeight),
      };
    });
    expect(weight).toBeGreaterThan(textWeight);
    expect(above).toBeGreaterThan(below);
    expect(below).toBeGreaterThan(0);
  }
}

test('isolated static artifact', async () => {
  const root = resolve(import.meta.dirname, '../build-demo');
  expect(readdirSync(root).sort()).toEqual(['assets', 'books', 'index.html', 'licenses']);
  const source = readdirSync(resolve(root, 'assets'))
    .filter((n) => n.endsWith('.js') || n.endsWith('.css'))
    .map((n) => readFileSync(resolve(root, 'assets', n), 'utf8'))
    .join('\n');
  expect(source).not.toMatch(
    /\/api\/|LEZER_(TOKEN|DATA|PAIR_TOKEN|AGENT_TOKEN|URL)|\.local\/share\/lezer|service-worker\.js/,
  );
  expect(readdirSync(resolve(root, 'books')).sort()).toEqual([
    'alice.epub',
    'alice.jpg',
    'frankenstein.epub',
    'frankenstein.jpg',
  ]);
  expect(readFileSync(resolve(root, 'index.html'), 'utf8')).toContain('Content-Security-Policy');
  expect(
    createHash('sha256')
      .update(readFileSync(resolve(root, 'books/alice.epub')))
      .digest('hex'),
  ).toBe('625ab7b2388bfdc2252f4154a03469258788c77caa62aeb9727e08d4c55800fa');
  expect(
    createHash('sha256')
      .update(readFileSync(resolve(root, 'books/frankenstein.epub')))
      .digest('hex'),
  ).toBe('4bdbf77965e0eb6a6fe11a42ea6830ea294da9415131b23521620cf9ecef2cf0');
});

test('both example books, direct links, search, personal highlight, bookmark, position, reset and browser isolation', async ({
  page,
  browser,
}) => {
  const fouten = bewaak(page);
  await page.goto('./');
  await expect(page.getByRole('link', { name: /Alice’s Adventures/ })).toHaveCSS(
    'text-decoration-line',
    'none',
  );
  await expect(page.getByRole('link', { name: 'GitHub' })).toHaveCSS(
    'text-decoration-line',
    'underline',
  );
  const tegel = page.getByRole('link', { name: /Alice’s Adventures/ });
  const voorbeeldLink = page.getByRole('link', { name: 'Explore a sample highlight' }).first();
  await tegel.focus();
  await page.keyboard.press('Tab');
  if (!(await voorbeeldLink.evaluate((link) => document.activeElement === link))) {
    await tegel.focus();
    await page.keyboard.press('Alt+Tab');
  }
  await expect(voorbeeldLink).toBeFocused();
  await expect(voorbeeldLink).toHaveCSS('outline-style', 'solid');
  await page.screenshot({ path: test.info().outputPath('shelf.png'), fullPage: true });
  await page.keyboard.press('Enter');
  await expect(page.getByText('How does curiosity function in this scene?')).toBeVisible({
    timeout: 15_000,
  });
  await checkSampleHeadings(page, 'en');
  await page.screenshot({ path: test.info().outputPath('sample.png') });
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await toonBalken(page);
  await page.getByRole('button', { name: 'Bookmark', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Bookmark', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const frame = await boekFrame(page, 'burning with curiosity');
  await selecteer(frame, 'burning with curiosity');
  await expect(page.getByRole('group', { name: 'Highlighting' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Note', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Highlight', exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('lezer-demo.v1.boek.alice') ?? '{}').annotaties?.length,
      ),
    )
    .toBe(1);
  await toonBalken(page);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('searchbox').fill('rabbit');
  await page.getByRole('button', { name: 'Search', exact: true }).last().click();
  await expect(page.getByRole('status').filter({ hasText: /\d+ results/ })).toBeVisible({
    timeout: 15_000,
  });
  await page.locator('.zoeken .regel').first().click();
  await expect(page.getByRole('group', { name: 'Search results' })).toBeVisible();
  await page.getByRole('button', { name: 'Done searching' }).click();
  await toonBalken(page);
  await page.getByRole('button', { name: 'Appearance' }).click();
  await page.getByRole('button', { name: 'Sepia', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-thema', 'sepia');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () => !!JSON.parse(localStorage.getItem('lezer-demo.v1.boek.alice') ?? '{}').positie,
      ),
    )
    .toBe(true);
  const positie = await page.evaluate(
    () => JSON.parse(localStorage.getItem('lezer-demo.v1.boek.alice')!).positie.cfi as string,
  );
  await page.reload();
  await expect(page.getByText('Loading book…')).toBeHidden({ timeout: 15_000 });
  await expect(page.locator('html')).toHaveAttribute('data-thema', 'sepia');
  await expect
    .poll(async () => {
      const huidig = await page
        .locator('.boekvlak > foliate-view')
        .evaluate(
          (v) => (v as import('../src/lib/vendor/foliate-js/view.js').View).lastLocation?.cfi,
        );
      return (
        !!huidig &&
        compare(collapse(huidig), collapse(positie)) <= 0 &&
        compare(collapse(huidig, true), collapse(positie)) >= 0
      );
    })
    .toBe(true);
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('lezer-demo.v1.boek.alice')!).positie.cfi,
    ),
  ).toBe(positie);
  await openInhoud(page);
  await page.getByRole('tab', { name: /Highlights/ }).click();
  await expect(page.getByRole('tab', { name: /Highlights \(3\)/ })).toBeVisible();
  await page
    .locator('.markering')
    .filter({ hasText: 'without pictures or conversations?' })
    .click();
  await expect.poll(() => inBeeld(page, 'without pictures or conversations?')).toBe(true);
  await openInhoud(page);
  await page.getByRole('tab', { name: /Bookmarks/ }).click();
  await expect(page.getByRole('tab', { name: /Bookmarks \(1\)/ })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  const other = await browser.newContext({ locale: 'en-US', baseURL: `${origin}/lezer/` });
  const newPage = await other.newPage();
  const otherFouten = bewaak(newPage);
  await openVoorbeeld(newPage);
  expect(
    await newPage.evaluate(
      () => JSON.parse(localStorage.getItem('lezer-demo.v1.boek.alice') ?? '{}').annotaties ?? [],
    ),
  ).toEqual([]);
  expect(
    await newPage.evaluate(
      () => JSON.parse(localStorage.getItem('lezer-demo.v1.boek.alice') ?? '{}').bladwijzers ?? [],
    ),
  ).toEqual([]);
  await other.close();
  expect(otherFouten).toEqual([]);
  await openVoorbeeld(page, 'frankenstein', 'frankenstein-adam');
  await expect(page.getByText('Why does the creature call himself Adam?')).toBeVisible();
  for (const voorbeeld of anchors) {
    await openVoorbeeld(page, voorbeeld.boek, voorbeeld.id);
    await expect(
      page
        .locator('.paneel article')
        .filter({ hasText: 'Sample highlight · prewritten' })
        .locator('blockquote'),
    ).toHaveText(voorbeeld.exact);
  }
  await page.goto('./');
  await page.evaluate(() => localStorage.setItem('unrelated-app', 'keep'));
  await page.getByRole('button', { name: 'Reset demo' }).click();
  await page.getByRole('button', { name: 'Reset demo' }).click();
  await expect(page.getByRole('link', { name: /Alice’s Adventures/ })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('lezer-demo.v1.boek.alice'))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('lezer-demo.v1.instellingen'))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('unrelated-app'))).toBe('keep');
  await openVoorbeeld(page);
  expect(fouten).toEqual([]);
});

for (const taal of ['en', 'nl']) {
  test(`${taal}: 320 px and 200%`, async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('./');
    await page.getByRole('combobox').selectOption(taal);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await page
      .getByRole('button', { name: taal === 'en' ? 'Reset demo' : 'Demo herstellen' })
      .click();
    await controleerActies(page, 'footer');
    await page.screenshot({ path: info.outputPath('shelf-320-200.png'), fullPage: true });
    await page
      .getByRole('link', {
        name: taal === 'en' ? 'Explore a sample highlight' : 'Bekijk een voorbeeldmarkering',
      })
      .first()
      .focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.paneel')).toBeVisible({ timeout: 15_000 });
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await controleerActies(page, '.paneel');
    await checkSampleHeadings(page, taal);
    await page.screenshot({ path: info.outputPath('sample-320-200.png') });
    await page
      .locator('.paneel')
      .getByRole('button', { name: taal === 'en' ? 'Close' : 'Sluit' })
      .click();
    await controleerActies(page, '.boven');
    await page.getByRole('button', { name: taal === 'en' ? 'Appearance' : 'Weergave' }).click();
    await controleerActies(page, '.weergave');
    await page.screenshot({ path: info.outputPath('appearance-320-200.png') });
  });
}
