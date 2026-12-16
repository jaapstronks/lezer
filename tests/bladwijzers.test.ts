// LZ-26: bookmarks. Only a paired device sets and removes them, agents and a question's task read
// them; synced with seq and tombstones like annotations; migration 6 only adds.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { importeer } from '../src/lib/server/import.ts';
import { migreer, MIGRATIES, SCHEMA_VERSIE } from '../src/lib/server/schema.ts';
import { alsAgent, koppelApparaat, startOmgeving, verzoek } from './helpers/app.ts';
import { maakEpub } from './helpers/epub.ts';

let omgeving: ReturnType<typeof startOmgeving>;
let boek: string;
let ander: string;
let iphone: string;

before(async () => {
  omgeving = startOmgeving();
  ({
    boek: { id: boek },
  } = await importeer(await maakEpub({ titel: 'Bladwijzerboek' })));
  ({
    boek: { id: ander },
  } = await importeer(await maakEpub({ titel: 'Ander boek' })));
  iphone = await koppelApparaat('iPhone');
});
after(() => omgeving.stop());

const CFI = 'epubcfi(/6/4!/4/2,/1:0,/1:10)';
const LATER = 'epubcfi(/6/4!/4/4,/1:0,/1:10)';
const alsIphone = () => ({ Authorization: `Bearer ${iphone}` });

function zet(body: Record<string, unknown>, headers: Record<string, string> = alsIphone()) {
  return verzoek('/api/bladwijzers', {
    methode: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ boek, sectie: 1, cfi: CFI, fractie: 0.25, ...body }),
  });
}

const lijst = async (headers: Record<string, string> = alsIphone(), id = boek) =>
  (await (await verzoek(`/api/boeken/${id}/bladwijzers`, { headers })).json()).bladwijzers;

test('the reader sets a bookmark: 201, the same id or place again gives the same one', async () => {
  const id = crypto.randomUUID();
  const eerst = await zet({ id, fragment: '  Het zijn\n is het zijn.  ' });
  assert.equal(eerst.status, 201);
  const { bladwijzer, nieuw } = await eerst.json();
  assert.equal(nieuw, true);
  assert.equal(bladwijzer.id, id);
  assert.equal(bladwijzer.fractie, 0.25);
  assert.equal(bladwijzer.fragment, 'Het zijn is het zijn.');
  assert.equal(bladwijzer.verwijderd_op, null);

  const opnieuw = await zet({ id });
  assert.equal(opnieuw.status, 200);
  assert.equal((await opnieuw.json()).bladwijzer.id, id);

  const zelfdePlek = await zet({ id: crypto.randomUUID() });
  assert.equal(zelfdePlek.status, 200);
  assert.equal((await zelfdePlek.json()).bladwijzer.id, id);

  // The id of this book's bookmark is no way to set one in another book.
  const elders = await zet({ id, boek: ander });
  assert.equal(elders.status, 400);
});

test('the list is in reading order; an agent and the reader read it, an agent never writes', async () => {
  const later = await zet({ cfi: LATER, sectie: 1, fractie: 0.3 });
  const vroeg = await zet({ cfi: 'epubcfi(/6/2!/4/2,/1:0,/1:5)', sectie: 0, fractie: 0.01 });
  assert.equal(later.status, 201);
  assert.equal(vroeg.status, 201);
  const cfis = (await lijst()).map((b: { cfi: string }) => b.cfi);
  assert.deepEqual(cfis, ['epubcfi(/6/2!/4/2,/1:0,/1:5)', CFI, LATER]);
  assert.deepEqual(
    (await lijst(alsAgent())).map((b: { cfi: string }) => b.cfi),
    cfis,
  );

  const agent = await zet({ cfi: 'epubcfi(/6/4!/4/6,/1:0,/1:3)' }, alsAgent());
  assert.equal(agent.status, 403);
  const id = (await lijst())[0].id;
  const weg = await verzoek(`/api/bladwijzers/${id}`, { methode: 'DELETE', headers: alsAgent() });
  assert.equal(weg.status, 403);
  assert.equal((await lijst()).length, 3);
});

test('input is checked; an unknown book or section is 404', async () => {
  const fout = await zet({ cfi: 'hoofdstuk 3', fractie: 2, sectie: -1, fragment: 'x'.repeat(201) });
  assert.equal(fout.status, 400);
  const { velden } = (await fout.json()).fout.details;
  assert.deepEqual(Object.keys(velden).sort(), ['cfi', 'fractie', 'fragment', 'sectie']);
  assert.equal((await zet({ boek: crypto.randomUUID() })).status, 404);
  assert.equal((await zet({ sectie: 99 })).status, 404);
});

test('removing: a tombstone in sync, gone from the list, the place free again', async () => {
  const id = crypto.randomUUID();
  assert.equal((await zet({ id, cfi: 'epubcfi(/6/4!/4/8,/1:0,/1:3)' })).status, 201);
  // A queued delete made before the bookmark's last write is refused with the current row.
  const oud = await verzoek(`/api/bladwijzers/${id}?bijgewerkt_op=2020-01-01T00:00:00.000Z`, {
    methode: 'DELETE',
    headers: alsIphone(),
  });
  assert.equal(oud.status, 409);
  assert.equal((await oud.json()).fout.details.huidig.id, id);

  const weg = await verzoek(`/api/bladwijzers/${id}`, { methode: 'DELETE', headers: alsIphone() });
  assert.equal(weg.status, 200);
  assert.ok(!(await lijst()).some((b: { id: string }) => b.id === id));
  const nogEens = await verzoek(`/api/bladwijzers/${id}`, {
    methode: 'DELETE',
    headers: alsIphone(),
  });
  assert.equal(nogEens.status, 404);

  const sync = await (await verzoek('/api/sync?sinds=0', { headers: alsIphone() })).json();
  const rij = sync.bladwijzers.find((b: { id: string }) => b.id === id);
  assert.ok(rij.verwijderd_op, 'the tombstone is in sync');
  assert.ok(sync.bladwijzers.length >= 4);

  const opnieuw = await zet({ cfi: 'epubcfi(/6/4!/4/8,/1:0,/1:3)' });
  assert.equal(opnieuw.status, 201);
});

test('sync pages bookmarks with the other tables in seq order', async () => {
  const alles = await (
    await verzoek('/api/sync?sinds=0&limiet=1000', { headers: alsIphone() })
  ).json();
  const seqs: number[] = [];
  let sinds = 0;
  for (let i = 0; i < 100; i++) {
    const p = await (
      await verzoek(`/api/sync?sinds=${sinds}&limiet=2`, { headers: alsIphone() })
    ).json();
    seqs.push(...p.bladwijzers.map((b: { seq: number }) => b.seq));
    sinds = p.seq;
    if (!p.meer) break;
  }
  assert.deepEqual(
    seqs,
    alles.bladwijzers.map((b: { seq: number }) => b.seq),
  );
});

test('migration 6 only adds: a version-5 database keeps every row', () => {
  const map = mkdtempSync(join(tmpdir(), 'lezer-migratie-'));
  try {
    const d = new DatabaseSync(join(map, 'lezer.sqlite'));
    for (const sql of MIGRATIES.slice(0, 5)) d.exec(sql);
    d.exec('PRAGMA user_version = 5');
    d.exec(`INSERT INTO meta (sleutel, waarde) VALUES ('x', 1);
      INSERT INTO boeken VALUES ('b', 's', 'T', '', '', 1, 1, '[]', 't', 't', NULL, 1);
      INSERT INTO annotaties VALUES ('a', 'b', 0, 'c', 'e', '', '', 'geel', NULL, 'jaap', 't', 't', NULL, 2);`);
    const voor = d.prepare('SELECT * FROM annotaties').all();
    migreer(d);
    const versie = d.prepare('PRAGMA user_version').get() as { user_version: number };
    assert.equal(Number(versie.user_version), SCHEMA_VERSIE);
    assert.deepEqual(d.prepare('SELECT * FROM annotaties').all(), voor);
    assert.equal((d.prepare('SELECT COUNT(*) AS n FROM bladwijzers').get() as { n: number }).n, 0);
    d.close();
  } finally {
    rmSync(map, { recursive: true, force: true });
  }
});
