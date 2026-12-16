// Helpers of the browser tests.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Frame, type Page } from '@playwright/test';
import { E2E, type E2eBoeken } from './omgeving.ts';

export const boeken = (): E2eBoeken => JSON.parse(readFileSync(E2E.boeken, 'utf8')) as E2eBoeken;

/** Path of an evidence screenshot: `<E2E.bewijs>/<map>/<naam>.png` (see omgeving.ts). */
export const bewijsPad = (map: string, naam: string): string =>
  join(E2E.bewijs, map, `${naam}.png`);

/**
 * Collects CSP violations of the page and every frame in it (foliate's blob: iframes inherit the
 * policy): the securitypolicyviolation event where it reaches us, and WebKit's console line.
 */
export function cspWacht(page: Page): string[] {
  const overtredingen: string[] = [];
  page.on('console', (bericht) => {
    const tekst = bericht.text();
    if (/Content Security Policy|Refused to/i.test(tekst)) overtredingen.push(tekst);
  });
  return overtredingen;
}

/** The section iframe of the book that shows `tekst`. */
export async function boekFrame(page: Page, tekst: string, timeout = 15_000): Promise<Frame> {
  let gevonden: Frame | undefined;
  await expect
    .poll(
      async () => {
        gevonden = await zoekBoekFrame(page, tekst);
        return gevonden;
      },
      { timeout },
    )
    .not.toBeUndefined();
  return gevonden!;
}

async function zoekBoekFrame(page: Page, tekst: string): Promise<Frame | undefined> {
  for (const frame of page.frames()) {
    if (!frame.url().startsWith('blob:')) continue;
    const inhoud = await frame.evaluate(() => document.body?.textContent ?? '').catch(() => '');
    if (inhoud.includes(tekst)) return frame;
  }
}

/** Whether `tekst` in the book is on screen: inside the viewport and the book's area. */
export async function inBeeld(page: Page, tekst: string): Promise<boolean> {
  let zichtbaar: boolean | undefined;
  await expect
    .poll(
      async () => {
        zichtbaar = await meetInBeeld(page, tekst);
        return zichtbaar;
      },
      { timeout: 15_000 },
    )
    .not.toBeUndefined();
  return zichtbaar!;
}

async function meetInBeeld(page: Page, tekst: string): Promise<boolean | undefined> {
  const frame = await zoekBoekFrame(page, tekst);
  if (!frame) return undefined;
  const vlak = await page.locator('.boekvlak').boundingBox();
  try {
    const iframe = await (await frame.frameElement()).boundingBox();
    const rect = await tekstvak(frame, tekst);
    if (frame.isDetached()) return undefined;
    if (!iframe || !vlak || !rect) return false;
    const x = iframe.x + rect.x;
    const y = iframe.y + rect.y;
    return (
      x >= vlak.x - 1 &&
      x + rect.width <= vlak.x + vlak.width + 1 &&
      y >= vlak.y - 1 &&
      y + rect.height <= vlak.y + vlak.height + 1
    );
  } catch (fout) {
    // Foliate may replace a section between finding its frame and measuring its contents.
    if (
      frame.isDetached() ||
      (fout instanceof Error && /Frame has been detached/i.test(fout.message))
    )
      return undefined;
    throw fout;
  }
}

function tekstvak(frame: Frame, tekst: string) {
  return frame.evaluate((tekst) => {
    const loper = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t = loper.nextNode(); t; t = loper.nextNode()) {
      const i = (t.nodeValue ?? '').indexOf(tekst);
      if (i === -1) continue;
      const r = document.createRange();
      r.setStart(t, i);
      r.setEnd(t, i + Math.min(tekst.length, 20));
      const { x, y, width, height } = r.getBoundingClientRect();
      return { x, y, width, height };
    }
    return null;
  }, tekst);
}

/**
 * Opens the book (at this device's own position) and pages back until `tekst` is loaded: an
 * earlier test may have left the position further on.
 */
export async function openBoek(page: Page, id: string, tekst: string): Promise<Frame> {
  await page.goto(`/boek/${id}`);
  await expect(page.getByText('Boek laden…')).toBeHidden({ timeout: 15_000 });
  for (let i = 0; i < 20; i++) {
    const frame = await boekFrame(page, tekst, 1_000).catch(() => undefined);
    if (frame) return frame;
    await blader(page, 'vorige', { via: 'foliate' });
  }
  return boekFrame(page, tekst);
}

/** The reader's progress, small in the page's bottom margin (LZ-39). */
export const voortgang = (page: Page): Promise<string | null> =>
  page.locator('.voortgang').textContent();

/**
 * On a phone the bars are put away while reading (LZ-39): a tap in the middle of the page's
 * bottom margin, where no text or mark can catch it, brings them back. Nothing to do when they
 * are in view (always on a wide screen).
 */
export async function toonBalken(page: Page): Promise<void> {
  const lezer = page.locator('.lezer');
  if (!(await lezer.evaluate((el) => el.classList.contains('verstopt')))) return;
  const vlak = (await page.locator('.boekvlak').boundingBox())!;
  await page.mouse.click(vlak.x + vlak.width / 2, vlak.y + vlak.height - 20);
  await expect(lezer).not.toHaveClass(/verstopt/);
}

/**
 * One page on, or back. As Jaap would: the button on a wide screen, a tap at the edge of the
 * page on a phone (in the paginator's outer margin, beside the column, where no mark catches it). `via: 'foliate'` calls the
 * view directly, for helpers that page many times and must not lose a tap to a turn in progress.
 */
export async function blader(
  page: Page,
  richting: 'vorige' | 'volgende',
  { via }: { via?: 'foliate' } = {},
): Promise<void> {
  if (via === 'foliate') {
    await page.evaluate((richting) => {
      const view = document.querySelector('foliate-view') as unknown as {
        goLeft(): Promise<unknown>;
        goRight(): Promise<unknown>;
      };
      return richting === 'vorige' ? view.goLeft() : view.goRight();
    }, richting);
    return;
  }
  const knop = page.getByRole('button', {
    name: richting === 'vorige' ? 'Vorige' : 'Volgende',
    exact: true,
  });
  if (await knop.isVisible()) {
    await knop.click();
    return;
  }
  const vlak = (await page.locator('.boekvlak').boundingBox())!;
  const x = richting === 'vorige' ? vlak.x + 6 : vlak.x + vlak.width - 6;
  await page.mouse.click(x, vlak.y + vlak.height / 2);
}

/**
 * Opens a book at its first page, regardless of the previous test's saved reading position.
 */
export async function openBegin(
  page: Page,
  id = boeken().gewoon,
  zin = 'Het zijn is het zijn',
): Promise<void> {
  await page.goto(`/boek/${id}`);
  await expect(page.getByText('Boek laden…')).toBeHidden({ timeout: 15_000 });
  // The first linear section: fraction 0 can be the fixture's non-linear nav document.
  await page.locator('.boekvlak > foliate-view').evaluate((element) => {
    const view = element as unknown as {
      book: { sections: { linear?: string | null }[] };
      goTo(doel: number): Promise<unknown>;
    };
    return view.goTo(view.book.sections.findIndex((s) => s.linear !== 'no'));
  });
  await expect.poll(() => inBeeld(page, zin)).toBe(true);
}

/** Selects the `nde` occurrence (0-based) of `woorden` in the frame's first matching text node. */
export async function selecteer(frame: Frame, woorden: string, nde = 0): Promise<void> {
  await frame.evaluate(
    ({ woorden, nde }) => {
      const loper = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let teller = 0;
      for (let knoop = loper.nextNode(); knoop; knoop = loper.nextNode()) {
        const tekst = knoop.nodeValue ?? '';
        for (let i = tekst.indexOf(woorden); i !== -1; i = tekst.indexOf(woorden, i + 1)) {
          if (teller++ !== nde) continue;
          const range = document.createRange();
          range.setStart(knoop, i);
          range.setEnd(knoop, i + woorden.length);
          const sel = document.getSelection()!;
          sel.removeAllRanges();
          sel.addRange(range);
          return;
        }
      }
      throw new Error(`niet gevonden: ${woorden}`);
    },
    { woorden, nde },
  );
}

/**
 * The ui-action-layout gate for every button or link with class `knop` inside `groep`: whole
 * label visible (no clipping), no word broken in the middle, a target of at least 44 × 44 px,
 * inside the viewport; and the page itself has no horizontal overflow.
 */
export async function controleerActies(page: Page, groep: string): Promise<void> {
  const problemen = await page.evaluate((groep) => {
    const uit: string[] = [];
    const breedte = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > breedte + 1) {
      // Name the culprits: the innermost elements that stick out on the right.
      const steektUit = (el: Element) => el.getBoundingClientRect().right > breedte + 1;
      const buiten = Array.from(document.body.querySelectorAll('*'))
        .filter((el) => steektUit(el) && !Array.from(el.children).some(steektUit))
        .slice(0, 3)
        .map(
          (el) =>
            `${el.localName}.${el.getAttribute('class') ?? ''} "${(el.textContent ?? '').trim().slice(0, 30)}" tot ${Math.round(el.getBoundingClientRect().right)}`,
        );
      uit.push(
        `pagina loopt horizontaal over: ${document.documentElement.scrollWidth} > ${breedte} (${buiten.join('; ')})`,
      );
    }
    // A button that is not rendered at this width (display: none) is not part of the group.
    const knoppen = Array.from(document.querySelectorAll<HTMLElement>(`${groep} .knop`)).filter(
      (knop) => knop.getClientRects().length > 0,
    );
    if (!knoppen.length) uit.push(`geen knoppen in ${groep}`);
    for (const knop of knoppen) {
      const naam = (knop.textContent ?? '').trim();
      const r = knop.getBoundingClientRect();
      if (r.width < 44 || r.height < 44) uit.push(`${naam}: tikvlak ${r.width}×${r.height}`);
      if (r.left < -0.5 || r.right > breedte + 0.5) uit.push(`${naam}: buiten beeld`);
      if (knop.scrollWidth > knop.clientWidth + 1) uit.push(`${naam}: label afgeknipt`);
      // Every word on one line: a word with more than one line box was broken inside.
      const loper = document.createTreeWalker(knop, NodeFilter.SHOW_TEXT);
      for (let t = loper.nextNode(); t; t = loper.nextNode()) {
        const tekst = t.nodeValue ?? '';
        for (const m of tekst.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(t, m.index);
          range.setEnd(t, m.index + m[0].length);
          const regels = new Set(Array.from(range.getClientRects()).map((x) => Math.round(x.top)));
          if (regels.size > 1) uit.push(`${naam}: woord "${m[0]}" gebroken`);
        }
      }
    }
    return uit;
  }, groep);
  expect(problemen, `actiegroep ${groep}`).toEqual([]);
}
