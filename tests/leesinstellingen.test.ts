// LZ-20: the reading settings read back from localStorage field by field, step through the
// sizes, and turn into the CSS foliate puts into every section.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  BALK,
  boekCss,
  GROOTTES,
  KLEURSTELLINGEN,
  leesUit,
  STANDAARD,
  stap,
} from '../src/lib/lezer/leesinstellingen.ts';

test('leesUit: niets, kapot of geen object geeft de standaard', () => {
  assert.deepEqual(leesUit(null), STANDAARD);
  assert.deepEqual(leesUit(''), STANDAARD);
  assert.deepEqual(leesUit('{kapot'), STANDAARD);
  assert.deepEqual(leesUit('[1,2]'), STANDAARD);
  assert.deepEqual(leesUit('"donker"'), STANDAARD);
});

test('leesUit: geldige velden blijven, onbekende vallen per veld terug', () => {
  const uit = leesUit(
    JSON.stringify({
      letter: 'literata',
      grootte: 135,
      regelafstand: 'ruim',
      marges: 'onzin',
      kleur: 'donker',
      extra: true,
    }),
  );
  assert.deepEqual(uit, {
    letter: 'literata',
    grootte: 135,
    regelafstand: 'ruim',
    marges: 'normaal',
    kleur: 'donker',
  });
  // A size that is not on the list (an old or hand-edited value) is not honoured.
  assert.equal(leesUit(JSON.stringify({ grootte: 133 })).grootte, 100);
  assert.equal(leesUit(JSON.stringify({ letter: 'toString' })).letter, 'boek');
});

test('stap: door de lijst, aan de randen blijft hij staan', () => {
  assert.equal(stap(100, 1), 110);
  assert.equal(stap(100, -1), 90);
  assert.equal(stap(GROOTTES[0], -1), GROOTTES[0]);
  assert.equal(stap(GROOTTES.at(-1)!, 1), GROOTTES.at(-1));
  assert.equal(stap(133, 1), 110);
});

test('boekCss: zoals het boek en licht laat letter en kleuren van het boek staan', () => {
  const css = boekCss(STANDAARD, '@font-face { font-family: X; }');
  assert.match(css, /font-size: 100% !important/);
  assert.match(css, /line-height: 1\.5 !important/);
  assert.match(css, /color-scheme: light/);
  assert.doesNotMatch(css, /font-family/);
  assert.doesNotMatch(css, /@font-face/);
  assert.doesNotMatch(css, /background/);
});

test('boekCss: letter, grootte en donker', () => {
  const css = boekCss(
    { letter: 'atkinson', grootte: 150, regelafstand: 'krap', marges: 'ruim', kleur: 'donker' },
    '@font-face { font-family: X; }',
  );
  assert.match(css, /^@font-face/);
  assert.match(css, /font-size: 150% !important/);
  assert.match(css, /line-height: 1\.3 !important/);
  assert.match(css, /font-family: 'Lezer Atkinson'/);
  // Code keeps its own letter.
  assert.match(css, /:not\(code, kbd, pre/);
  assert.match(css, /color-scheme: dark/);
  assert.match(css, /background: #1b1a18 !important/);
});

// LZ-29: the browser bar has the colour of the app's background in every scheme, and the three
// copies of those values (app.css, BALK, static/thema.js) do not drift apart.
test('BALK: zelfde kleuren als --color-bg in app.css en in static/thema.js', () => {
  const css = readFileSync('src/app.css', 'utf8');
  const kleurVan = (selector: string) => {
    const blok = css.slice(css.indexOf(`${selector} {`));
    return /--color-bg:\s*(#[0-9a-f]{6});/i.exec(blok.slice(0, blok.indexOf('}')))?.[1];
  };
  assert.equal(BALK.licht, kleurVan('@theme'));
  assert.equal(BALK.sepia, kleurVan(":root[data-thema='sepia']"));
  assert.equal(BALK.donker, kleurVan(":root[data-thema='donker']"));

  const thema = readFileSync('static/thema.js', 'utf8');
  for (const kleur of KLEURSTELLINGEN)
    assert.match(thema, new RegExp(`${kleur}: '${BALK[kleur]}'`));
  assert.match(
    readFileSync('src/app.html', 'utf8'),
    new RegExp(`theme-color" content="${BALK.licht}"`),
  );
});
