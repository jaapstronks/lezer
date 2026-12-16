// LZ-70: a table of contents of our own. Headings anchor like a mark, the whole list or nothing;
// the EPUB's contents stays underneath and comes back; devices and agents may set it, the agent
// of one question may not.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { boekMetId } from '../src/lib/server/boeken.ts';
import { importeer } from '../src/lib/server/import.ts';
import { migreer, MIGRATIES, SCHEMA_VERSIE } from '../src/lib/server/schema.ts';
import { pakVolgende } from '../src/lib/server/vraag/taken.ts';
import { alsAgent, koppelApparaat, startOmgeving, verzoek } from './helpers/app.ts';
import { maakEpub } from './helpers/epub.ts';

let omgeving: ReturnType<typeof startOmgeving>;
let boek: string;
let apparaat: string;

// Like the books this is for: a contents page, sections cut anywhere, nothing useful in the nav.
const HOOFDSTUKKEN = [
  {
    titel: 'THE LICENSE',
    body: `<p>Inhoud</p><p>Voorrede</p><p>Eerste boek</p><p>Tweede boek</p>
<h2>Voorrede</h2><p>Waarom dit boek er is.</p>
<h2>Eerste boek</h2><p>1.</p><p>Over de leraren. Ik mag nu kijken.</p><p>2.</p><p>Over het geweten. Het ontbreekt.</p>`,
  },
  {
    titel: '',
    body: `<p>3.</p><p>Over de adel. Het gemene en het edele.</p>
<h2>Tweede boek</h2><p>4.</p><p>Aan de realisten. Nuchtere wezens.</p>`,
  },
];

const KOPPEN = [
  { titel: 'Voorrede', na: 'Waarom dit' },
  { titel: 'Eerste boek', niveau: 1, na: '1. Over' },
  { titel: '1. Over de leraren', niveau: 2 },
  { titel: '2. Over het geweten', niveau: 2 },
  { titel: '3. Over de adel', niveau: 2 },
  { titel: 'Tweede boek', niveau: 1, sectie: 2 },
  { titel: 'Realisten', niveau: 2, citaat: 'Aan de realisten.' },
];

const json = { 'Content-Type': 'application/json' };
const zet = (koppen: unknown, headers: Record<string, string> = alsAgent(), id = boek) =>
  verzoek(`/api/boeken/${id}/inhoud`, {
    methode: 'PUT',
    headers: { ...headers, ...json },
    body: JSON.stringify({ koppen }),
  });
const wis = (headers: Record<string, string> = alsAgent()) =>
  verzoek(`/api/boeken/${boek}/inhoud`, { methode: 'DELETE', headers });
const alsApparaat = () => ({ Authorization: `Bearer ${apparaat}` });

interface Item {
  titel: string;
  sectie_idx: number;
  cfi: string;
  kinderen: Item[];
}
const regels = (items: Item[], diepte = 0): string[] =>
  items.flatMap((i) => [
    `${'-'.repeat(diepte)}${i.titel}@${i.sectie_idx}`,
    ...regels(i.kinderen, diepte + 1),
  ]);

before(async () => {
  omgeving = startOmgeving();
  ({
    boek: { id: boek },
  } = await importeer(await maakEpub({ titel: 'Slechte nav', hoofdstukken: HOOFDSTUKKEN })));
  apparaat = await koppelApparaat();
});
after(() => omgeving.stop());

test('zetten: een boom met een CFI per kop, sectietitels mee, en weer terug naar het EPUB', async () => {
  const voor = boekMetId(boek)!;
  assert.equal(voor.inhoud_bron, 'epub');

  const res = await zet(KOPPEN);
  assert.equal(res.status, 200);
  const { boek: na } = await res.json();
  assert.equal(na.inhoud_bron, 'eigen');
  assert.deepEqual(regels(na.inhoud), [
    'Voorrede@1',
    'Eerste boek@1',
    '-1. Over de leraren@1',
    '-2. Over het geweten@1',
    '-3. Over de adel@2',
    'Tweede boek@2',
    '-Realisten@2',
  ]);
  assert.match(na.inhoud[0].cfi, /^epubcfi\(\/6\/\d+!.+\)$/);
  // The heading itself, not the line on the contents page in front of it.
  const opnieuw = await zet([{ titel: 'Voorrede', voor: 'Inhoud' }]);
  assert.notEqual((await opnieuw.json()).boek.inhoud[0].cfi, na.inhoud[0].cfi);

  await zet(KOPPEN);
  assert.deepEqual(
    boekMetId(boek)!.sectielijst.map((s) => s.titel),
    [voor.sectielijst[0]!.titel, 'Voorrede', '3. Over de adel'],
  );

  const terug = await wis();
  assert.equal(terug.status, 200);
  const { bijgewerkt_op: _v, ...oud } = voor;
  const { bijgewerkt_op: _n, ...nu } = boekMetId(boek)!;
  assert.deepEqual(nu, oud);
});

test('één kop die niet klopt weigert de lijst, met een reden per kop; de oude blijft', async () => {
  assert.equal((await zet(KOPPEN)).status, 200);
  const res = await zet([
    { titel: 'Tweede boek', sectie: 2 },
    { titel: 'Voorrede' },
    { titel: 'Bestaat niet' },
    { titel: 'Over de leraren' },
    { titel: 'Sectie weg', citaat: 'Over de leraren', sectie: 99 },
  ]);
  assert.equal(res.status, 422);
  const { fout } = await res.json();
  assert.equal(fout.code, 'inhoud_geweigerd');
  assert.equal(fout.details.aantal, 4);
  assert.deepEqual(
    fout.details.koppen.map((k: { nr: number; code: string }) => [k.nr, k.code]),
    [
      [2, 'citaat_dubbel'],
      [3, 'citaat_niet_gevonden'],
      [4, 'volgorde'],
      [5, 'niet_gevonden'],
    ],
  );
  assert.ok(fout.details.koppen[0].details.kandidaten.length >= 2);
  assert.equal(regels(boekMetId(boek)!.inhoud as Item[]).length, KOPPEN.length);
  await wis();
});

test('twee koppen met hetzelfde begin mogen in beide volgordes (LZ-74)', async () => {
  const { boek: delen } = await importeer(
    await maakEpub({
      titel: 'Delen',
      hoofdstukken: [
        {
          titel: 'Delen',
          body: `<p>Vooraf staat er iets.</p><h2>Deel een: De start</h2><p>Het begint hier.</p>`,
        },
      ],
    }),
  );
  const lang = 'Deel een: De start';
  const kort = 'Deel een';
  for (const [boven, onder] of [
    [lang, kort],
    [kort, lang],
  ]) {
    const res = await zet(
      [
        { titel: boven, niveau: 1 },
        { titel: onder, niveau: 2 },
      ],
      alsAgent(),
      delen.id,
    );
    assert.equal(res.status, 200, `${boven} > ${onder}`);
    assert.deepEqual(regels((await res.json()).boek.inhoud), [`${boven}@1`, `-${onder}@1`]);
  }

  // One that starts earlier is still refused, also when it runs on past the start of the other.
  for (const eerder of ['Vooraf staat', 'Vooraf staat er iets. Deel een: De start']) {
    const res = await zet([{ titel: kort }, { titel: eerder }], alsAgent(), delen.id);
    assert.equal(res.status, 422);
    const { fout } = await res.json();
    assert.deepEqual(
      fout.details.koppen.map((k: { nr: number; code: string }) => [k.nr, k.code]),
      [[2, 'volgorde']],
    );
  }
});

test('ongeldige invoer: leeg, geen titel, een overgeslagen niveau, te veel', async () => {
  const velden = async (koppen: unknown) => {
    const res = await zet(koppen);
    assert.equal(res.status, 400);
    return Object.keys((await res.json()).fout.details.velden);
  };
  assert.deepEqual(await velden([]), ['koppen']);
  assert.deepEqual(await velden('Voorrede'), ['koppen']);
  assert.deepEqual(await velden([{ niveau: 1 }, null]), ['koppen[0].titel', 'koppen[1]']);
  assert.deepEqual(await velden([{ titel: 'Voorrede', niveau: 2 }]), ['koppen[0].niveau']);
  assert.deepEqual(
    await velden([
      { titel: 'a', niveau: 1 },
      { titel: 'b', niveau: 3 },
      { titel: 'c', niveau: 7, sectie: -1 },
    ]),
    ['koppen[1].niveau', 'koppen[2].niveau', 'koppen[2].sectie'],
  );
  assert.deepEqual(await velden(Array(2_001).fill({ titel: 'Voorrede' })), ['koppen']);
  assert.equal(boekMetId(boek)!.inhoud_bron, 'epub');
});

test('rechten: apparaat en agent wel, zonder sleutel en een vraagtaak niet', async () => {
  assert.equal((await zet(KOPPEN, alsApparaat())).status, 200);
  assert.equal((await wis(alsApparaat())).status, 200);
  assert.equal((await zet(KOPPEN, {})).status, 401);
  assert.equal((await zet(KOPPEN, alsAgent(), randomUUID())).status, 404);

  const markering = await verzoek('/api/annotaties', {
    methode: 'POST',
    headers: { ...alsApparaat(), ...json },
    body: JSON.stringify({ boek, citaat: { exact: 'Waarom dit boek er is.' } }),
  });
  const { id } = (await markering.json()).annotatie;
  await verzoek(`/api/annotaties/${id}/berichten`, {
    methode: 'POST',
    headers: { ...alsApparaat(), ...json },
    body: JSON.stringify({ soort: 'vraag', tekst: 'Waarom?' }),
  });
  const token = pakVolgende()!.token;
  const alsTaak = { Authorization: `Bearer ${token}` };
  assert.equal((await verzoek(`/api/boeken/${boek}`, { headers: alsTaak })).status, 200);
  assert.equal((await zet(KOPPEN, alsTaak)).status, 403);
  assert.equal((await wis(alsTaak)).status, 403);
  assert.equal(boekMetId(boek)!.inhoud_bron, 'epub');
});

test('honderden koppen in één keer', async () => {
  const alinea = 'Een zin die de bladzijde vult en steeds terugkomt. '.repeat(30);
  const hoofdstukken = Array.from({ length: 5 }, (_, d) => ({
    titel: `Deel ${d}`,
    body: Array.from(
      { length: 80 },
      (_, i) => `<p>${d * 80 + i + 1}.</p><p>Aforisme nummer ${d * 80 + i + 1}. ${alinea}</p>`,
    ).join('\n'),
  }));
  const { boek: groot } = await importeer(await maakEpub({ titel: 'Aforismen', hoofdstukken }));
  const koppen = Array.from({ length: 400 }, (_, i) => ({
    titel: `${i + 1}. Aforisme nummer ${i + 1}.`,
  }));
  const res = await zet(koppen, alsAgent(), groot.id);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).boek.inhoud.length, 400);
});

test('migratie 11 laat een bestaand boek op de inhoud uit het EPUB staan', () => {
  const d = new DatabaseSync(':memory:');
  try {
    for (const sql of MIGRATIES.slice(0, 10)) d.exec(sql);
    d.exec('PRAGMA user_version = 10');
    d.exec(`INSERT INTO boeken (id, sha256, titel, bytes, secties, inhoud, geimporteerd_op,
      bijgewerkt_op, seq) VALUES ('b', 's', 'Boek', 1, 1, '[]', 't', 't', 1)`);
    migreer(d);
    const rij = d.prepare('SELECT inhoud, eigen_inhoud FROM boeken').get();
    assert.deepEqual({ ...rij }, { inhoud: '[]', eigen_inhoud: null });
    const versie = d.prepare('PRAGMA user_version').get() as { user_version: number };
    assert.equal(Number(versie.user_version), SCHEMA_VERSIE);
  } finally {
    d.close();
  }
});
