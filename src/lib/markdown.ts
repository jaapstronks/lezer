// Markdown in the thread (LZ-21): a small subset of CommonMark parsed into plain data, which
// Markdown.svelte turns into DOM nodes through ordinary Svelte text interpolation. There is no
// HTML string anywhere on the way, so nothing an agent writes can become markup: raw HTML stays
// text, a link only exists for an http(s) URL, and an image is shown as its alt text (nothing
// loads). Agent text can be steered by the book (CLAUDE.md decision 5); this is that boundary.
//
// The subset: paragraphs (a single newline is a line break, as in a chat), emphasis and strong
// emphasis (`*`/`_`, CommonMark's delimiter rules), block quotes, bullet and numbered lists,
// inline code, fenced code blocks, links (`[text](url)`, `<url>` and a bare http(s) URL) and
// `#` headings, shown as a bold paragraph. Anything else stays the text it was.
//
// Hostile input must not cost much either: nesting stops at MAX_DIEPTE (blocks, links and
// emphasis alike, so the renderer's recursion and the DOM stay shallow) and every forward search
// is bounded or remembered, so a 20,000-character message parses in about linear time.

import { isDashDocument } from './links.ts';

export type Inline =
  | { soort: 'tekst'; tekst: string }
  | { soort: 'breuk' }
  | { soort: 'code'; tekst: string }
  | { soort: 'nadruk' | 'sterk'; inhoud: Inline[] }
  | {
      soort: 'link';
      href: string;
      /** Where the link goes, from the URL and never from its text (LZ-30); null when the text
       *  itself already starts with that address, as a bare or `<url>` link does. */
      host: string | null;
      inhoud: Inline[];
    };

export type Blok =
  | { soort: 'alinea' | 'kop'; inhoud: Inline[] }
  | { soort: 'citaat'; blokken: Blok[] }
  | { soort: 'lijst'; geordend: boolean; start: number; items: Blok[][] }
  | { soort: 'codeblok'; tekst: string };

/** Quotes and lists inside each other, links or emphasis inside link text, and emphasis inside
 *  emphasis: each is cut off at this depth. */
export const MAX_DIEPTE = 8;
/** How far a `[` looks for its `](url)`; a label or URL longer than this stays text. */
const MAX_LABEL = 1_000;
const MAX_URL = 2_048;

/** The URL a link may point to: absolute http(s) only, normalised by the URL parser. */
export function veiligeLink(ruw: string): string | null {
  let url: URL;
  try {
    url = new URL(ruw.trim());
  } catch {
    return null;
  }
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
}

/** A link node. Its text comes from the agent, and agent text can be steered by the book
 *  (CLAUDE.md decision 5): `[the official source](https://elsewhere.example)` promises what the
 *  URL does not keep. So the reader sees the URL's own host next to the text (LZ-30), unless the
 *  text already opens with exactly that scheme and host. URL.host is punycode for an
 *  internationalised name, which keeps look-alike characters from passing for the real host.
 *  A Dash document is named "Dash", decided from the URL alone (LZ-44). */
function link(href: string, inhoud: Inline[]): Inline {
  const url = new URL(href);
  const adres = `${url.protocol}//${url.host}`;
  const tekst = tekstVan(inhoud).trim().toLowerCase();
  const zelfde = tekst.startsWith(adres) && /^(?:$|[/?#])/.test(tekst.slice(adres.length));
  // A Dash document is named by what it is, not by the long address of the server (LZ-44).
  const host = isDashDocument(url) ? 'Dash' : url.host;
  return { soort: 'link', href, host: zelfde ? null : host, inhoud };
}

export function markdown(bron: string): Blok[] {
  return blokken(bron.replace(/\r\n?/g, '\n').split('\n'), 0);
}

// ---------------------------------------------------------------------------------------------
// Blocks

const leeg = (r: string) => /^\s*$/.test(r);
const HEK = /^ {0,3}(`{3,}|~{3,})/;
const CITAAT = /^ {0,3}>/;
const KOP = /^ {0,3}#{1,6}(?:[ \t]+|$)/;
const ITEM = /^( {0,3})(?:([-*+])|(\d{1,9})([.)]))(?:([ \t]+)(.*)|$)/;

interface Item {
  /** `-`, `*`, `+`, `.` or `)`: a list continues while the marker stays the same. */
  teken: string;
  geordend: boolean;
  nummer: number;
  /** Columns before the item's text; deeper lines belong to the item. */
  breedte: number;
  eerste: string;
}

function item(regel: string): Item | null {
  const m = ITEM.exec(regel);
  if (!m) return null;
  const [, insprong, kogel, nummer, punt, ruimte = ' ', rest = ''] = m;
  const marker = (kogel ?? `${nummer}${punt}`).length;
  // Five spaces or more after the marker: the text starts one space in (CommonMark).
  const spaties = ruimte.length > 4 ? 1 : ruimte.length;
  return {
    teken: kogel ?? punt!,
    geordend: !kogel,
    nummer: nummer ? Number(nummer) : 1,
    breedte: insprong!.length + marker + spaties,
    eerste: ruimte.length > 4 ? ruimte.slice(1) + rest : rest,
  };
}

const insprong = (r: string) => /^ */.exec(r.replace(/\t/g, '    '))![0].length;
const ontspring = (r: string, n: number) =>
  r.replace(/\t/g, '    ').slice(Math.min(n, insprong(r)));

function begintBlok(regel: string, diepte: number): boolean {
  if (HEK.test(regel) || KOP.test(regel)) return true;
  return diepte < MAX_DIEPTE && (CITAAT.test(regel) || item(regel) !== null);
}

function blokken(regels: string[], diepte: number): Blok[] {
  const uit: Blok[] = [];
  let i = 0;
  while (i < regels.length) {
    const regel = regels[i]!;
    if (leeg(regel)) {
      i++;
      continue;
    }

    const hek = HEK.exec(regel);
    if (hek) {
      const teken = hek[1]![0]!;
      const sluit = new RegExp(`^ {0,3}\\${teken}{${hek[1]!.length},}\\s*$`);
      const code: string[] = [];
      for (i++; i < regels.length && !sluit.test(regels[i]!); i++) code.push(regels[i]!);
      i++; // the closing fence, or past the end: an unclosed block runs to the end
      uit.push({ soort: 'codeblok', tekst: code.join('\n') });
      continue;
    }

    if (KOP.test(regel)) {
      const tekst = regel.replace(KOP, '').replace(/[ \t]+#+[ \t]*$|^#+[ \t]*$/, '');
      uit.push({ soort: 'kop', inhoud: inline(tekst.trim(), 0) });
      i++;
      continue;
    }

    if (diepte < MAX_DIEPTE && CITAAT.test(regel)) {
      const binnen: string[] = [];
      for (; i < regels.length && CITAAT.test(regels[i]!); i++)
        binnen.push(regels[i]!.replace(/^ {0,3}> ?/, ''));
      uit.push({ soort: 'citaat', blokken: blokken(binnen, diepte + 1) });
      continue;
    }

    const eerste = diepte < MAX_DIEPTE ? item(regel) : null;
    if (eerste) {
      const items: string[][] = [];
      let huidig = eerste;
      while (true) {
        const inhoud = [huidig.eerste];
        for (i++; i < regels.length; i++) {
          const r = regels[i]!;
          if (leeg(r)) {
            inhoud.push('');
            continue;
          }
          const diep = insprong(r);
          // Indented under the item (two spaces is enough, as agents often write): its own.
          if (diep >= Math.min(huidig.breedte, 2)) {
            inhoud.push(ontspring(r, huidig.breedte));
            continue;
          }
          // An unindented line right after text is a lazy continuation of that paragraph.
          if (!leeg(inhoud.at(-1)!) && !begintBlok(r, diepte)) {
            inhoud.push(r);
            continue;
          }
          break;
        }
        while (inhoud.length && leeg(inhoud.at(-1)!)) inhoud.pop();
        items.push(inhoud);
        const volgende = i < regels.length ? item(regels[i]!) : null;
        if (!volgende || volgende.teken !== eerste.teken) break;
        huidig = volgende;
      }
      uit.push({
        soort: 'lijst',
        geordend: eerste.geordend,
        start: eerste.nummer,
        items: items.map((r) => blokken(r, diepte + 1)),
      });
      continue;
    }

    const alinea: string[] = [regel.trim()];
    for (i++; i < regels.length && !leeg(regels[i]!) && !begintBlok(regels[i]!, diepte); i++)
      alinea.push(regels[i]!.trim());
    uit.push({ soort: 'alinea', inhoud: inline(alinea.join('\n'), 0) });
  }
  return uit;
}

// ---------------------------------------------------------------------------------------------
// Inlines

interface Scheiding {
  soort: 'scheiding';
  teken: '*' | '_';
  aantal: number;
  oorspronkelijk: number;
  open: boolean;
  sluit: boolean;
}
type Knoop = Inline | Scheiding;

const ESCAPEBAAR = /[!-/:-@[-`{-~]/;
const WIT = /\s/u;
const LEESTEKEN = /[\p{P}\p{S}]/u;
const ALFANUM = /[\p{L}\p{N}]/u;
const KALE_URL = /^https?:\/\/[^\s<>]+/i;

function inline(tekst: string, diepte: number, inLink = false): Inline[] {
  const knopen: Knoop[] = [];
  let buffer = '';
  const tekstUit = () => {
    if (buffer) knopen.push({ soort: 'tekst', tekst: buffer });
    buffer = '';
  };
  // Backtick runs per length that found no closing run from some position on: a later run of
  // the same length cannot find one either (keeps a text full of backticks linear).
  const geenSluiter = new Map<number, number>();

  let i = 0;
  while (i < tekst.length) {
    const c = tekst[i]!;

    if (c === '\\' && i + 1 < tekst.length && ESCAPEBAAR.test(tekst[i + 1]!)) {
      buffer += tekst[i + 1];
      i += 2;
      continue;
    }

    if (c === '\n') {
      // A loop, not /[ \t]+$/: that is quadratic on a long run of spaces before other text.
      let eind = buffer.length;
      while (buffer[eind - 1] === ' ' || buffer[eind - 1] === '\t') eind--;
      buffer = buffer.slice(0, eind);
      tekstUit();
      knopen.push({ soort: 'breuk' });
      i++;
      while (tekst[i] === ' ' || tekst[i] === '\t') i++;
      continue;
    }

    if (c === '`') {
      let n = 1;
      while (tekst[i + n] === '`') n++;
      const vanaf = i + n;
      let sluit = -1;
      if (vanaf < (geenSluiter.get(n) ?? Infinity)) {
        for (let j = vanaf; j < tekst.length;) {
          if (tekst[j] !== '`') {
            j++;
            continue;
          }
          let m = 1;
          while (tekst[j + m] === '`') m++;
          if (m === n) {
            sluit = j;
            break;
          }
          j += m;
        }
        if (sluit < 0) geenSluiter.set(n, vanaf);
      }
      if (sluit < 0) {
        buffer += '`'.repeat(n);
        i = vanaf;
        continue;
      }
      let code = tekst.slice(vanaf, sluit).replace(/\n/g, ' ');
      if (/^ .*[^ ].* $/s.test(code)) code = code.slice(1, -1);
      tekstUit();
      knopen.push({ soort: 'code', tekst: code });
      i = sluit + n;
      continue;
    }

    // ![alt](url): an image never loads; its alt text is what is left of it.
    if (c === '!' && tekst[i + 1] === '[' && diepte < MAX_DIEPTE) {
      const l = linkOp(tekst, i + 1);
      if (l) {
        tekstUit();
        knopen.push(...platteTekst(inline(l.label, diepte + 1, true)));
        i = l.eind;
        continue;
      }
    }

    if (c === '[' && !inLink && diepte < MAX_DIEPTE) {
      const l = linkOp(tekst, i);
      if (l) {
        tekstUit();
        const inhoud = inline(l.label, diepte + 1, true);
        const href = veiligeLink(l.url);
        // Anything but http(s) (javascript:, data:, a relative path): only the text remains.
        if (href) knopen.push(link(href, inhoud));
        else knopen.push(...inhoud);
        i = l.eind;
        continue;
      }
    }

    if (c === '<' && !inLink) {
      const m = /^<(https?:\/\/[^\s<>]*)>/i.exec(tekst.slice(i, i + MAX_URL + 2));
      const href = m && veiligeLink(m[1]!);
      if (m && href) {
        tekstUit();
        knopen.push(link(href, [{ soort: 'tekst', tekst: m[1]! }]));
        i += m[0].length;
        continue;
      }
    }

    if (
      (c === 'h' || c === 'H') &&
      !inLink &&
      !ALFANUM.test(tekst[i - 1] ?? ' ') &&
      /^https?:\/\//i.test(tekst.slice(i, i + 8))
    ) {
      const m = KALE_URL.exec(tekst.slice(i, i + MAX_URL));
      if (m) {
        let url = m[0].replace(/[.,:;!?'"*_]+$/, '');
        if (url.endsWith(')') && !url.includes('(')) url = url.slice(0, -1);
        const href = veiligeLink(url);
        if (href) {
          tekstUit();
          knopen.push(link(href, [{ soort: 'tekst', tekst: url }]));
          i += url.length;
          continue;
        }
      }
    }

    if (c === '*' || c === '_') {
      let n = 1;
      while (tekst[i + n] === c) n++;
      const voor = tekst[i - 1] ?? ' ';
      const na = tekst[i + n] ?? ' ';
      const links =
        !WIT.test(na) && (!LEESTEKEN.test(na) || WIT.test(voor) || LEESTEKEN.test(voor));
      const rechts =
        !WIT.test(voor) && (!LEESTEKEN.test(voor) || WIT.test(na) || LEESTEKEN.test(na));
      tekstUit();
      knopen.push({
        soort: 'scheiding',
        teken: c,
        aantal: n,
        oorspronkelijk: n,
        open: c === '*' ? links : links && (!rechts || LEESTEKEN.test(voor)),
        sluit: c === '*' ? rechts : rechts && (!links || LEESTEKEN.test(na)),
      });
      i += n;
      continue;
    }

    buffer += c;
    i++;
  }
  tekstUit();
  return begrens(samenvoegen(nadruk(knopen)), MAX_DIEPTE);
}

/** `[label](url)` from `[` at `start`; the label may hold balanced brackets. */
function linkOp(tekst: string, start: number): { label: string; url: string; eind: number } | null {
  let diep = 0;
  let sluit = -1;
  const grens = Math.min(tekst.length, start + MAX_LABEL);
  for (let j = start; j < grens; j++) {
    const c = tekst[j];
    if (c === '\\') j++;
    else if (c === '[') diep++;
    else if (c === ']' && --diep === 0) {
      sluit = j;
      break;
    }
  }
  if (sluit < 0 || tekst[sluit + 1] !== '(') return null;
  const m =
    /^\(\s*(<[^<>\n]*>|(?:[^\s()<>]|\([^\s()<>]*\))*)(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/.exec(
      tekst.slice(sluit + 1, sluit + 1 + MAX_URL + 2),
    );
  if (!m) return null;
  const url = m[1]!.startsWith('<') ? m[1]!.slice(1, -1) : m[1]!;
  return { label: tekst.slice(start + 1, sluit), url, eind: sluit + 1 + m[0].length };
}

/** CommonMark's "process emphasis": each closer takes the nearest fitting opener before it. */
function nadruk(knopen: Knoop[]): Knoop[] {
  const stapel = knopen.filter((k): k is Scheiding => k.soort === 'scheiding');
  for (let c = 0; c < stapel.length; c++) {
    const sluiter = stapel[c]!;
    if (!sluiter.sluit) continue;
    while (sluiter.aantal > 0) {
      let o = c - 1;
      for (; o >= 0; o--) {
        const op = stapel[o]!;
        if (op.teken !== sluiter.teken || !op.open || op.aantal === 0) continue;
        const regelVanDrie =
          (op.sluit || sluiter.open) &&
          (op.oorspronkelijk + sluiter.oorspronkelijk) % 3 === 0 &&
          !(op.oorspronkelijk % 3 === 0 && sluiter.oorspronkelijk % 3 === 0);
        if (!regelVanDrie) break;
      }
      if (o < 0) break;
      const opener = stapel[o]!;
      const n = opener.aantal >= 2 && sluiter.aantal >= 2 ? 2 : 1;
      const van = knopen.indexOf(opener);
      const tot = knopen.indexOf(sluiter);
      const binnen = knopen.slice(van + 1, tot).map(alsTekst);
      for (let k = o + 1; k < c; k++) stapel[k]!.aantal = 0;
      opener.aantal -= n;
      sluiter.aantal -= n;
      knopen.splice(van + 1, tot - van - 1, {
        soort: n === 2 ? 'sterk' : 'nadruk',
        inhoud: samenvoegen(binnen),
      });
    }
  }
  return knopen.map(alsTekst);
}

const alsTekst = (k: Knoop): Inline =>
  k.soort === 'scheiding' ? { soort: 'tekst', tekst: k.teken.repeat(k.aantal) } : k;

function samenvoegen(knopen: Knoop[]): Inline[] {
  const uit: Inline[] = [];
  for (const k of knopen.map(alsTekst)) {
    const vorige = uit.at(-1);
    if (k.soort === 'tekst' && !k.tekst) continue;
    if (k.soort === 'tekst' && vorige?.soort === 'tekst') vorige.tekst += k.tekst;
    else uit.push(k.soort === 'tekst' ? { ...k } : k);
  }
  return uit;
}

/**
 * Emphasis nests as deep as the delimiters in the text go (`*a *a *a … a* a* a*`): thousands of
 * levels in one message, which overflowed the stack of the recursive renderer in WebKit. Past
 * `ruimte` levels only the text remains, without its form.
 */
function begrens(inhoud: Inline[], ruimte: number): Inline[] {
  return samenvoegen(
    inhoud.map((k): Inline => {
      if (!('inhoud' in k)) return k;
      if (ruimte === 0) return { soort: 'tekst', tekst: tekstVan(k.inhoud) };
      return { ...k, inhoud: begrens(k.inhoud, ruimte - 1) };
    }),
  );
}

/** The text of inlines without their form; a loop, since the tree may still be deep here. */
function tekstVan(inhoud: Inline[]): string {
  let uit = '';
  const stapel = inhoud.toReversed();
  while (stapel.length) {
    const k = stapel.pop()!;
    if (k.soort === 'tekst' || k.soort === 'code') uit += k.tekst;
    else if (k.soort === 'breuk') uit += ' ';
    else for (let n = k.inhoud.length - 1; n >= 0; n--) stapel.push(k.inhoud[n]!);
  }
  return uit;
}

/** For an image's alt text. */
function platteTekst(inhoud: Inline[]): Inline[] {
  const alles = tekstVan(inhoud);
  return alles ? [{ soort: 'tekst', tekst: alles }] : [];
}
