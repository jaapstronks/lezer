// LZ-26: bookmarks through the offline queue and the local copy, against the real API
// (in-process), plus the reader's page logic (which bookmarks are on this page).
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { bladwijzerPlek, fragmentVan, opDezePagina } from '../src/lib/lezer/bladwijzers.ts';
import { importeer } from '../src/lib/server/import.ts';
import { bouwBladwijzers, geheugenOpslag, type Opslag } from '../src/lib/offline/spiegel.ts';
import { haalOp, speelAf, verzoekVoor, type Actie, type Doe } from '../src/lib/offline/wachtrij.ts';
import { koppelApparaat, startOmgeving, verzoek } from './helpers/app.ts';
import { maakEpub } from './helpers/epub.ts';

let omgeving: ReturnType<typeof startOmgeving>;
let boek: string;
let apparaat: string;
let opslag: Opslag;

before(async () => {
  omgeving = startOmgeving();
  ({
    boek: { id: boek },
  } = await importeer(await maakEpub({ titel: 'Bladwijzers offline' })));
  apparaat = await koppelApparaat();
});
after(() => omgeving.stop());
beforeEach(() => {
  opslag = geheugenOpslag();
});

const server: Doe = async ({ methode, pad, json }) => {
  const res = await verzoek(pad, {
    methode,
    headers: {
      Authorization: `Bearer ${apparaat}`,
      ...(json === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(json === undefined ? {} : { body: JSON.stringify(json) }),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
};

type Zet = Extract<Actie, { soort: 'bladwijzer' }>;
const zet = (cfi: string, id: string = crypto.randomUUID()): Zet => ({
  soort: 'bladwijzer',
  id,
  boek,
  sectie: 1,
  cfi,
  fractie: 0.4,
  fragment: 'Het zijn is het zijn',
  bijgewerkt_op: new Date().toISOString(),
});
const weg = (id: string): Actie => ({
  soort: 'bladwijzer_weg',
  id,
  bijgewerkt_op: new Date().toISOString(),
});

test('requests: a set is a POST with the client id, a removal a DELETE, the clock only on replay', () => {
  const v = verzoekVoor(zet('epubcfi(/6/4!/4/2/1:0)', 'b'), false);
  assert.equal(v.methode, 'POST');
  assert.equal(v.pad, '/api/bladwijzers');
  assert.equal((v.json as { id: string }).id, 'b');
  assert.equal((v.json as { bijgewerkt_op?: string }).bijgewerkt_op, undefined);
  const w = verzoekVoor({ soort: 'bladwijzer_weg', id: 'b', bijgewerkt_op: 'T' }, true);
  assert.deepEqual([w.methode, w.pad], ['DELETE', '/api/bladwijzers/b?bijgewerkt_op=T']);
});

test('offline set shows at once, replays, and after sync comes from the local copy', async () => {
  const actie = zet('epubcfi(/6/4!/4/2/1:0)');
  await opslag.zetInRij(actie);
  const wachtend = bouwBladwijzers([], [], [actie], boek);
  assert.equal(wachtend.length, 1);
  assert.equal(wachtend[0]!.wacht, true);

  const af = await speelAf(opslag, server);
  assert.deepEqual([af.afgespeeld, af.stop], [1, null]);
  assert.equal(await haalOp(opslag, server), 'ok');
  const { bladwijzers } = await opslag.spiegelVan(boek);
  const getoond = bouwBladwijzers([], bladwijzers, [], boek);
  assert.deepEqual(
    getoond.map((b) => [b.id, b.wacht]),
    [[actie.id, undefined]],
  );

  // Removed offline: gone at once; after replay and sync the tombstone keeps it gone, also
  // against a page that still has it.
  await opslag.zetInRij(weg(actie.id));
  assert.equal(bouwBladwijzers(getoond, bladwijzers, [weg(actie.id)], boek).length, 0);
  await speelAf(opslag, server);
  await haalOp(opslag, server);
  const na = await opslag.spiegelVan(boek);
  assert.equal(bouwBladwijzers(getoond, na.bladwijzers, [], boek).length, 0);
});

test('a second set on a marked place moves a queued removal to the existing bookmark', async () => {
  const eerst = zet('epubcfi(/6/4!/4/4/1:0)');
  assert.equal((await server(verzoekVoor(eerst, false))).status, 201);
  const tweede = zet('epubcfi(/6/4!/4/4/1:0)');
  await opslag.zetInRij(tweede);
  await opslag.zetInRij(weg(tweede.id));
  const af = await speelAf(opslag, server);
  assert.deepEqual([af.afgespeeld, af.verworpen.length], [2, 0]);
  const lijst = await (
    await verzoek(`/api/boeken/${boek}/bladwijzers`, {
      headers: { Authorization: `Bearer ${apparaat}` },
    })
  ).json();
  assert.ok(!lijst.bladwijzers.some((b: { id: string }) => b.id === eerst.id));
});

test('a removal older than the bookmark is 409: the bookmark stays in the local copy', async () => {
  const actie = zet('epubcfi(/6/4!/4/6/1:0)');
  assert.equal((await server(verzoekVoor(actie, false))).status, 201);
  await opslag.zetInRij({
    soort: 'bladwijzer_weg',
    id: actie.id,
    bijgewerkt_op: '2020-01-01T00:00:00.000Z',
  });
  const af = await speelAf(opslag, server);
  assert.equal(af.overgenomen, 1);
  const { bladwijzers, annotaties } = await opslag.spiegelVan(boek);
  assert.deepEqual(
    bladwijzers.map((b) => b.id),
    [actie.id],
  );
  assert.equal(annotaties.length, 0, 'not taken for an annotation');
});

test('which bookmarks are on the page: from its start up to its end', () => {
  const pagina = 'epubcfi(/6/4!/4/2,/1:0,/4/1:10)';
  assert.equal(bladwijzerPlek(pagina), 'epubcfi(/6/4!/4/2/1:0)');
  const op = opDezePagina(
    [
      { cfi: 'epubcfi(/6/4!/4/2/1:0)' },
      { cfi: 'epubcfi(/6/4!/4/2/2/1:3)' },
      { cfi: 'epubcfi(/6/4!/4/2/4/1:10)' },
      { cfi: 'epubcfi(/6/4!/4/3/1:0)' },
      { cfi: 'epubcfi(/6/6!/4/2/1:0)' },
      { cfi: 'kapot' },
    ],
    pagina,
  );
  assert.deepEqual(
    op.map((b) => b.cfi),
    ['epubcfi(/6/4!/4/2/1:0)', 'epubcfi(/6/4!/4/2/2/1:3)'],
  );
  assert.deepEqual(opDezePagina([{ cfi: 'epubcfi(/6/4!/4/2/1:0)' }], null), []);
  // LZ-77: the page ends with an element, so everything in it is in view; not so for the body,
  // which is foliate's answer when it found nothing.
  const inLaatste = [{ cfi: 'epubcfi(/6/4!/4/4[x]/1:0)' }, { cfi: 'epubcfi(/6/4!/4/40/1:0)' }];
  assert.deepEqual(opDezePagina(inLaatste, 'epubcfi(/6/4!/4,/2,/4)'), inLaatste.slice(0, 1));
  assert.deepEqual(opDezePagina(inLaatste, 'epubcfi(/6/4!/4/4)'), inLaatste.slice(0, 1));
  assert.deepEqual(opDezePagina(inLaatste, 'epubcfi(/6/4!/4)'), []);
  assert.equal(fragmentVan('  Het   zijn\n is '), 'Het zijn is');
  assert.ok(fragmentVan('woord '.repeat(100)).length <= 121);
});
