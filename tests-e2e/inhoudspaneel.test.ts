// LZ-71 in WebKit: the panel Inhoud for a book with a hundred short chapters. The levels fold,
// with the branch being read open; marks and bookmarks stand under their own heading, also with
// many headings in one file; the button Inhoud shows the heading you are in, cut off where it
// does not fit, without making the bar higher. Passes the ui-action-layout gate at 320 px with
// 200% text. Saves screenshots for the PR in lz-71-inhoudspaneel/ (omgeving.ts).
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { maakEpub } from '../tests/helpers/epub.ts';
import { bewijsPad, controleerActies, cspWacht, inBeeld, openBegin, toonBalken } from './hulp.ts';
import { E2E } from './omgeving.ts';

const agent = { Authorization: `Bearer ${E2E.agentToken}` };
const BEGIN = 'Voor de eerste kop staat een korte opmaat.';
const PER_DEEL = 50;
const LANG = 'Over de vraag of een heel lange titel van een hoofdstuk nog op een knop past';

const naam = (n: number) => (n === 3 ? `Stuk 3. ${LANG}` : `Stuk ${n}. Een kort stuk`);
const stukken = (van: number) =>
  Array.from({ length: PER_DEEL }, (_, i) => {
    const n = van + i;
    return `<p>${naam(n)}</p>
<p>Kernzin ${n}. Wie leest, schuift steeds een stukje op in de tekst, en de tekst schuift mee met wie leest.</p>
${`<p>Een zin die eerst vanzelf sprak, vraagt bij de tweede lezing om een pauze, een streep, een noot in de kantlijn. En dan begint het stuk opnieuw, met een andere klemtoon en een ander gewicht.</p>`.repeat(3)}`;
  }).join('\n');

const HOOFDSTUKKEN = [
  {
    titel: 'Bestand een',
    body: `<p>${BEGIN}</p>${`<p>De opmaat duurt een bladzijde, zodat de eerste kop pas op de volgende staat. Dat is hier met opzet zo, want voor die kop is er nog geen hoofdstuk om te tonen.</p>`.repeat(30)}<p>Eerste boek</p>${stukken(1)}`,
  },
  { titel: 'Bestand twee', body: `<p>Tweede boek</p>${stukken(PER_DEEL + 1)}` },
];
const koppen = (van: number) =>
  Array.from({ length: PER_DEEL }, (_, i) => ({ titel: naam(van + i), niveau: 2 }));
const KOPPEN = [
  { titel: 'Eerste boek' },
  ...koppen(1),
  { titel: 'Tweede boek' },
  ...koppen(PER_DEEL + 1),
];
// The EPUB's own contents: a part without a place of its own, over two files.
const NAV = `<li><span>Alle bestanden</span><ol><li><a href="h1.xhtml">Bestand een</a></li><li><a href="h2.xhtml">Bestand twee</a></li></ol></li><li><a href="h2.xhtml">Nog eens twee</a></li>`;

async function metBoek(
  request: APIRequestContext,
  titel: string,
  eigen: boolean,
  proef: (id: string) => Promise<void>,
) {
  const epub = await maakEpub({ titel, hoofdstukken: HOOFDSTUKKEN, nav: NAV });
  const res = await request.post('/api/boeken', {
    headers: { ...agent, 'Content-Type': 'application/epub+zip' },
    data: Buffer.from(epub),
  });
  expect(res.ok(), await res.text()).toBe(true);
  const id = ((await res.json()) as { boek: { id: string } }).boek.id;
  try {
    if (eigen) {
      const gezet = await request.put(`/api/boeken/${id}/inhoud`, {
        headers: agent,
        data: { koppen: KOPPEN },
      });
      expect(gezet.status(), await gezet.text()).toBe(200);
    }
    await proef(id);
  } finally {
    await request.delete(`/api/boeken/${id}`, { headers: { Origin: E2E.origin } });
  }
}

const knop = (page: Page) => page.getByRole('button', { name: 'Inhoud', exact: true });
const regel = (page: Page, tekst: string) =>
  page.locator('.navigatie .inhoud button.regel', { hasText: tekst });
const vouw = (page: Page, deel: string) =>
  page.getByRole('button', { name: `${PER_DEEL} koppen onder ${deel}` });
const hier = (page: Page) => page.locator('.navigatie [aria-current="location"]');

async function openPaneel(page: Page, tab: string | RegExp = 'Inhoud') {
  await toonBalken(page);
  await knop(page).click();
  await page.getByRole('tab', { name: tab }).click();
}

/** Jumps through the panel and stays there. */
async function spring(page: Page, kop: string, zin: string) {
  await openPaneel(page);
  await regel(page, kop).click();
  await expect.poll(() => inBeeld(page, zin)).toBe(true);
  await page.locator('.terug').getByRole('button', { name: 'Blijf hier' }).click();
  await expect.poll(() => inBeeld(page, zin)).toBe(true);
}

/** To the page that begins with the long heading, without the message with the way back. */
async function naarLangeKop(page: Page) {
  await page.locator('.boekvlak > foliate-view').evaluate(async (element, titel) => {
    const view = element as unknown as {
      search(o: { query: string }): AsyncIterable<{ subitems?: { cfi: string }[] } | string>;
      goTo(cfi: string): Promise<unknown>;
    };
    for await (const r of view.search({ query: titel }))
      if (typeof r === 'object' && r.subitems?.length) return view.goTo(r.subitems[0]!.cfi);
    throw new Error('kop niet gevonden');
  }, LANG);
  await expect.poll(() => inBeeld(page, naam(3))).toBe(true);
  await toonBalken(page);
}

const hoogte = async (el: Locator) => (await el.boundingBox())!.height;

/** iPhone and Mac screenshots for the PR. */
const foto = (page: Page, wat: string) =>
  page.screenshot({
    path: bewijsPad('lz-71-inhoudspaneel', `${test.info().project.name}-${wat}`),
  });

test('niveaus klappen in en uit, met de tak waar je leest open', async ({ page, request }) => {
  const csp = cspWacht(page);
  await metBoek(request, `Vouwen ${test.info().project.name}`, true, async (id) => {
    await openBegin(page, id, BEGIN);

    // Before the first heading nothing is open: two rows.
    await openPaneel(page);
    await expect(page.locator('.navigatie .inhoud .regel')).toHaveCount(2);
    await expect(vouw(page, 'Eerste boek')).toHaveAttribute('aria-expanded', 'false');
    await expect(vouw(page, 'Eerste boek')).toHaveText(`${PER_DEEL} koppen`);

    // By keyboard: out and in, the focus stays on the button.
    await vouw(page, 'Tweede boek').focus();
    await page.keyboard.press('Enter');
    await expect(vouw(page, 'Tweede boek')).toHaveAttribute('aria-expanded', 'true');
    await expect(vouw(page, 'Tweede boek')).toBeFocused();
    await expect(page.locator('.navigatie .inhoud .regel')).toHaveCount(2 + PER_DEEL);
    await foto(page, 'uitgeklapt');
    await page.keyboard.press('Space');
    await expect(page.locator('.navigatie .inhoud .regel')).toHaveCount(2);

    // To a heading in the second part: the next time that branch is open, with the place marked
    // and in view, and the first part is closed.
    await vouw(page, 'Tweede boek').click();
    await regel(page, 'Stuk 80.').click();
    await expect.poll(() => inBeeld(page, 'Kernzin 80')).toBe(true);
    await openPaneel(page);
    await expect(vouw(page, 'Eerste boek')).toHaveAttribute('aria-expanded', 'false');
    await expect(vouw(page, 'Tweede boek')).toHaveAttribute('aria-expanded', 'true');
    await expect(hier(page)).toHaveCount(1);
    await expect(hier(page)).toBeInViewport();
    await expect(hier(page)).toContainText('hier ben je');
    await foto(page, 'open');

    // Folded in, the part itself says that you are there.
    await vouw(page, 'Tweede boek').click();
    await expect(page.locator('.navigatie .inhoud .regel')).toHaveCount(2);
    await expect(hier(page)).toContainText('Tweede boek');
    await expect(hier(page)).toContainText('hier ben je');
    expect(csp).toEqual([]);
  });
});

test('een kop zonder eigen plek klapt met de hele rij', async ({ page, request }) => {
  await metBoek(request, `Epubkoppen ${test.info().project.name}`, false, async (id) => {
    await openBegin(page, id, BEGIN);
    await openPaneel(page);
    const deel = regel(page, 'Alle bestanden');
    await expect(deel).toHaveAttribute('aria-expanded', 'true');
    await expect(hier(page)).toContainText('Bestand een');
    await deel.click();
    await expect(deel).toHaveAttribute('aria-expanded', 'false');
    await expect(regel(page, 'Bestand een')).toHaveCount(0);
    await expect(hier(page)).toContainText('Alle bestanden');
  });
});

test('markeringen en bladwijzers staan onder hun eigen kop', async ({ page, request }) => {
  await metBoek(request, `Groepen ${test.info().project.name}`, true, async (id) => {
    for (const exact of ['Kernzin 30.', 'Kernzin 2.', BEGIN, 'Kernzin 70.', naam(30)]) {
      const res = await request.post('/api/annotaties', {
        headers: agent,
        data: { boek: id, citaat: { exact }, kleur: 'geel' },
      });
      expect(res.status(), await res.text()).toBe(201);
    }
    await openBegin(page, id, BEGIN);

    await openPaneel(page, /^Markeringen/);
    const groepen = page.locator('.navigatie .lijst h3');
    await expect(groepen).toHaveText(['Voor het eerste hoofdstuk', naam(2), naam(30), naam(70)]);
    const onder = (kop: string) => page.locator(`.navigatie h3:text-is("${kop}") + ol .markering`);
    await expect(onder(naam(30))).toHaveCount(2);
    await expect(onder(naam(70))).toContainText('Kernzin 70.');
    await foto(page, 'markeringen');
    await page.keyboard.press('Escape');

    // A bookmark at the start of the second file, where the part's heading opens the page.
    await spring(page, 'Tweede boek', 'Tweede boek');
    await toonBalken(page);
    await page.getByRole('button', { name: 'Bladwijzer', exact: true }).click();
    await openPaneel(page, /^Bladwijzers/);
    await expect(groepen).toHaveText(['Tweede boek']);
  });
});

test('een bladwijzer op een pagina die met een kop begint, staat onder die kop (LZ-75, LZ-77)', async ({
  page,
  request,
}) => {
  // Every heading opens a file, so it opens a page. Anchors in front of the title, as Gutenberg
  // has them, inside the heading and on their own before it, one heading that comes after other
  // words in its block, and headings whose title in the contents is shorter than in the book.
  const tekst = `<p>${'Wie leest, schuift steeds een stukje op in de tekst. '.repeat(60)}</p>`;
  const epub = await maakEpub({
    titel: `Ankers ${test.info().project.name}`,
    hoofdstukken: [
      `<p>${BEGIN}</p><h2>Kop A</h2>`,
      '<h2><a id="b"></a>Kop B</h2>',
      '<h2><a id="c"></a><span>Kop C</span></h2>',
      '<h2>Slot van C<br/>Kop D</h2>',
      '<p><a id="e"></a></p><h2>Kop E</h2>',
      '<a id="f"></a><h2>Kop F</h2>',
      '<h2>Hoofdstuk 2: De wil</h2>',
      '<h2>\n      3. Inleiding\n    </h2>',
      '<p><a id="i"></a></p><h2><a id="j"></a>“Kop I”</h2>',
    ].map((kop, i) => ({ titel: `Bestand ${i + 1}`, body: `${kop}${tekst}` })),
  });
  const res = await request.post('/api/boeken', {
    headers: { ...agent, 'Content-Type': 'application/epub+zip' },
    data: Buffer.from(epub),
  });
  expect(res.ok(), await res.text()).toBe(true);
  const id = ((await res.json()) as { boek: { id: string } }).boek.id;
  const koppen = [...[...'ABCDEF'].map((l) => `Kop ${l}`), 'De wil', 'Inleiding', 'Kop I'];
  try {
    const gezet = await request.put(`/api/boeken/${id}/inhoud`, {
      headers: agent,
      data: { koppen: koppen.map((titel) => ({ titel })) },
    });
    expect(gezet.status(), await gezet.text()).toBe(200);
    await openBegin(page, id, BEGIN);
    for (const kop of koppen.slice(1)) {
      await spring(page, kop, kop);
      await toonBalken(page);
      await page.getByRole('button', { name: 'Bladwijzer', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Bladwijzer', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    }
    // Every bookmark is at the first text of its page, not at the element that holds it.
    const { bladwijzers } = (await (
      await request.get(`/api/boeken/${id}/bladwijzers`, { headers: agent })
    ).json()) as { bladwijzers: { cfi: string; fragment: string }[] };
    expect(bladwijzers.map((b) => b.cfi).filter((cfi) => !/:\d+\)$/.test(cfi))).toEqual([]);

    await openPaneel(page, /^Bladwijzers/);
    await expect(page.locator('.navigatie .lijst h3')).toHaveText([
      'Kop B',
      'Kop C',
      'Kop E',
      'Kop F',
      'De wil',
      'Inleiding',
      'Kop I',
    ]);
    const onder = (kop: string) => page.locator(`.navigatie h3:text-is("${kop}") + ol .fragment`);
    await expect(onder('Kop B')).toHaveText([/^Kop B/]);
    await expect(onder('Kop C')).toHaveText([/^Kop C/, /^Slot van C/]);
    await expect(onder('Kop E')).toHaveText([/^Kop E/]);
    await expect(onder('Kop F')).toHaveText([/^Kop F/]);
    await expect(onder('De wil')).toHaveText([/^Hoofdstuk 2: De wil/]);
    await expect(onder('Inleiding')).toHaveText([/^3\. Inleiding/]);
    await expect(onder('Kop I')).toHaveText([/^“Kop I”/]);
    // And a tap goes back there, with the button pressed; also to white space before the text.
    for (const kop of ['Kop E', 'Inleiding']) {
      await onder(kop).click();
      await expect.poll(() => inBeeld(page, kop)).toBe(true);
      await expect(page.getByRole('button', { name: 'Bladwijzer', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await openPaneel(page, /^Bladwijzers/);
    }
  } finally {
    await request.delete(`/api/boeken/${id}`, { headers: { Origin: E2E.origin } });
  }
});

test('de knop Inhoud toont de kop waar je bent en houdt de balk even hoog', async ({
  page,
  request,
}) => {
  await metBoek(request, `Knop ${test.info().project.name}`, true, async (id) => {
    await openBegin(page, id, BEGIN);
    await toonBalken(page);
    const kop = page.locator('.hier-kop');
    const onder = page.locator('.onder');

    // Before the first heading only the word.
    await expect(knop(page)).toHaveText('Inhoud');
    await expect(knop(page)).toHaveAccessibleDescription('');
    const leeg = { hoog: await hoogte(onder), knop: await knop(page).boundingBox() };

    // A long heading is cut off; the name stays Inhoud, the whole heading is the description.
    await naarLangeKop(page);
    await expect(knop(page)).toHaveAccessibleDescription(/^Stuk [34]\. /);
    await expect(knop(page)).toContainText('Inhoud');
    await expect(kop).toBeVisible();
    expect(await hoogte(onder)).toBe(leeg.hoog);
    expect(await knop(page).boundingBox()).toEqual(leeg.knop);
    await foto(page, 'knop');
  });
});

test.describe('smal', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('UI-gate: onderbalk en inhoudsrijen op 320 px met 200% tekst', async ({ page, request }) => {
    await metBoek(request, `Smal ${test.info().project.name}`, true, async (id) => {
      await openBegin(page, id, BEGIN);
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      await toonBalken(page);
      const leeg = await hoogte(page.locator('.onder'));
      await openPaneel(page);
      await controleerActies(page, '.navigatie .rij');
      await vouw(page, 'Tweede boek').scrollIntoViewIfNeeded();
      await foto(page, 'smal-dicht');
      await vouw(page, 'Eerste boek').click();
      const rijen = await page.locator('.navigatie .inhoud .regel').evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.height >= 44 &&
            r.right <= document.documentElement.clientWidth &&
            el.scrollWidth <= el.clientWidth + 1
          );
        }),
      );
      expect(rijen).toHaveLength(2 + PER_DEEL);
      expect(rijen.every(Boolean)).toBe(true);
      await regel(page, LANG).click();
      // The message with the way back leaves the book no room here: it goes first.
      await page.locator('.terug').getByRole('button', { name: 'Blijf hier' }).click();
      await expect.poll(() => inBeeld(page, naam(3))).toBe(true);
      await toonBalken(page);
      await expect(page.locator('.hier-kop')).toBeVisible();
      await controleerActies(page, '.onder');
      expect(await hoogte(page.locator('.onder'))).toBe(leeg);
      await foto(page, 'smal-knop');
      await openPaneel(page);
      await expect(hier(page)).toBeInViewport();
      await controleerActies(page, '.navigatie .rij');
      await foto(page, 'smal-open');
    });
  });

  // LZ-76: just where Bladwijzer still fits beside Inhoud, the space before the heading pushed it
  // to a second line.
  test('de onderbalk is op elke breedte even hoog met en zonder kop', async ({ page, request }) => {
    test.setTimeout(120_000);
    await metBoek(request, `Breedtes ${test.info().project.name}`, true, async (id) => {
      const onder = page.locator('.onder');
      const kop = page.locator('.hier-kop');
      const meet = async (metKop: boolean) => {
        const uit: Record<string, number> = {};
        for (const tekst of [150, 175, 200]) {
          await page.evaluate((t) => {
            document.documentElement.style.setProperty('font-size', `${t}%`, 'important');
          }, tekst);
          for (let breed = 320; breed <= 480; breed += 4) {
            await page.setViewportSize({ width: breed, height: 640 });
            await expect(kop).toHaveCount(metKop ? 1 : 0);
            uit[`${breed} px, ${tekst}%`] = await hoogte(onder);
          }
        }
        return uit;
      };

      await openBegin(page, id, BEGIN);
      await toonBalken(page);
      const zonder = await meet(false);
      await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
      await naarLangeKop(page);
      const met = await meet(true);
      expect(met).toEqual(zonder);
      // The sweep covers both layouts, or it would prove nothing.
      expect(new Set(Object.values(zonder)).size).toBeGreaterThan(3);

      // The space between Inhoud and the heading is still there: 0.6rem. Measured where the
      // heading has room (LZ-78).
      await page.evaluate(() => {
        document.documentElement.style.setProperty('font-size', '150%', 'important');
      });
      await expect(kop).toBeVisible();
      const ruimte = await kop.evaluate((el) => {
        const tekst = document.createRange();
        tekst.selectNodeContents(el);
        const woord = el.closest('button')!.firstElementChild!.getBoundingClientRect();
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        return (tekst.getBoundingClientRect().left - woord.right) / rem;
      });
      expect(ruimte).toBeCloseTo(0.6, 1);
      for (const [breed, tekst] of [
        [320, 200],
        [340, 150],
        [390, 100],
        [448, 200],
      ] as const) {
        await page.evaluate((t) => {
          document.documentElement.style.setProperty('font-size', `${t}%`, 'important');
        }, tekst);
        await page.setViewportSize({ width: breed, height: 640 });
        await toonBalken(page);
        await controleerActies(page, '.onder');
        await onder.screenshot({
          path: bewijsPad(
            'lz-76-onderbalk',
            `${test.info().project.name}-${breed}px-${tekst}procent`,
          ),
        });
      }
    });
  });

  // LZ-78: with next to no room the button showed half a letter or half an ellipsis.
  test('de kop staat er met een paar letters en een heel beletselteken, of niet', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    await metBoek(request, `Krap ${test.info().project.name}`, true, async (id) => {
      await openBegin(page, id, BEGIN);
      await naarLangeKop(page);
      // Rem, so one threshold holds for every text size. `nodig`: the space before the heading,
      // its first three letters and the ellipsis, in the button's own font.
      const meet = () =>
        knop(page).evaluate((el) => {
          const kop = el.querySelector('#hier-kop')!;
          const proef = document.createElement('span');
          proef.textContent = `${kop.textContent!.slice(0, 3)}…`;
          proef.style.cssText =
            'position: absolute; visibility: hidden; white-space: nowrap; padding-inline-start: 0.6rem';
          el.append(proef);
          const nodig = proef.getBoundingClientRect().width;
          proef.remove();
          const stijl = getComputedStyle(el);
          const binnen =
            el.getBoundingClientRect().right -
            parseFloat(stijl.borderRightWidth) -
            parseFloat(stijl.paddingRight);
          const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
          return {
            ruimte: (binnen - el.firstElementChild!.getBoundingClientRect().right) / rem,
            nodig: nodig / rem,
            kop: kop.getBoundingClientRect().width / rem,
          };
        });
      const fout: string[] = [];
      const gezien = { met: 0, zonder: 0 };
      for (const tekst of [150, 175, 200]) {
        await page.evaluate((t) => {
          document.documentElement.style.setProperty('font-size', `${t}%`, 'important');
        }, tekst);
        for (let breed = 320; breed <= 520; breed += 2) {
          await page.setViewportSize({ width: breed, height: 640 });
          const m = await meet();
          const zichtbaar = m.kop > 0;
          gezien[zichtbaar ? 'met' : 'zonder']++;
          // Shown only with enough room, and not left out where there is plenty.
          if (zichtbaar ? m.kop < m.nodig : m.ruimte > m.nodig + 1.5)
            fout.push(
              `${breed} px, ${tekst}%: kop ${m.kop.toFixed(2)}, ruimte ${m.ruimte.toFixed(2)}, nodig ${m.nodig.toFixed(2)} rem`,
            );
          // Left out of sight, the heading is still the description of the button.
          if (!zichtbaar && gezien.zonder === 1)
            await expect(knop(page)).toHaveAccessibleDescription(/^Stuk [34]\. /);
        }
      }
      for (const [breed, tekst] of [
        [320, 200],
        [360, 150],
        [402, 150],
        [420, 150],
        [460, 200],
        [500, 200],
      ] as const) {
        await page.evaluate((t) => {
          document.documentElement.style.setProperty('font-size', `${t}%`, 'important');
        }, tekst);
        await page.setViewportSize({ width: breed, height: 640 });
        await toonBalken(page);
        await controleerActies(page, '.onder');
        await page.locator('.onder').screenshot({
          path: bewijsPad('lz-78-kop', `${test.info().project.name}-${breed}px-${tekst}procent`),
        });
      }
      expect(fout).toEqual([]);
      // The sweep covers both, or it would prove nothing.
      expect(gezien.met).toBeGreaterThan(0);
      expect(gezien.zonder).toBeGreaterThan(0);
    });
  });
});
