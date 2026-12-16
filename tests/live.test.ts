// LZ-8: live control. A paired device keeps GET /api/live open; every committed write sends
// `wijziging {seq}`, and POST /api/live/open sends `open` to the newest connection (or the named
// device), with the mark's CFI added by the server. No reader open is 409 geen_lezer_open.
import assert from 'node:assert/strict';
import { after, afterEach, before, test } from 'node:test';
import { importeer } from '../src/lib/server/import.ts';
import { MAX_PER_APPARAAT, openLezers, sluitAlles } from '../src/lib/server/live.ts';
import { alsAgent, koppelApparaat, ORIGIN, startOmgeving, verzoek } from './helpers/app.ts';
import { maakEpub } from './helpers/epub.ts';
import { verbindLive } from './helpers/live.ts';

let omgeving: ReturnType<typeof startOmgeving>;
let boek: string;
let anderBoek: string;
let mac: string;
let iphone: string;

before(async () => {
  omgeving = startOmgeving();
  ({
    boek: { id: boek },
  } = await importeer(await maakEpub({ titel: 'Liveboek' })));
  ({
    boek: { id: anderBoek },
  } = await importeer(
    await maakEpub({
      titel: 'Ander boek',
      hoofdstukken: [{ titel: 'Enig', body: '<p>Een heel ander verhaal.</p>' }],
    }),
  ));
  mac = await koppelApparaat('Mac');
  iphone = await koppelApparaat('iPhone');
});
afterEach(() => sluitAlles());
after(() => omgeving.stop());

const bearer = (geheim: string) => ({ Authorization: `Bearer ${geheim}` });

async function markeer(citaat: string, b = boek) {
  const res = await verzoek('/api/annotaties', {
    methode: 'POST',
    headers: { ...alsAgent(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ boek: b, citaat: { exact: citaat } }),
  });
  assert.equal(res.status, 201);
  return (await res.json()).annotatie as { id: string; cfi: string };
}

async function open(body: Record<string, unknown>, headers: Record<string, string> = alsAgent()) {
  return verzoek('/api/live/open', {
    methode: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('only a paired device opens the live channel; the answer is an uncached event stream', async () => {
  assert.equal((await verzoek('/api/live')).status, 401);
  assert.equal((await verzoek('/api/live', { headers: alsAgent() })).status, 403);
  const res = await verzoek('/api/live', { headers: bearer(mac) });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type')!, /^text\/event-stream/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  await res.body!.cancel();
});

test('a write elsewhere reaches the open reader as wijziging with the seq that sync gives', async () => {
  const stroom = await verbindLive(mac);
  await markeer('een geval van grenzen');
  const { data } = await stroom.volgende('wijziging');
  const sync = await (await verzoek('/api/sync?sinds=0', { headers: bearer(mac) })).json();
  assert.equal(data.seq, sync.seq);
  assert.match(stroom.ruw(), /^retry: 5000\n: verbonden\n\n/);
  await stroom.stop();
});

test('a refused write sends nothing', async () => {
  const stroom = await verbindLive(mac);
  const res = await verzoek('/api/annotaties', {
    methode: 'POST',
    headers: { ...alsAgent(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ boek, citaat: { exact: 'staat nergens in dit boek' } }),
  });
  assert.equal(res.status, 422);
  await assert.rejects(stroom.volgende('wijziging', 200), /geen wijziging/);
  await stroom.stop();
});

test('open goes to the newest connection, with the CFI of the mark', async () => {
  const markering = await markeer('Een "geworpen" bestaan');
  const opMac = await verbindLive(mac);
  const opIphone = await verbindLive(iphone);
  const res = await open({ boek, annotatie: markering.id });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).apparaat.naam, 'iPhone');
  const { data } = await opIphone.volgende('open');
  assert.deepEqual(data, { boek, annotatie: markering.id, cfi: markering.cfi });
  await assert.rejects(opMac.volgende('open', 200), /geen open/);

  // Named (any case, or by id), it goes to that device even when it is not the newest.
  const naarMac = await open({ boek, apparaat: 'mac' });
  assert.equal((await naarMac.json()).apparaat.naam, 'Mac');
  assert.deepEqual((await opMac.volgende('open')).data, { boek });

  // The reader asks it itself too, with its cookie and the right Origin.
  const vanApparaat = await open(
    { boek, cfi: markering.cfi },
    { ...bearer(iphone), Origin: ORIGIN },
  );
  assert.equal(vanApparaat.status, 200);
  assert.deepEqual((await opIphone.volgende('open')).data, { boek, cfi: markering.cfi });
  await opMac.stop();
  await opIphone.stop();
});

test('no reader open: 409 geen_lezer_open, naming where the reader is open', async () => {
  const geen = await open({ boek });
  assert.equal(geen.status, 409);
  const fout = (await geen.json()).fout;
  assert.equal(fout.code, 'geen_lezer_open');
  assert.match(fout.bericht, /op geen enkel apparaat open/);

  const opMac = await verbindLive(mac);
  const elders = await open({ boek, apparaat: 'iPhone' });
  assert.equal(elders.status, 409);
  assert.match(
    (await elders.json()).fout.bericht,
    /Op iPhone staat de lezer niet open \(wel op: Mac\)/,
  );

  // A connection whose client has gone drops out instead of swallowing the open.
  await opMac.stop();
  assert.equal(openLezers().length, 0);
  assert.equal((await open({ boek })).status, 409);
});

test('book and mark must exist, and the mark must be in that book', async () => {
  const stroom = await verbindLive(mac);
  const elders = await markeer('Een heel ander verhaal', anderBoek);
  const fout = await open({ boek, annotatie: elders.id });
  assert.equal(fout.status, 404);
  assert.match((await fout.json()).fout.bericht, /ander boek/);
  const onbekend = await open({ boek: '00000000-0000-4000-8000-000000000000' });
  assert.equal(onbekend.status, 404);
  const geenAnnotatie = await open({ boek, annotatie: '00000000-0000-4000-8000-000000000000' });
  assert.equal(geenAnnotatie.status, 404);

  const ongeldig = await open({ boek: 'x', annotatie: 3, cfi: 'geen cfi', apparaat: '' });
  assert.equal(ongeldig.status, 400);
  assert.deepEqual(Object.keys((await ongeldig.json()).fout.details.velden).sort(), [
    'annotatie',
    'apparaat',
    'boek',
    'cfi',
  ]);
  await assert.rejects(stroom.volgende('open', 200), /geen open/);
  await stroom.stop();
});

test('with the device cookie, open needs the Origin of the reader itself (CSRF)', async () => {
  const res = await verzoek('/api/live/open', {
    methode: 'POST',
    cookie: mac,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ boek }),
  });
  assert.equal(res.status, 403);
});

test('revoking a device closes its live connection', async () => {
  const wegwerp = await koppelApparaat('Wegwerp');
  const stroom = await verbindLive(wegwerp);
  const { dit_apparaat } = await (
    await verzoek('/api/apparaten', { headers: bearer(wegwerp) })
  ).json();
  const weg = await verzoek(`/api/apparaten/${dit_apparaat}`, {
    methode: 'DELETE',
    headers: bearer(mac),
  });
  assert.equal(weg.status, 200);
  assert.equal(await stroom.dicht(), true);
  assert.equal((await verzoek('/api/live', { headers: bearer(wegwerp) })).status, 401);
});

test(`more than ${MAX_PER_APPARAAT} connections of one device close the oldest`, async () => {
  const stromen = [];
  for (let i = 0; i <= MAX_PER_APPARAAT; i++) stromen.push(await verbindLive(mac));
  assert.equal(await stromen[0]!.dicht(), true);
  assert.equal(openLezers().length, MAX_PER_APPARAAT);
  for (const s of stromen.slice(1)) await s.stop();
});
