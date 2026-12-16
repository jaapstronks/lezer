// LZ-21 in WebKit: an agent's message in the thread is rendered as Markdown (bold, italic, a
// quote, a list, inline code and an http(s) link), and the hostile parts of the same message stay
// text: no script runs, no image loads, no javascript: link and no element from the agent's text
// reaches the DOM. Screenshot for the PR in lz-21-markdown/ under the evidence folder
// (omgeving.ts).
import { expect, test } from '@playwright/test';
import { bewijsPad, boeken } from './hulp.ts';
import { E2E } from './omgeving.ts';

const BERICHT = [
  'Dit is **vet** en *cursief*, met `<b>code</b>` en [een bron](https://example.org/bron).',
  '',
  '> Een citaat uit het boek.',
  '',
  '- eerste punt',
  '- tweede punt',
  '',
  '<script>window.__lz21 = "script"</script>',
  '<img src="https://example.org/lz21.png" onerror="window.__lz21 = \'img\'">',
  '[klik hier](javascript:window.__lz21=%22link%22)',
  '![plaatje](https://example.org/lz21-markdown.png)',
].join('\n');

test('an agent answer as Markdown, its HTML as text', async ({ page, request }) => {
  const iphone = test.info().project.name === 'webkit-iphone';
  const res = await request.post('/api/annotaties', {
    headers: { Authorization: `Bearer ${E2E.agentToken}`, 'X-Lezer-Agent': 'e2e-markdown' },
    data: { boek: boeken().gewoon, citaat: { exact: `Alinea ${iphone ? 21 : 22}. Wie leest` } },
  });
  expect(res.ok()).toBe(true);
  const id = (await res.json()).annotatie.id as string;
  const bericht = await request.post(`/api/annotaties/${id}/berichten`, {
    headers: { Authorization: `Bearer ${E2E.agentToken}`, 'X-Lezer-Agent': 'e2e-markdown' },
    data: { tekst: BERICHT },
  });
  expect(bericht.ok()).toBe(true);

  const geladen: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('example.org')) geladen.push(r.url());
  });
  const dialogen: string[] = [];
  page.on('dialog', async (d) => {
    dialogen.push(d.message());
    await d.dismiss();
  });

  await page.goto(`/boek/${boeken().gewoon}?annotatie=${id}`);
  await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible({ timeout: 20_000 });
  const md = page.locator('.draad .md');
  await expect(md).toHaveCount(1);

  await expect(md.locator('strong')).toHaveText('vet');
  await expect(md.locator('em')).toHaveText('cursief');
  await expect(md.locator('blockquote')).toHaveText('Een citaat uit het boek.');
  await expect(md.locator('li')).toHaveText(['eerste punt', 'tweede punt']);
  await expect(md.locator('code')).toHaveText('<b>code</b>');
  const link = md.getByRole('link', { name: 'een bron' });
  await expect(link).toHaveAttribute('href', 'https://example.org/bron');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');

  // Only the elements the renderer names (span: a link's text and host, LZ-30); the agent's
  // HTML is visible as text.
  const tags = await md.evaluate((el) => [
    ...new Set([...el.querySelectorAll('*')].map((e) => e.tagName.toLowerCase())),
  ]);
  for (const tag of tags)
    expect(['p', 'br', 'strong', 'em', 'code', 'a', 'span', 'blockquote', 'ul', 'li']).toContain(
      tag,
    );
  await expect(md.locator('script, img, iframe, style, b')).toHaveCount(0);
  // The javascript: link kept only its text; the image's https URL is a plain link, not loaded.
  const hrefs = await md.locator('a').evaluateAll((a) => a.map((e) => e.getAttribute('href')));
  expect(hrefs).toEqual(['https://example.org/bron', 'https://example.org/lz21.png']);
  await expect(md).toContainText('<script>window.__lz21 = "script"</script>');
  await expect(md).toContainText('onerror=');
  await expect(md).toContainText('klik hier');
  await expect(md).toContainText('plaatje');

  if (iphone) {
    await md.scrollIntoViewIfNeeded();
    await page.screenshot({ path: bewijsPad('lz-21-markdown', 'draad-markdown') });
  }
  expect(await page.evaluate(() => (window as { __lz21?: string }).__lz21)).toBeUndefined();
  expect(dialogen).toEqual([]);
  expect(geladen).toEqual([]);
});

// Review of PR #21: emphasis nested 1,000 levels deep overflowed the renderer's stack in WebKit
// and took the reader down with it. The parser now stops at MAX_DIEPTE; the panel must open.
test('a message with thousands of nested emphasis levels still opens', async ({
  page,
  request,
}) => {
  const iphone = test.info().project.name === 'webkit-iphone';
  const kop = { Authorization: `Bearer ${E2E.agentToken}`, 'X-Lezer-Agent': 'e2e-markdown' };
  const res = await request.post('/api/annotaties', {
    headers: kop,
    data: { boek: boeken().gewoon, citaat: { exact: `Alinea ${iphone ? 23 : 24}. Wie leest` } },
  });
  expect(res.ok()).toBe(true);
  const id = (await res.json()).annotatie.id as string;
  for (const tekst of [
    '*a '.repeat(3_300) + 'a* '.repeat(3_300) + '\n\neinde nadruk',
    '`'.repeat(19_000) + '\n<b>in het hek</b>',
  ]) {
    const bericht = await request.post(`/api/annotaties/${id}/berichten`, {
      headers: kop,
      data: { tekst },
    });
    expect(bericht.ok()).toBe(true);
  }

  const fouten: string[] = [];
  page.on('pageerror', (e) => fouten.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') fouten.push(m.text());
  });

  await page.goto(`/boek/${boeken().gewoon}?annotatie=${id}`);
  await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible({ timeout: 20_000 });
  const md = page.locator('.draad .md');
  await expect(md).toHaveCount(2);
  await expect(md.first()).toContainText('einde nadruk');
  await expect(md.last().locator('pre')).toHaveText('<b>in het hek</b>');
  const diepte = await md.first().evaluate((el) => {
    let max = 0;
    for (const em of el.querySelectorAll('em')) {
      let n = 0;
      for (let e: Element | null = em; e && e !== el; e = e.parentElement) n++;
      max = Math.max(max, n);
    }
    return max;
  });
  // The paragraph plus eight levels of emphasis (MAX_DIEPTE).
  expect(diepte).toBe(9);
  expect(fouten).toEqual([]);
});

// LZ-30: a link in an answer is underlined and shows the host of its URL, also when its text
// names another site; a long host wraps inside the thread at 320 px with 200% text (UI gate).
// Screenshot for the PR in lz-30-link-host/.
test.describe('a link shows where it goes', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('underlined, with the host from the URL next to it', async ({ page, request }) => {
    const iphone = test.info().project.name === 'webkit-iphone';
    const kop = { Authorization: `Bearer ${E2E.agentToken}`, 'X-Lezer-Agent': 'e2e-markdown' };
    const res = await request.post('/api/annotaties', {
      headers: kop,
      data: { boek: boeken().gewoon, citaat: { exact: `Alinea ${iphone ? 25 : 26}. Wie leest` } },
    });
    expect(res.ok()).toBe(true);
    const id = (await res.json()).annotatie.id as string;
    const lang = `${'een-heel-lang-subdomein-'.repeat(4)}x.example`;
    const tekst = [
      'Lees [tekst](https://a.example/pad) en [de officiële bron](https://b.example/x).',
      `En [nog een](https://${lang}/pad), en kaal: https://c.example/pad.`,
    ].join('\n\n');
    const bericht = await request.post(`/api/annotaties/${id}/berichten`, {
      headers: kop,
      data: { tekst },
    });
    expect(bericht.ok()).toBe(true);

    await page.goto(`/boek/${boeken().gewoon}?annotatie=${id}`);
    await expect(page.getByRole('heading', { name: 'Markering' })).toBeVisible({ timeout: 20_000 });
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    const md = page.locator('.draad .md');
    await expect(md).toHaveCount(1);

    const link = md.locator('a', { hasText: 'tekst' });
    await expect(link).toHaveAttribute('href', 'https://a.example/pad');
    await expect(link.locator('.host')).toHaveText('(a.example)');
    await expect(link.locator('.host')).toBeVisible();
    await expect(link).toHaveText('tekst (a.example)');
    await expect(link.locator('.linktekst')).toHaveCSS('text-decoration-line', 'underline');
    // The accessible name carries the destination too.
    await expect(md.getByRole('link', { name: 'de officiële bron (b.example)' })).toHaveCount(1);
    await expect(md.locator('a', { hasText: 'nog een' }).locator('.host')).toHaveText(`(${lang})`);
    // A bare URL already shows its host: no repeat.
    const kaal = md.locator('a', { hasText: 'c.example' });
    await expect(kaal).toHaveText('https://c.example/pad');
    await expect(kaal.locator('.host')).toHaveCount(0);

    // Nothing runs out of the thread at 320 px with 200% text.
    await md.scrollIntoViewIfNeeded();
    const rand = await md.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const uit = [...el.querySelectorAll('a, .host')].filter((e) => {
        const b = e.getBoundingClientRect();
        return b.left < r.left - 1 || b.right > r.right + 1;
      });
      return { uit: uit.length, breder: el.scrollWidth > el.clientWidth + 1 };
    });
    expect(rand).toEqual({ uit: 0, breder: false });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
    const apparaat = iphone ? 'iphone' : 'mac';
    for (const [n, naam] of ['links', 'lange-host'].entries()) {
      await md
        .locator('p')
        .nth(n)
        .evaluate((p) => p.scrollIntoView({ block: 'center' }));
      await page.screenshot({ path: bewijsPad('lz-30-link-host', `${apparaat}-${naam}`) });
    }
  });
});
