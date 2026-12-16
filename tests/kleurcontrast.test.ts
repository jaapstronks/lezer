// LZ-48: the edge of a text field is a control boundary (WCAG 1.4.11), so it needs 3:1 against
// the panel (surface), the page (bg) and its own fill in every colour scheme. Before LZ-48 fields
// used --color-line, about 1.35:1, and in the dark scheme the message field vanished into the
// panel. Reads the tokens straight from src/app.css, so a changed colour fails here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

type Tokens = Record<string, string>;

const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');

/** The custom properties of one block: `@theme` (licht) or `:root[data-thema='…']`. */
function tokens(kop: string): Tokens {
  const begin = css.indexOf(kop);
  assert.notEqual(begin, -1, `${kop} staat niet in app.css`);
  const blok = css.slice(css.indexOf('{', begin) + 1, css.indexOf('}', begin));
  return Object.fromEntries(
    [...blok.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1]!, m[2]!]),
  );
}

const licht = tokens('@theme');
const schema: Record<string, Tokens> = {
  licht,
  sepia: { ...licht, ...tokens(":root[data-thema='sepia']") },
  donker: { ...licht, ...tokens(":root[data-thema='donker']") },
};

/** A token of a scheme; a missing one fails the test instead of comparing against nothing. */
function kleur(t: Tokens, naam: string): string {
  const waarde = t[naam];
  assert.ok(waarde, `--color-${naam} ontbreekt`);
  return waarde;
}

function kanaal(hex: string, i: number): number {
  const v = parseInt(hex.slice(i, i + 2), 16) / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

const luminantie = (hex: string) =>
  0.2126 * kanaal(hex, 1) + 0.7152 * kanaal(hex, 3) + 0.0722 * kanaal(hex, 5);

function contrast(a: string, b: string): number {
  const [x, y] = [luminantie(a), luminantie(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

for (const [naam, t] of Object.entries(schema)) {
  test(`${naam}: a field's edge stands out 3:1 from panel, page and its own fill`, () => {
    for (const achter of ['surface', 'bg', 'veld']) {
      const verhouding = contrast(kleur(t, 'veld-rand'), kleur(t, achter));
      assert.ok(verhouding >= 3, `veld-rand tegen ${achter}: ${verhouding.toFixed(2)}:1`);
    }
  });

  test(`${naam}: text in a field reads 4.5:1`, () => {
    assert.ok(contrast(kleur(t, 'ink'), kleur(t, 'veld')) >= 4.5);
  });
}
