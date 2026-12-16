// LZ-50 in WebKit: on a narrow window a click at the edge of the page turns it, but a double
// click on a word there selects the word: with a mouse the first click waits out the double
// click instead of turning the page at once. A single click at the edge still turns it.
import { expect, test, type Frame, type Page } from '@playwright/test';
import { blader, boekFrame, inBeeld, openBegin, voortgang } from './hulp.ts';

test.use({ viewport: { width: 700, height: 900 } });

/**
 * The page position of a word on screen in the left 30% of the page. The
 * frame holds every column side by side, so a word left of the book's area is on another page.
 */
async function woordLinks(page: Page, frame: Frame) {
  const vlak = (await page.locator('.boekvlak').boundingBox())!;
  const kader = (await (await frame.frameElement()).boundingBox())!;
  const rechts = vlak.x + vlak.width * 0.3;
  const woord = await frame.evaluate(
    ({ links, begin, rechts, boven, onder }) => {
      // A word that starts a later line of a paragraph: other tests mark the opening words.
      for (const p of document.querySelectorAll('p')) {
        const tekst = p.firstChild;
        if (!tekst || tekst.nodeType !== Node.TEXT_NODE) continue;
        for (const m of (tekst.nodeValue ?? '').matchAll(/[a-z]{3,}/g)) {
          if (m.index < 30) continue;
          const range = document.createRange();
          range.setStart(tekst, m.index);
          range.setEnd(tekst, m.index + m[0].length);
          const r = range.getBoundingClientRect();
          const x = links + r.left + r.width / 2;
          const y = boven + r.top + r.height / 2;
          if (x > begin && x < rechts && y > boven + 40 && y < onder - 40)
            return { x, y, tekst: m[0] };
        }
      }
      return null;
    },
    { links: kader.x, begin: vlak.x, rechts, boven: kader.y, onder: vlak.y + vlak.height },
  );
  expect(woord, 'a word at the left edge of the page').not.toBeNull();
  return woord!;
}

test('a double click on a word at the edge selects it and does not turn the page', async ({
  page,
}) => {
  await openBegin(page);
  await blader(page, 'volgende', { via: 'foliate' });
  await expect.poll(() => inBeeld(page, 'Het zijn is het zijn')).toBe(false);
  const frame = await boekFrame(page, 'Wie leest');
  const voor = await voortgang(page);
  const woord = await woordLinks(page, frame);

  await page.mouse.dblclick(woord.x, woord.y);
  await page.waitForTimeout(700);
  expect(await voortgang(page)).toBe(voor);
  expect(await frame.evaluate(() => document.getSelection()?.toString().trim())).toBe(woord.tekst);
  await expect(page.getByRole('button', { name: 'Markeer', exact: true })).toBeVisible();

  // A single click at the edge still turns the page, once the double click time has passed.
  await frame.evaluate(() => document.getSelection()?.removeAllRanges());
  await expect(page.getByRole('button', { name: 'Markeer', exact: true })).toBeHidden();
  const vlak = (await page.locator('.boekvlak').boundingBox())!;
  await page.mouse.click(vlak.x + vlak.width - 6, vlak.y + vlak.height / 2);
  await expect.poll(() => voortgang(page)).not.toBe(voor);
});
