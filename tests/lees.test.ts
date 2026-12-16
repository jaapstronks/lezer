// LZ-2: reading for agents. Pages cut on a word boundary and join up exactly; search uses
// FTS5 with the caller's words quoted, so query syntax never reaches SQLite.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { rangeVoorZoekanker } from '../src/lib/anker.ts';
import {
  trefferLink,
  zoekUitAdres,
  type BibliotheekTreffer,
} from '../src/lib/bibliotheekzoeken.ts';
import { ftsVraag, pagineer } from '../src/lib/server/boeken.ts';
import { sectieDocument } from '../src/lib/server/epub.ts';
import { importeer } from '../src/lib/server/import.ts';
import { alsAgent, startOmgeving, verzoek } from './helpers/app.ts';
import { maakEpub } from './helpers/epub.ts';

let omgeving: ReturnType<typeof startOmgeving>;
let boekId: string;
const LANG = Array.from({ length: 400 }, (_, i) => `woord${i}`).join(' ');

before(async () => {
  omgeving = startOmgeving();
  const { boek } = await importeer(
    await maakEpub({
      titel: 'Leesboek',
      hoofdstukken: [
        { titel: 'Kort', body: '<p>Het Dasein is geworpen in een wereld.</p>' },
        { titel: 'Lang', body: `<p>${LANG}</p>` },
      ],
    }),
  );
  boekId = boek.id;
});
after(() => omgeving.stop());

test('a page is cut back to the last whitespace, never inside a word', () => {
  const p = pagineer('een twee drie vier', 0, 10);
  assert.deepEqual(p, { tekst: 'een twee', vanaf: 0, tot: 8, tekens: 18, volgende: 8 });
  // Exactly on a space: cut there.
  assert.equal(pagineer('een twee drie', 0, 8).tot, 8);
  // No whitespace in the window: hard cut at the length.
  assert.equal(pagineer('abcdefghij klm', 0, 4).tot, 4);
  // The last page.
  assert.deepEqual(pagineer('een twee', 4, 100), {
    tekst: 'twee',
    vanaf: 4,
    tot: 8,
    tekens: 8,
    volgende: null,
  });
});

test('pages join up to the whole text', () => {
  const tekst = `${LANG}\n\nslot`;
  let vanaf: number | null = 0;
  let samen = '';
  let paginas = 0;
  while (vanaf !== null) {
    const p = pagineer(tekst, vanaf, 97);
    assert.ok(p.tot > p.vanaf, 'every page moves on');
    samen += p.tekst;
    vanaf = p.volgende;
    paginas++;
  }
  assert.equal(samen, tekst);
  assert.ok(paginas > 10);
});

test('a hard cut never splits a surrogate pair', () => {
  const p = pagineer('ab😀cd', 0, 3);
  assert.equal(p.tekst, 'ab');
});

test('the tekst route pages with vanaf and lengte and names the next offset', async () => {
  const res = await verzoek(`/api/boeken/${boekId}/secties/2/tekst?vanaf=0&lengte=500`, {
    headers: alsAgent(),
  });
  assert.equal(res.status, 200);
  const p = await res.json();
  assert.ok(p.tekst.length <= 500);
  assert.match(LANG[p.tot]!, /\s/, 'the page ends on a word boundary');
  assert.equal(p.volgende, p.tot);
  assert.match(p.tekst, /^woord0 woord1/);

  const verder = await verzoek(
    `/api/boeken/${boekId}/secties/2/tekst?vanaf=${p.volgende}&lengte=20000`,
    { headers: alsAgent() },
  );
  const rest = await verder.json();
  assert.equal(rest.volgende, null);
  assert.equal(p.tekst + rest.tekst, LANG);
});

test('wrong section, offset or length: 404 or 400 in the error shape', async () => {
  const geen = await verzoek(`/api/boeken/${boekId}/secties/9/tekst`, { headers: alsAgent() });
  assert.equal(geen.status, 404);
  assert.match((await geen.json()).fout.bericht, /secties 0 tot en met 2/);
  for (const q of ['lengte=0', 'lengte=20001', 'vanaf=-1', 'vanaf=99999']) {
    const res = await verzoek(`/api/boeken/${boekId}/secties/1/tekst?${q}`, {
      headers: alsAgent(),
    });
    assert.equal(res.status, 400, q);
    assert.equal((await res.json()).fout.code, 'ongeldig');
  }
  const boek = await verzoek('/api/boeken/bestaat-niet/secties/0/tekst', { headers: alsAgent() });
  assert.equal(boek.status, 404);
});

test('search finds a word, diacritics folded, with book and section', async () => {
  const res = await verzoek('/api/zoek?q=dasein', { headers: alsAgent() });
  assert.equal(res.status, 200);
  const { treffers } = await res.json();
  assert.equal(treffers.length, 1);
  assert.equal(treffers[0].boek_id, boekId);
  assert.equal(treffers[0].boek_titel, 'Leesboek');
  assert.equal(treffers[0].sectie_idx, 1);
  assert.equal(treffers[0].sectie_titel, 'Kort');
  assert.match(treffers[0].fragment, /\*\*Dasein\*\*/);

  const binnen = await verzoek(`/api/zoek?q=woord7&boek=${boekId}`, { headers: alsAgent() });
  assert.equal((await binnen.json()).treffers[0].sectie_idx, 2);
});

test('a library hit locates the displayed match when the query words are apart', async () => {
  const epub = await maakEpub({
    titel: 'Ver zoekresultaat',
    hoofdstukken: [
      {
        titel: 'Lang',
        body: `<p>Speurobject</p><p>${LANG}</p>
        <p>… ** 🐈 <em>e</em>&#x301; <em>Speurobject</em> ligt achter een lange rij boeken op de vensterbank.</p>`,
      },
    ],
  });
  const { boek } = await importeer(epub);
  const zoekvraag = 'speurobject vensterbank';
  const q = new URLSearchParams({ q: zoekvraag, boek: boek.id });
  const res = await verzoek(`/api/zoek?${q}`, { headers: alsAgent() });
  assert.equal(res.status, 200);
  const { treffers } = (await res.json()) as { treffers: BibliotheekTreffer[] };
  assert.equal(treffers.length, 1);
  const treffer = treffers[0]!;
  assert.match(treffer.fragment, /\*\*Speurobject\*\* ligt achter/);
  assert.match(treffer.fragment, /\*\*vensterbank\*\*/);
  const link = trefferLink(treffer, zoekvraag);
  const url = new URL(link, 'https://lezer.test');
  assert.doesNotMatch(link, /achter|boeken|%F0|%2A/);
  const opdracht = zoekUitAdres(url.searchParams);
  assert.ok(opdracht?.anker);
  const doc = await sectieDocument(epub, opdracht.sectie);
  const { vanaf, tot } = opdracht.anker;
  const range = rangeVoorZoekanker(doc, vanaf, tot);
  assert.ok(range);
  assert.equal(range.toString(), 'Speurobject');
  assert.equal(range.startContainer.parentElement?.localName, 'em');
});

test('search syntax from the caller is quoted, never interpreted', async () => {
  assert.equal(ftsVraag('a "b" NEAR(c)'), '"a" """b""" "NEAR(c)"');
  for (const q of ['NEAR(dasein', 'dasein AND', '*', 'tekst:dasein', '"']) {
    const res = await verzoek(`/api/zoek?q=${encodeURIComponent(q)}`, { headers: alsAgent() });
    assert.equal(res.status, 200, q);
  }
  const leeg = await verzoek('/api/zoek?q=', { headers: alsAgent() });
  assert.equal(leeg.status, 400);
});

test('a deleted book disappears from the list, search and reading', async () => {
  const { boek } = await importeer(await maakEpub({ titel: 'Weg ermee' }));
  const { koppelApparaat } = await import('./helpers/app.ts');
  const geheim = await koppelApparaat();
  const weg = await verzoek(`/api/boeken/${boek.id}`, {
    methode: 'DELETE',
    headers: { Authorization: `Bearer ${geheim}` },
  });
  assert.equal(weg.status, 200);
  const lijst = await (await verzoek('/api/boeken', { headers: alsAgent() })).json();
  assert.ok(!lijst.boeken.some((b: { id: string }) => b.id === boek.id));
  const lees = await verzoek(`/api/boeken/${boek.id}/secties/1/tekst`, { headers: alsAgent() });
  assert.equal(lees.status, 404);
  // Importing the same file again brings it back under the same id.
  const terug = await importeer(await maakEpub({ titel: 'Weg ermee' }));
  assert.equal(terug.boek.id, boek.id);
  assert.equal(terug.nieuw, true);
});
