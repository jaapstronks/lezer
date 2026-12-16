// LZ-51 in WebKit: on a phone the bars float over the book (LZ-39), but no line of text lies
// under them: the page's top and bottom margin are at least as high as the bars, also with
// 200% text. Screenshot in lz-51-balken/ under .scratch/e2e-bewijs/.
import { expect, test, type Page } from '@playwright/test';
import { bewijsPad, boekFrame, inBeeld, openBegin, toonBalken } from './hulp.ts';

/** The highest top and lowest bottom of the text lines on screen, in page coordinates. */
async function tekstRand(page: Page) {
  const frame = await boekFrame(page, 'Wie leest');
  const kader = (await (await frame.frameElement()).boundingBox())!;
  const vlak = (await page.locator('.boekvlak').boundingBox())!;
  return frame.evaluate(
    ({ dx, dy, links, rechts }) => {
      let boven = Infinity;
      let onder = -Infinity;
      const loper = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let t = loper.nextNode(); t; t = loper.nextNode()) {
        if (!t.nodeValue?.trim()) continue;
        const r = document.createRange();
        r.selectNodeContents(t);
        for (const rect of r.getClientRects()) {
          const x = dx + rect.left;
          if (rect.width === 0 || x < links || x > rechts) continue;
          boven = Math.min(boven, dy + rect.top);
          onder = Math.max(onder, dy + rect.bottom);
        }
      }
      return { boven, onder };
    },
    { dx: kader.x, dy: kader.y, links: vlak.x, rechts: vlak.x + vlak.width },
  );
}

for (const tekst of ['100%', '200%'])
  test(`with the bars shown no line lies under them (${tekst} text)`, async ({ page }) => {
    test.skip(test.info().project.name !== 'webkit-iphone', 'the bars float only on a phone');
    await openBegin(page);
    if (tekst === '200%')
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    // Resizing the bars repaginates the current chapter. Measure a known destination instead
    // of assuming a page turn during that resize will leave the first line off screen.
    await page.evaluate(() => {
      const view = document.querySelector('foliate-view') as unknown as {
        book: { toc: { label: string; href: string }[] };
        goTo(href: string): Promise<unknown>;
      };
      const hoofdstuk = view.book.toc.find(({ label }) => label === 'Tweede hoofdstuk');
      if (!hoofdstuk) throw new Error('Tweede hoofdstuk ontbreekt in het testboek');
      return view.goTo(hoofdstuk.href);
    });
    await expect.poll(() => inBeeld(page, 'Tweede hoofdstuk')).toBe(true);
    await toonBalken(page);
    // The bars slide in (0.15 s): measure them where they come to rest.
    await expect.poll(async () => (await page.locator('.boven').boundingBox())!.y).toBe(0);

    const boven = (await page.locator('.boven').boundingBox())!;
    const onder = (await page.locator('.onder').boundingBox())!;
    await expect
      .poll(async () => {
        const tekst = await tekstRand(page);
        return (
          tekst.boven < tekst.onder &&
          tekst.boven >= boven.y + boven.height &&
          tekst.onder <= onder.y
        );
      })
      .toBe(true);
    await page.screenshot({ path: bewijsPad('lz-51-balken', `tekst-${tekst.replace('%', '')}`) });
  });
