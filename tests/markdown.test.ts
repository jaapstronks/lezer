// LZ-21: Markdown in the thread. markdown.ts turns a message into plain data that
// Markdown.svelte renders with text interpolation only; these tests pin the subset and, above
// all, that hostile text (raw HTML, javascript: links, images) stays text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markdown, MAX_DIEPTE, veiligeLink, type Blok, type Inline } from '../src/lib/markdown.ts';

const t = (tekst: string): Inline => ({ soort: 'tekst', tekst });
const alinea = (...inhoud: Inline[]): Blok => ({ soort: 'alinea', inhoud });
const em = (...inhoud: Inline[]): Inline => ({ soort: 'nadruk', inhoud });
const sterk = (...inhoud: Inline[]): Inline => ({ soort: 'sterk', inhoud });

/** Every node in the tree, to check what can and cannot occur anywhere. */
function knopen(blokken: Blok[]): (Blok | Inline)[] {
  const uit: (Blok | Inline)[] = [];
  const inl = (k: Inline) => {
    uit.push(k);
    if ('inhoud' in k) k.inhoud.forEach(inl);
  };
  const blk = (b: Blok) => {
    uit.push(b);
    if (b.soort === 'alinea' || b.soort === 'kop') b.inhoud.forEach(inl);
    else if (b.soort === 'citaat') b.blokken.forEach(blk);
    else if (b.soort === 'lijst') b.items.flat().forEach(blk);
  };
  blokken.forEach(blk);
  return uit;
}
const links = (b: Blok[]) =>
  knopen(b).flatMap((k) => (k.soort === 'link' ? [(k as { href: string }).href] : []));
/** All visible text, the way the DOM would show it. */
const tekst = (b: Blok[]) =>
  knopen(b)
    .map((k) =>
      k.soort === 'tekst' || k.soort === 'code' || k.soort === 'codeblok' ? k.tekst : '',
    )
    .join('');

test('the example from the test round: bold, italic and a quote', () => {
  const uit = markdown('Dit is **vet** en *cursief*.\n\n> Een citaat uit het boek.');
  assert.deepEqual(uit, [
    alinea(t('Dit is '), sterk(t('vet')), t(' en '), em(t('cursief')), t('.')),
    { soort: 'citaat', blokken: [alinea(t('Een citaat uit het boek.'))] },
  ]);
});

test('paragraphs, and a single newline is a line break', () => {
  assert.deepEqual(markdown('een\ntwee\n\ndrie'), [
    alinea(t('een'), { soort: 'breuk' }, t('twee')),
    alinea(t('drie')),
  ]);
});

test('emphasis follows the CommonMark delimiter rules', () => {
  assert.deepEqual(markdown('***beide***')[0], alinea(em(sterk(t('beide')))));
  assert.deepEqual(markdown('*a **b** c*')[0], alinea(em(t('a '), sterk(t('b')), t(' c'))));
  assert.deepEqual(
    markdown('__vet__ en _schuin_')[0],
    alinea(sterk(t('vet')), t(' en '), em(t('schuin'))),
  );
  // Underscores inside a word are not emphasis; a lone star is just a star.
  assert.deepEqual(markdown('snake_case_naam')[0], alinea(t('snake_case_naam')));
  assert.deepEqual(markdown('2 * 3 = 6')[0], alinea(t('2 * 3 = 6')));
  assert.deepEqual(markdown('**niet dicht')[0], alinea(t('**niet dicht')));
});

test('inline code keeps its content literally, also stars and HTML', () => {
  assert.deepEqual(
    markdown('zie `<b>*x*</b>` hier')[0],
    alinea(t('zie '), { soort: 'code', tekst: '<b>*x*</b>' }, t(' hier')),
  );
  assert.deepEqual(markdown('`` a`b ``')[0], alinea({ soort: 'code', tekst: 'a`b' }));
  assert.deepEqual(markdown('`open')[0], alinea(t('`open')));
});

test('fenced code blocks, with HTML in them as text', () => {
  assert.deepEqual(markdown('```html\n<script>alert(1)</script>\n```\nna'), [
    { soort: 'codeblok', tekst: '<script>alert(1)</script>' },
    alinea(t('na')),
  ]);
});

test('lists: bullets, numbers with their start, nesting and lazy lines', () => {
  assert.deepEqual(markdown('- een\n- *twee*\n\nna'), [
    {
      soort: 'lijst',
      geordend: false,
      start: 1,
      items: [[alinea(t('een'))], [alinea(em(t('twee')))]],
    },
    alinea(t('na')),
  ]);
  const genummerd = markdown('3. drie\n4. vier\n   - binnen\n  - ook binnen');
  assert.equal(genummerd.length, 1);
  const lijst = genummerd[0] as Extract<Blok, { soort: 'lijst' }>;
  assert.equal(lijst.geordend, true);
  assert.equal(lijst.start, 3);
  assert.equal(lijst.items.length, 2);
  assert.deepEqual(lijst.items[1]![1], {
    soort: 'lijst',
    geordend: false,
    start: 1,
    items: [[alinea(t('binnen'))], [alinea(t('ook binnen'))]],
  });
  assert.deepEqual(markdown('- een\nlui verder')[0], {
    soort: 'lijst',
    geordend: false,
    start: 1,
    items: [[alinea(t('een'), { soort: 'breuk' }, t('lui verder'))]],
  });
  // A different marker starts a new list.
  assert.equal(markdown('- a\n+ b').length, 2);
});

test('a heading becomes a bold paragraph; a hashtag stays text', () => {
  assert.deepEqual(markdown('## Kop ##'), [{ soort: 'kop', inhoud: [t('Kop')] }]);
  assert.deepEqual(markdown('#hashtag'), [alinea(t('#hashtag'))]);
});

test('links: http(s) only, normalised; everything else keeps only its text', () => {
  assert.deepEqual(
    markdown('[het *boek*](https://example.org/a_(b))')[0],
    alinea({
      soort: 'link',
      href: 'https://example.org/a_(b)',
      host: 'example.org',
      inhoud: [t('het '), em(t('boek'))],
    }),
  );
  assert.deepEqual(links(markdown('<https://example.org/x>')), ['https://example.org/x']);
  assert.deepEqual(links(markdown('zie https://example.org/pad, en verder.')), [
    'https://example.org/pad',
  ]);
  for (const kwaad of [
    '[klik](javascript:alert(1))',
    '[klik](JaVaScRiPt:alert(1))',
    '[klik](  javascript:alert(1) )',
    '[klik](java\tscript:alert(1))',
    '[klik](data:text/html,<script>alert(1)</script>)',
    '[klik](vbscript:msgbox)',
    '[klik](/relatief)',
    '[klik](//example.org)',
    '[klik](file:///etc/passwd)',
    '<javascript:alert(1)>',
  ]) {
    const uit = markdown(kwaad);
    assert.deepEqual(links(uit), [], kwaad);
  }
  assert.deepEqual(markdown('[klik](javascript:alert(1))')[0], alinea(t('klik')));
  assert.equal(veiligeLink('https://example.org'), 'https://example.org/');
  assert.equal(veiligeLink(' javascript:alert(1)'), null);
});

test('a link shows the host of its URL, never one from its text (LZ-30)', () => {
  const host = (bron: string) =>
    knopen(markdown(bron)).flatMap((k) => (k.soort === 'link' ? [k.host] : []));
  assert.deepEqual(host('[tekst](https://a.example/pad)'), ['a.example']);
  // The text names another host; the URL decides.
  assert.deepEqual(host('[https://b.example/](https://a.example/pad)'), ['a.example']);
  assert.deepEqual(host('[de bron op b.example](https://a.example)'), ['a.example']);
  assert.deepEqual(host('[https://a.example.b.example](https://a.example)'), ['a.example']);
  // A port belongs to the destination; an internationalised name shows as punycode.
  assert.deepEqual(host('[x](http://a.example:8080/)'), ['a.example:8080']);
  assert.deepEqual(host('[x](https://bücher.example/)'), ['xn--bcher-kva.example']);
  // Userinfo can make a bare URL read as another host; the real one is shown.
  assert.deepEqual(host('https://b.example@a.example/pad'), ['a.example']);
  // Text that already starts with the scheme and host does not repeat it.
  assert.deepEqual(host('<https://a.example/x>'), [null]);
  assert.deepEqual(host('zie https://a.example/pad, en verder.'), [null]);
  assert.deepEqual(host('[HTTPS://A.example](https://a.example/)'), [null]);
  assert.deepEqual(host('[https://a.example/x](https://a.example/y)'), [null]);
  assert.deepEqual(host('[http://a.example](https://a.example/)'), ['a.example']);
});

test('raw HTML is text, never an element', () => {
  const kwaad = [
    '<script>alert(1)</script>',
    '<img src=x onerror="alert(1)">',
    '<a href="javascript:alert(1)">klik</a>',
    '<iframe src="https://example.org"></iframe>',
    '<style>body{display:none}</style>',
    '**<b onmouseover=alert(1)>vet</b>**',
  ].join('\n\n');
  const uit = markdown(kwaad);
  const soorten = new Set(knopen(uit).map((k) => k.soort));
  for (const s of soorten) assert.ok(['alinea', 'tekst', 'sterk', 'link'].includes(s), s);
  assert.ok(tekst(uit).includes('<script>alert(1)</script>'));
  assert.ok(tekst(uit).includes('<img src=x onerror="alert(1)">'));
  // The iframe's https URL is a plain link in the text; the javascript: one is not.
  assert.deepEqual(links(uit), ['https://example.org/']);
});

test('an image never becomes an image or a link: only its alt text remains', () => {
  assert.deepEqual(
    markdown('![een *plaatje*](https://example.org/p.png)')[0],
    alinea(t('een plaatje')),
  );
  assert.deepEqual(markdown('![](https://example.org/p.png)'), [{ soort: 'alinea', inhoud: [] }]);
  assert.deepEqual(links(markdown('[![x](https://a.example/p.png)](javascript:1)')), []);
});

test('escapes make Markdown characters literal', () => {
  assert.deepEqual(
    markdown('\\*geen nadruk\\* en \\[geen](link)')[0],
    alinea(t('*geen nadruk* en [geen](link)')),
  );
});

test('deep nesting stops at MAX_DIEPTE and stays text', () => {
  const diep = markdown('>'.repeat(200) + ' bodem');
  let niveaus = 0;
  let b: Blok | undefined = diep[0];
  while (b?.soort === 'citaat') {
    niveaus++;
    b = b.blokken[0];
  }
  assert.equal(niveaus, MAX_DIEPTE);
  assert.ok(tekst(diep).endsWith('bodem'));
  assert.doesNotThrow(() => markdown('- '.repeat(5_000) + 'x'));
  assert.doesNotThrow(() =>
    markdown('['.repeat(5_000) + ']'.repeat(5_000) + '(https://a.example)'),
  );
});

test('emphasis inside emphasis stops at MAX_DIEPTE too, and keeps its text', () => {
  // Found in the review of PR #21: 1,000 levels overflowed the stack of the renderer in WebKit.
  const hoogte = (inhoud: Inline[]): number =>
    Math.max(0, ...inhoud.map((k) => ('inhoud' in k ? 1 + hoogte(k.inhoud) : 0)));
  const inhoudVan = (b: Blok | undefined) => (b as { inhoud: Inline[] }).inhoud;
  for (const [open, sluit] of [
    ['*a ', 'a* '],
    ['_a ', 'a_ '],
    ['**a ', 'a** '],
    ['*a _b ', 'c_ d* '],
  ] as const) {
    const uit = markdown(open.repeat(2_500) + sluit.repeat(2_500));
    assert.equal(hoogte(inhoudVan(uit[0])), MAX_DIEPTE, open);
    assert.equal(
      tekst(uit).replace(/[^a-d]/g, '').length,
      2_500 * (open + sluit).replace(/[^a-d]/g, '').length,
    );
  }
  // Inside link text (a label is at most 1,000 characters) the link counts as a level; an
  // image's alt text survives the depth.
  const diep = '*a '.repeat(150) + 'a* '.repeat(149) + 'a*';
  const inLink = inhoudVan(markdown(`[${diep}](https://a.example)`)[0]);
  assert.equal(inLink.length, 1);
  assert.equal(inLink[0]!.soort, 'link');
  assert.equal(hoogte(inLink), MAX_DIEPTE);
  const alt = markdown(`![${diep}](u)`);
  assert.equal(hoogte(inhoudVan(alt[0])), 0);
  assert.equal(tekst(alt).replace(/[^a]/g, '').length, 300);
  // Eight levels are still eight levels.
  assert.equal(hoogte(inhoudVan(markdown('*a '.repeat(8) + 'a* '.repeat(8))[0])), 8);
});

test('hostile repetition of 20,000 characters parses quickly', () => {
  for (const kwaad of [
    '*'.repeat(20_000),
    '*a'.repeat(10_000),
    'a* '.repeat(6_666),
    '_a_ '.repeat(5_000),
    '`'.repeat(20_000),
    '` ``'.repeat(5_000),
    '['.repeat(20_000),
    '[a]('.repeat(5_000),
    'https://a.example/ '.repeat(1_000),
    '<'.repeat(20_000),
    '> '.repeat(10_000),
    '*a '.repeat(3_333) + 'a* '.repeat(3_333),
    '` ' + 'a'.repeat(19_990) + '`',
    'a' + ' '.repeat(19_990) + 'b\nc',
  ]) {
    const start = performance.now();
    markdown(kwaad);
    const ms = performance.now() - start;
    assert.ok(ms < 1_000, `${kwaad.slice(0, 8)}…: ${Math.round(ms)} ms`);
  }
});
