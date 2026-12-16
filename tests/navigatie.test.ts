// LZ-23: the navigation panel's data. The contents become a clean tree (nested, labels
// normalised, empty entries gone), the current entry is found by foliate's id or by href, and
// marks come in reading order on their CFI, not in the order they were made.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  eigenInhoud,
  groepeer,
  groepeerOpPlek,
  huidig,
  huidigOpPlek,
  inhoud,
  isOpen,
  kort,
  opLeesvolgorde,
  plat,
  tak,
  zichtbaarHuidig,
  type TocBron,
} from '../src/lib/lezer/navigatie.ts';

const TOC: TocBron[] = [
  { id: 0, label: ' Voorwoord ', href: 'voor.xhtml' },
  {
    id: 1,
    label: 'Deel een',
    href: 'deel1.xhtml',
    subitems: [
      { id: 2, label: 'Hoofdstuk\n 1', href: 'h1.xhtml' },
      { id: 3, label: 'Hoofdstuk 2', href: 'h2.xhtml#begin', subitems: [] },
    ],
  },
  { id: 4, label: '', href: 'leeg.xhtml' },
  {
    id: 5,
    label: 'Deel twee',
    href: null,
    subitems: [{ id: 6, label: 'Slot', href: 'slot.xhtml' }],
  },
];

test('inhoud: genest, labels schoon, lege items weg, kop zonder doel blijft', () => {
  const boom = inhoud(TOC);
  assert.deepEqual(
    plat(boom).map((i) => [i.sleutel, i.label, i.href, i.diepte]),
    [
      ['t0', 'Voorwoord', 'voor.xhtml', 0],
      ['t1', 'Deel een', 'deel1.xhtml', 0],
      ['t2', 'Hoofdstuk 1', 'h1.xhtml', 1],
      ['t3', 'Hoofdstuk 2', 'h2.xhtml#begin', 1],
      ['t5', 'Deel twee', null, 0],
      ['t6', 'Slot', 'slot.xhtml', 1],
    ],
  );
  assert.equal(boom[1]!.kinderen.length, 2);
});

test('inhoud: zonder foliate-id een sleutel uit de positie, en een grens aan de diepte', () => {
  const diep: TocBron[] = [
    {
      label: 'a',
      href: 'a',
      subitems: [{ label: 'b', href: 'b', subitems: [{ label: 'c', href: 'c' }] }],
    },
  ];
  assert.deepEqual(
    plat(inhoud(diep)).map((i) => i.sleutel),
    ['p0', 'p0.0', 'p0.0.0'],
  );
  assert.deepEqual(
    plat(inhoud(diep, 1)).map((i) => i.label),
    ['a', 'b'],
  );
  assert.deepEqual(inhoud(null), []);
  // A label-less parent keeps its children, under a placeholder.
  assert.deepEqual(
    plat(inhoud([{ label: '', subitems: [{ label: 'kind', href: 'k' }] }])).map((i) => i.label),
    ['…', 'kind'],
  );
});

test('huidig: op foliate-id, anders op href; tak geeft de ouders erbij', () => {
  const boom = inhoud(TOC);
  assert.equal(huidig(boom, { id: 3, href: 'iets anders' }), 't3');
  assert.equal(huidig(boom, { href: 'h1.xhtml' }), 't2');
  assert.equal(huidig(boom, { id: 99 }), null);
  assert.equal(huidig(boom, null), null);
  assert.deepEqual(tak(boom, 't6'), ['t5', 't6']);
  assert.deepEqual(tak(boom, 't0'), ['t0']);
  assert.deepEqual(tak(boom, 'weg'), []);
  assert.deepEqual(tak(boom, null), []);
});

test('opLeesvolgorde: sectie, dan CFI, niet de volgorde van maken', () => {
  const a = (id: string, sectie_idx: number, cfi: string, gemaakt_op = '2026-12-01') => ({
    id,
    sectie_idx,
    cfi,
    gemaakt_op,
  });
  const lijst = [
    a('laat-in-2', 2, 'epubcfi(/6/6!/4/10,/1:0,/1:5)', '2026-11-01'),
    a('vroeg-in-2', 2, 'epubcfi(/6/6!/4/2,/1:3,/1:9)', '2026-12-01'),
    a('in-1', 1, 'epubcfi(/6/4!/4/40,/1:0,/1:5)'),
    a('zelfde-plek-later', 2, 'epubcfi(/6/6!/4/2,/1:3,/1:9)', '2026-12-02'),
  ];
  assert.deepEqual(
    opLeesvolgorde(lijst).map((x) => x.id),
    ['in-1', 'vroeg-in-2', 'zelfde-plek-later', 'laat-in-2'],
  );
  // The input stays as it was.
  assert.equal(lijst[0]!.id, 'laat-in-2');
});

test('kort: op een woordgrens, met beletselteken', () => {
  assert.equal(kort('  kort\n genoeg '), 'kort genoeg');
  assert.equal(kort('een twee drie vier', 12), 'een twee…');
  assert.equal(kort('abcdefghijklmnop', 5), 'abcde…');
});

test('groepeer: markeringen onder het hoofdstuk waarin ze vallen', () => {
  const boom = inhoud(TOC);
  const secties: Record<string, number> = {
    'voor.xhtml': 1,
    'deel1.xhtml': 2,
    'h1.xhtml': 2,
    'h2.xhtml#begin': 3,
    'slot.xhtml': 5,
  };
  const m = (id: string, sectie_idx: number) => ({ id, sectie_idx, cfi: '' });
  const groepen = groepeer(
    [m('titelpagina', 0), m('a', 2), m('b', 2), m('c', 4), m('d', 5)],
    boom,
    (href) => secties[href],
  );
  assert.deepEqual(
    groepen.map((g) => [g.label, g.markeringen.map((x) => x.id)]),
    [
      [null, ['titelpagina']],
      ['Deel een', ['a', 'b']],
      ['Hoofdstuk 2', ['c']],
      ['Slot', ['d']],
    ],
  );
  // Without resolvable entries everything is one group without a heading.
  assert.deepEqual(
    groepeer([m('a', 1)], boom, () => {
      throw new Error('kapot');
    }).map((g) => g.label),
    [null],
  );
});

test('eigen inhoud (LZ-70): een sprong naar de CFI, en de kop waar je in bent', () => {
  const boom = eigenInhoud([
    {
      titel: 'Deel I',
      cfi: 'epubcfi(/6/4!/4,/2/1:0,/2/1:6)',
      kinderen: [
        { titel: '1.', cfi: 'epubcfi(/6/4!/4,/6/1:0,/6/1:2)', kinderen: [] },
        { titel: '2.', cfi: 'epubcfi(/6/4!/4,/20/1:0,/20/1:2)', kinderen: [] },
      ],
    },
    { titel: 'Deel II', cfi: 'epubcfi(/6/8!/4,/2/1:0,/2/1:7)', kinderen: [] },
  ]);
  assert.deepEqual(
    plat(boom).map((i) => [i.sleutel, i.label, i.diepte]),
    [
      ['e0', 'Deel I', 0],
      ['e0.0', '1.', 1],
      ['e0.1', '2.', 1],
      ['e1', 'Deel II', 0],
    ],
  );
  assert.equal(boom[1]!.href, 'epubcfi(/6/8!/4,/2/1:0,/2/1:7)');
  const op = (cfi: string | null) => huidigOpPlek(boom, cfi);
  // A page in front of the first heading, one where 1. comes into view, one in the middle of it.
  assert.equal(op('epubcfi(/6/2!/4,/2/1:0,/8/1:9)'), null);
  assert.equal(op('epubcfi(/6/4!/4,/2/1:0,/8/1:40)'), 'e0.0');
  assert.equal(op('epubcfi(/6/4!/4,/10/1:0,/18/1:40)'), 'e0.0');
  assert.equal(op('epubcfi(/6/4!/4,/18/1:0,/24/1:5)'), 'e0.1');
  // A section without a heading of its own still belongs to the last one before it.
  assert.equal(op('epubcfi(/6/6!/4,/2/1:0,/4/1:5)'), 'e0.1');
  assert.equal(op('epubcfi(/6/8!/4,/2/1:0,/4/1:5)'), 'e1');
  assert.equal(op(null), null);
  assert.deepEqual(tak(boom, 'e0.1'), ['e0', 'e0.1']);
});

const EIGEN = eigenInhoud([
  {
    titel: 'Deel I',
    cfi: 'epubcfi(/6/4!/4,/2/1:0,/2/1:6)',
    kinderen: [
      { titel: '1.', cfi: 'epubcfi(/6/4!/4,/6/1:0,/6/1:2)', kinderen: [] },
      { titel: '2.', cfi: 'epubcfi(/6/4!/4,/20/1:0,/20/1:2)', kinderen: [] },
    ],
  },
  { titel: 'Deel II', cfi: 'epubcfi(/6/8!/4,/2/1:0,/2/1:7)', kinderen: [] },
]);

test('groepeerOpPlek (LZ-71): onder de eigen kop, ook bij meer koppen in één bestand', () => {
  const m = (id: string, sectie_idx: number, cfi: string) => ({ id, sectie_idx, cfi });
  const groepen = groepeerOpPlek(
    opLeesvolgorde([
      m('in-II', 3, 'epubcfi(/6/8!/4/30/1:2)'),
      m('in-2', 1, 'epubcfi(/6/4!/4,/22/1:0,/22/1:9)'),
      m('op-kop-2', 1, 'epubcfi(/6/4!/4,/20/1:0,/20/1:2)'),
      m('titelpagina', 0, 'epubcfi(/6/2!/4/2/1:0)'),
      m('in-1', 1, 'epubcfi(/6/4!/4,/18/1:0,/24/1:5)'),
      m('bestand-zonder-kop', 2, 'epubcfi(/6/6!/4/2/1:0)'),
      m('onder-I', 1, 'epubcfi(/6/4!/4/4/1:0)'),
    ]),
    EIGEN,
  );
  assert.deepEqual(
    groepen.map((g) => [g.sleutel, g.label, g.markeringen.map((x) => x.id)]),
    [
      [null, null, ['titelpagina']],
      ['e0', 'Deel I', ['onder-I']],
      ['e0.0', '1.', ['in-1']],
      ['e0.1', '2.', ['op-kop-2', 'in-2', 'bestand-zonder-kop']],
      ['e1', 'Deel II', ['in-II']],
    ],
  );
});

test('groepeerOpPlek: een onleesbare CFI blijft bij de vorige, en geen kop komt twee keer', () => {
  const groepen = groepeerOpPlek(
    [
      { id: 'a', sectie_idx: 1, cfi: 'epubcfi(/6/4!/4/22/1:0)' },
      { id: 'kapot', sectie_idx: 1, cfi: 'geen cfi' },
      { id: 'b', sectie_idx: 1, cfi: 'epubcfi(/6/4!/4/8/1:0)' },
    ],
    EIGEN,
  );
  assert.deepEqual(
    groepen.map((g) => [g.label, g.markeringen.map((x) => x.id)]),
    [['2.', ['a', 'kapot', 'b']]],
  );
  assert.deepEqual(groepeerOpPlek([], EIGEN), []);
});

test('groepeerOpPlek: een bladwijzer op de alinea van de kop zelf hoort bij die kop', () => {
  const kop = (cfi: string) =>
    groepeerOpPlek([{ id: 'b', sectie_idx: 1, cfi }], EIGEN).map((g) => g.label)[0];
  // The page opens with the paragraph (or a wrapper around it) that holds the heading.
  assert.equal(kop('epubcfi(/6/4!/4/20)'), '2.');
  assert.equal(kop('epubcfi(/6/4!/4/20[s2])'), '2.');
  assert.equal(kop('epubcfi(/6/4!/4)'), 'Deel I');
  // Not the paragraph before it, nor one whose number only starts the same.
  assert.equal(kop('epubcfi(/6/4!/4/18)'), '1.');
  assert.equal(kop('epubcfi(/6/4!/4/2/1:0)'), 'Deel I');
  assert.equal(kop('epubcfi(/6/2!/4/2)'), null);
});

test('groepeerOpPlek (LZ-75): de kop waarmee de pagina begint, ook met een leeg anker ervoor', () => {
  // The CFIs the server gives for "Kop B" in the block /4/4 of section 1.
  const kop = (cfi: string, fragment?: string, titel = 'Kop B') =>
    groepeerOpPlek(
      [{ id: 'b', sectie_idx: 1, cfi: 'epubcfi(/6/4!/4/4)', fragment }],
      eigenInhoud([
        { titel: 'Kop A', cfi: 'epubcfi(/6/4!/4,/2/1:0,/2/1:5)', kinderen: [] },
        { titel, cfi, kinderen: [] },
      ]),
    )[0]!.label;
  const naAnker = 'epubcfi(/6/4!/4/4,/3:0,/3:5)';
  // <h2><a id="x"></a>Kop B</h2>, the same with a line break after the anchor, and two anchors.
  assert.equal(kop(naAnker, 'Kop BEn dan de tekst.'), 'Kop B');
  assert.equal(kop('epubcfi(/6/4!/4/4,/3:2,/3:7)', 'Kop B En dan de tekst.'), 'Kop B');
  assert.equal(kop('epubcfi(/6/4!/4/4,/5:0,/5:5)', 'Kop B En dan de tekst.'), 'Kop B');
  // <h2><a id="x"></a><span>Kop B</span></h2> and <h2><a id="x"><span>Kop B</span></a></h2>.
  assert.equal(kop('epubcfi(/6/4!/4/4/4,/1:0,/1:5)', 'Kop B En dan de tekst.'), 'Kop B');
  assert.equal(kop('epubcfi(/6/4!/4/4/2[x]/2,/1:0,/1:5)', 'Kop B En dan de tekst.'), 'Kop B');
  // Written otherwise in the book than in the contents, and a heading longer than the fragment.
  assert.equal(kop(naAnker, 'KOP  B En dan', 'Kop B'), 'Kop B');
  assert.equal(kop(naAnker, '“Kop” B En dan', '"Kop" B'), '"Kop" B');
  assert.equal(kop(naAnker, 'Over de…', 'Over de leraren'), 'Over de leraren');

  // <h2>DEEL I<br/>Kop B</h2> has the very same CFI, but the page opens with other words.
  assert.equal(kop(naAnker, 'DEEL IKop B En dan de tekst.'), 'Kop A');
  assert.equal(kop('epubcfi(/6/4!/4/4,/3:1,/3:6)', 'Tekst van A Kop B'), 'Kop A');
  // Without the page's words there is nothing to go by.
  assert.equal(kop(naAnker, ''), 'Kop A');
  assert.equal(kop(naAnker), 'Kop A');
  // The same words, but the heading is in a later block.
  assert.equal(kop('epubcfi(/6/4!/4/40,/3:0,/3:5)', 'Kop B En dan de tekst.'), 'Kop A');
  assert.equal(kop('epubcfi(/6/4!/4/6,/3:0,/3:5)', 'Kop B En dan de tekst.'), 'Kop A');
});

test('groepeerOpPlek (LZ-77): een latere kop met dezelfde eerste letters telt niet mee', () => {
  // A bookmark from before LZ-77 on a page with the whole <div>: both headings are in it.
  const kop = (titels: [string, string][], fragment: string) =>
    groepeerOpPlek(
      [{ id: 'b', sectie_idx: 1, cfi: 'epubcfi(/6/4!/4/2)', fragment }],
      eigenInhoud(titels.map(([titel, cfi]) => ({ titel, cfi, kinderen: [] }))),
    )[0]!.label;
  const eerste = 'epubcfi(/6/4!/4/2,/2/1:0,/2/1:9)';
  const naAnker = 'epubcfi(/6/4!/4/2,/2/3:0,/2/3:9)';
  const later = 'epubcfi(/6/4!/4/2,/6/1:0,/6/1:1)';
  for (const cfi of [eerste, naAnker])
    assert.equal(
      kop(
        [
          ['Inleiding', cfi],
          ['I', later],
        ],
        'InleidingWie leest, schuift op.IDan het vervolg.',
      ),
      'Inleiding',
    );
});

test('groepeerOpPlek (LZ-77): twee koppen in de openingswoorden: de onderste telt', () => {
  const boom = eigenInhoud([
    { titel: 'Hoofdstuk 2', cfi: 'epubcfi(/6/4!/4/4,/1:0,/1:11)', kinderen: [] },
    { titel: 'De wil', cfi: 'epubcfi(/6/4!/4/4,/1:13,/1:19)', kinderen: [] },
    { titel: 'Verder', cfi: 'epubcfi(/6/4!/4/6,/1:0,/1:6)', kinderen: [] },
  ]);
  const onder = (cfi: string, fragment?: string) =>
    groepeerOpPlek([{ id: 'b', sectie_idx: 1, cfi, fragment }], boom)[0]!.label;
  const fragment = 'Hoofdstuk 2: De wilVerder.';
  // A bookmark from before LZ-77 and one from after.
  assert.equal(onder('epubcfi(/6/4!/4/4)', fragment), 'De wil');
  assert.equal(onder('epubcfi(/6/4!/4/4/1:0)', fragment), 'De wil');
  // A mark on "Hoofdstuk 2" is about those words, not about the page.
  assert.equal(onder('epubcfi(/6/4!/4/4,/1:0,/1:11)'), 'Hoofdstuk 2');
});

test('twee koppen met hetzelfde begin (LZ-74): de onderste telt, in beide volgordes', () => {
  const lang = 'epubcfi(/6/4!/4,/4/1:0,/4/1:18)';
  const kort = 'epubcfi(/6/4!/4,/4/1:0,/4/1:8)';
  for (const [boven, onder] of [
    [lang, kort],
    [kort, lang],
  ] as const) {
    const boom = eigenInhoud([
      { titel: 'boven', cfi: boven, kinderen: [{ titel: 'onder', cfi: onder, kinderen: [] }] },
    ]);
    assert.equal(huidigOpPlek(boom, 'epubcfi(/6/4!/4,/2/1:0,/2/1:9)'), null);
    assert.equal(huidigOpPlek(boom, 'epubcfi(/6/4!/4,/4/1:0,/8/1:5)'), 'e0.0');
    const groepen = groepeerOpPlek(
      [
        { id: 'ervoor', sectie_idx: 1, cfi: 'epubcfi(/6/4!/4/2/1:0)' },
        { id: 'bladwijzer', sectie_idx: 1, cfi: 'epubcfi(/6/4!/4/4)' },
        { id: 'op-de-kop', sectie_idx: 1, cfi: kort },
        { id: 'erna', sectie_idx: 1, cfi: 'epubcfi(/6/4!/4/6/1:3)' },
      ],
      boom,
    );
    assert.deepEqual(
      groepen.map((g) => [g.label, g.markeringen.map((x) => x.id)]),
      [
        [null, ['ervoor']],
        ['onder', ['bladwijzer', 'op-de-kop', 'erna']],
      ],
    );
  }
});

test('in- en uitklappen (LZ-71): de tak waar je leest open, een eigen keuze gaat voor', () => {
  const pad = tak(EIGEN, 'e0.1');
  const boven = new Set(pad);
  assert.equal(isOpen(EIGEN, 'e0', boven, {}), true);
  assert.equal(isOpen(EIGEN, 'e1', boven, {}), false);
  assert.equal(isOpen(EIGEN, 'e0', boven, { e0: false }), false);
  assert.equal(isOpen(EIGEN, 'e1', boven, { e1: true }), true);
  // One entry over everything: open, also before the first heading.
  assert.equal(isOpen(EIGEN.slice(0, 1), 'e0', new Set(), {}), true);

  // "Hier ben je" on the entry itself, or on the closed one above it.
  assert.equal(
    zichtbaarHuidig(pad, () => true),
    'e0.1',
  );
  assert.equal(
    zichtbaarHuidig(pad, (s) => s !== 'e0'),
    'e0',
  );
  assert.equal(
    zichtbaarHuidig([], () => false),
    null,
  );
});
