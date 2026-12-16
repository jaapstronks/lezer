// LZ-5: reading position per device, the device list, and both in sync.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { importeer } from '../src/lib/server/import.ts';
import { alsAgent, koppelApparaat, ORIGIN, startOmgeving, verzoek } from './helpers/app.ts';
import { maakEpub } from './helpers/epub.ts';

let omgeving: ReturnType<typeof startOmgeving>;
let boek: string;
let iphone: string;
let mac: string;

before(async () => {
  omgeving = startOmgeving();
  ({
    boek: { id: boek },
  } = await importeer(await maakEpub({ titel: 'Positieboek' })));
  iphone = await koppelApparaat('iPhone');
  mac = await koppelApparaat('MacBook');
});
after(() => omgeving.stop());

const CFI = 'epubcfi(/6/4!/4/2,/1:0,/1:10)';

function zet(geheim: string, body: Record<string, unknown>, extra: Record<string, string> = {}) {
  return verzoek(`/api/boeken/${boek}/positie`, {
    methode: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${geheim}`, ...extra },
    body: JSON.stringify(body),
  });
}

test('each device keeps its own position; the list is newest first with the device name', async () => {
  const eerst = await zet(iphone, { cfi: CFI, fractie: 0.47 });
  assert.equal(eerst.status, 200);
  const { positie } = await eerst.json();
  assert.equal(positie.apparaat_naam, 'iPhone');
  assert.equal(positie.fractie, 0.47);
  assert.equal(positie.cfi, CFI);

  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await zet(mac, { cfi: CFI, fractie: 0.1 })).status, 200);
  const lijst = await verzoek(`/api/boeken/${boek}/posities`, {
    headers: { Authorization: `Bearer ${iphone}` },
  });
  const { posities } = await lijst.json();
  assert.deepEqual(
    posities.map((p: { apparaat_naam: string }) => p.apparaat_naam),
    ['MacBook', 'iPhone'],
  );

  // Overwriting keeps one row per device.
  assert.equal((await zet(iphone, { cfi: CFI, fractie: 0.5 })).status, 200);
  const opnieuw = await (
    await verzoek(`/api/boeken/${boek}/posities`, { headers: { Authorization: `Bearer ${mac}` } })
  ).json();
  assert.equal(opnieuw.posities.length, 2);
  assert.equal(opnieuw.posities[0].fractie, 0.5);
});

test('a device clock is judged like an annotation: older is 409, the future is capped', async () => {
  const oud = await zet(iphone, { cfi: CFI, fractie: 0.2, bijgewerkt_op: '2020-01-01T00:00:00Z' });
  assert.equal(oud.status, 409);
  const fout = await oud.json();
  assert.equal(fout.fout.code, 'verouderd');
  assert.equal(fout.fout.details.huidig.fractie, 0.5);

  const toekomst = await zet(iphone, {
    cfi: CFI,
    fractie: 0.6,
    bijgewerkt_op: '9999-12-31T23:59:59.000Z',
  });
  const { positie } = await toekomst.json();
  assert.ok(Date.parse(positie.bijgewerkt_op) <= Date.now(), 'never stored ahead of the server');
  // So a later write without a clock still lands.
  assert.equal((await zet(iphone, { cfi: CFI, fractie: 0.61 })).status, 200);
});

test('invalid positions are 400, an unknown book 404, an agent 403', async () => {
  const fout = await zet(iphone, { cfi: 'hoofdstuk 3', fractie: 2 });
  assert.equal(fout.status, 400);
  assert.deepEqual(Object.keys((await fout.json()).fout.details.velden).sort(), ['cfi', 'fractie']);
  const onbekend = await verzoek('/api/boeken/bestaat-niet/positie', {
    methode: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${iphone}` },
    body: JSON.stringify({ cfi: CFI, fractie: 0 }),
  });
  assert.equal(onbekend.status, 404);
  const agent = await verzoek(`/api/boeken/${boek}/positie`, {
    methode: 'PUT',
    headers: { ...alsAgent(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ cfi: CFI, fractie: 0 }),
  });
  assert.equal(agent.status, 403);
});

test('positions travel in sync', async () => {
  const res = await verzoek('/api/sync?sinds=0', { headers: { Authorization: `Bearer ${mac}` } });
  const pagina = await res.json();
  assert.equal(pagina.posities.length, 2);
  for (const p of pagina.posities) assert.ok(p.seq <= pagina.seq);
  const laatste = Math.max(...pagina.posities.map((p: { seq: number }) => p.seq));
  const verder = await (
    await verzoek(`/api/sync?sinds=${laatste}`, { headers: { Authorization: `Bearer ${mac}` } })
  ).json();
  assert.equal(verder.posities.length, 0);
});

test('devices are listed and revoked; a revoked one is locked out at once, its name stays', async () => {
  const kwijt = await koppelApparaat('Oude iPad');
  const lijst = await verzoek('/api/apparaten', { cookie: iphone });
  const { apparaten, dit_apparaat } = await lijst.json();
  assert.deepEqual(
    apparaten.map((a: { naam: string }) => a.naam),
    ['iPhone', 'MacBook', 'Oude iPad'],
  );
  assert.equal(apparaten.find((a: { id: string }) => a.id === dit_apparaat).naam, 'iPhone');
  assert.ok(!JSON.stringify(apparaten).includes('hash'), 'no secret hashes in the list');

  const ipad = apparaten.find((a: { naam: string }) => a.naam === 'Oude iPad');
  // With the cookie, a write needs our own Origin (CSRF).
  const vreemd = await verzoek(`/api/apparaten/${ipad.id}`, {
    methode: 'DELETE',
    cookie: iphone,
    headers: { Origin: 'https://elders.test' },
  });
  assert.equal(vreemd.status, 403);
  const weg = await verzoek(`/api/apparaten/${ipad.id}`, {
    methode: 'DELETE',
    cookie: iphone,
    headers: { Origin: ORIGIN },
  });
  assert.equal(weg.status, 200);
  assert.equal((await verzoek('/api/wie', { cookie: kwijt })).status, 401);
  const nogEens = await verzoek(`/api/apparaten/${ipad.id}`, {
    methode: 'DELETE',
    cookie: iphone,
    headers: { Origin: ORIGIN },
  });
  assert.equal(nogEens.status, 404);
  const na = await (await verzoek('/api/apparaten', { cookie: iphone })).json();
  assert.equal(na.apparaten.length, 2);
});
