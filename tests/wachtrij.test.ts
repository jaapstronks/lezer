// LZ-7: the offline write queue against the real API (in-process). Replay in order with the
// device clock, 409 → the server's row is taken over, a create sent twice with the same client
// id makes one annotation, a mark on an already marked place moves later rows to that
// annotation, and what stops a replay (no connection, 401, a server error) keeps the row.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { importeer } from '../src/lib/server/import.ts';
import { bouw, geheugenOpslag, type Opslag } from '../src/lib/offline/spiegel.ts';
import {
  haalOp,
  speelAf,
  teVervangen,
  verzoekVoor,
  type Actie,
  type Doe,
  type Verzoek,
} from '../src/lib/offline/wachtrij.ts';
import { alsAgent, koppelApparaat, startOmgeving, verzoek } from './helpers/app.ts';
import { maakEpub } from './helpers/epub.ts';

let omgeving: ReturnType<typeof startOmgeving>;
let boek: string;
let apparaat: string;
let opslag: Opslag;

before(async () => {
  omgeving = startOmgeving();
  ({
    boek: { id: boek },
  } = await importeer(await maakEpub({ titel: 'Wachtrijboek' })));
  apparaat = await koppelApparaat();
});
after(() => omgeving.stop());
beforeEach(() => {
  opslag = geheugenOpslag();
});

/** The device's HTTP call, as lib/offline/lokaal.ts makes it, against the in-process API. */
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

/** Records every request; `weg` decides per request whether the connection is gone. */
function meeluisteren(
  doe: Doe,
  weg: (v: Verzoek, nr: number) => 'voor' | 'na' | false = () => false,
) {
  const verzoeken: Verzoek[] = [];
  const omhulsel: Doe = async (v) => {
    const nr = verzoeken.push(v) - 1;
    const wanneer = weg(v, nr);
    if (wanneer === 'voor') throw new TypeError('Load failed');
    const antwoord = await doe(v);
    // The server did the work, the answer never arrived.
    if (wanneer === 'na') throw new TypeError('Load failed');
    return antwoord;
  };
  return { verzoeken, doe: omhulsel };
}

const tijd = (minutenGeleden: number) =>
  new Date(Date.now() - minutenGeleden * 60_000).toISOString();

const maak = (
  exact: string,
  id = crypto.randomUUID(),
  klok = tijd(5),
): Extract<Actie, { soort: 'maak' }> => ({
  soort: 'maak',
  id,
  boek,
  // Spine item 0 is the nav document; the chapters are 1 and 2 (tests/helpers/epub.ts).
  sectie: /cyborg|tussen/.test(exact) ? 2 : 1,
  citaat: { exact },
  // A unique quote: the server's own CFI wins (api.md § Annotatie maken).
  cfi: 'epubcfi(/6/2!/4/2/1:0)',
  kleur: 'geel',
  bijgewerkt_op: klok,
});

async function annotatiesOpServer() {
  const res = await verzoek(`/api/boeken/${boek}/annotaties`, { headers: alsAgent() });
  return (await res.json()).annotaties as {
    id: string;
    cfi: string;
    kleur: string;
    noot: string | null;
    citaat: { exact: string };
    berichten: { id: string; tekst: string; soort: string }[];
  }[];
}

async function verwijderAlles() {
  for (const a of await annotatiesOpServer())
    await verzoek(`/api/annotaties/${a.id}`, {
      methode: 'DELETE',
      headers: { Authorization: `Bearer ${apparaat}` },
    });
}

test('online the reader writes on the server clock; only a replay brings the device clock', () => {
  const actie = maak('in-de-wereld-zijn');
  assert.equal(
    (verzoekVoor(actie, false).json as { bijgewerkt_op?: string }).bijgewerkt_op,
    undefined,
  );
  assert.equal(
    (verzoekVoor(actie, true).json as { bijgewerkt_op?: string }).bijgewerkt_op,
    actie.bijgewerkt_op,
  );
  const weg: Actie = { soort: 'verwijder', id: actie.id, bijgewerkt_op: actie.bijgewerkt_op };
  assert.equal(verzoekVoor(weg, false).pad, `/api/annotaties/${actie.id}`);
  assert.match(verzoekVoor(weg, true).pad, /\?bijgewerkt_op=/);
});

test('replay sends the queue in order and empties it; the local copy holds the result', async () => {
  await verwijderAlles();
  const a = maak('in-de-wereld-zijn');
  await opslag.zetInRij(a);
  await opslag.zetInRij({
    soort: 'wijzig',
    id: a.id,
    noot: 'Offline noot',
    bijgewerkt_op: tijd(4),
  });
  await opslag.zetInRij({
    soort: 'bericht',
    id: crypto.randomUUID(),
    annotatie_id: a.id,
    tekst: 'Offline reactie',
    bijgewerkt_op: tijd(3),
  });
  // LZ-6: a question asked offline goes out as a question once there is a connection.
  await opslag.zetInRij({
    soort: 'bericht',
    id: crypto.randomUUID(),
    annotatie_id: a.id,
    tekst: 'Offline vraag',
    vraag: true,
    bijgewerkt_op: tijd(3),
  });
  const { verzoeken, doe } = meeluisteren(server);
  const stand = await speelAf(opslag, doe);
  assert.deepEqual(stand, { afgespeeld: 4, overgenomen: 0, verworpen: [], stop: null });
  assert.deepEqual(
    verzoeken.map((v) => v.methode),
    ['POST', 'PATCH', 'POST', 'POST'],
  );
  assert.deepEqual(await opslag.rij(), []);

  const [op] = await annotatiesOpServer();
  assert.equal(op?.id, a.id);
  assert.equal(op?.noot, 'Offline noot');
  assert.deepEqual(
    op?.berichten.map((b) => [b.tekst, b.soort]),
    [
      ['Offline reactie', 'reactie'],
      ['Offline vraag', 'vraag'],
    ],
  );
  // What the reader shows without page data: the copy the answers left behind.
  const getoond = bouw([], await opslag.spiegelVan(boek), [], boek);
  assert.equal(getoond[0]?.noot, 'Offline noot');
  assert.equal(getoond[0]?.berichten.length, 2);
});

test('a create whose answer got lost is sent again with the same id: one annotation', async () => {
  await verwijderAlles();
  const a = maak('altijd al gedeeld met anderen');
  await opslag.zetInRij(a);
  const eerst = meeluisteren(server, () => 'na');
  assert.equal((await speelAf(opslag, eerst.doe)).stop, 'netwerk');
  assert.equal((await opslag.rij()).length, 1, 'the row stays until the server answers');

  const { verzoeken, doe } = meeluisteren(server);
  const stand = await speelAf(opslag, doe);
  assert.equal(stand.afgespeeld, 1);
  assert.equal((verzoeken[0]!.json as { id: string }).id, a.id);
  assert.deepEqual(await opslag.rij(), []);
  const op = await annotatiesOpServer();
  assert.equal(op.length, 1);
  assert.equal(op[0]!.id, a.id);
});

test('409: a newer change on the server wins, the local change is dropped and replaced', async () => {
  await verwijderAlles();
  const a = maak('ontwerpt zich naar zijn mogelijkheden');
  await opslag.zetInRij(a);
  await speelAf(opslag, server);
  // Online on another device, later than the offline change below.
  const later = await verzoek(`/api/annotaties/${a.id}`, {
    methode: 'PATCH',
    headers: { Authorization: `Bearer ${apparaat}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ kleur: 'groen' }),
  });
  assert.equal(later.status, 200);

  await opslag.zetInRij({ soort: 'wijzig', id: a.id, kleur: 'roze', bijgewerkt_op: tijd(10) });
  const stand = await speelAf(opslag, server);
  assert.deepEqual(stand, { afgespeeld: 0, overgenomen: 1, verworpen: [], stop: null });
  assert.deepEqual(await opslag.rij(), []);
  assert.equal((await annotatiesOpServer())[0]!.kleur, 'groen');
  const getoond = bouw([], await opslag.spiegelVan(boek), [], boek);
  assert.equal(getoond[0]!.kleur, 'groen', 'the reader shows the server state');
});

test('marking a place that is already marked: later rows go to the existing annotation', async () => {
  await verwijderAlles();
  const eerst = maak('tussen mens en machine');
  await opslag.zetInRij(eerst);
  await speelAf(opslag, server);

  const tweede = maak('tussen mens en machine');
  await opslag.zetInRij(tweede);
  await opslag.zetInRij({ soort: 'wijzig', id: tweede.id, kleur: 'paars', bijgewerkt_op: tijd(1) });
  const stand = await speelAf(opslag, server);
  assert.equal(stand.afgespeeld, 2);
  const op = await annotatiesOpServer();
  assert.equal(op.length, 1);
  assert.equal(op[0]!.id, eerst.id);
  assert.equal(op[0]!.kleur, 'paars');
});

test('no connection, a server error and 401 stop the replay and keep the row', async () => {
  await verwijderAlles();
  await opslag.zetInRij(maak('De cyborg is een geval van grenzen'));
  assert.equal((await speelAf(opslag, meeluisteren(server, () => 'voor').doe)).stop, 'netwerk');
  assert.equal((await speelAf(opslag, async () => ({ status: 503, data: null }))).stop, 'server');
  assert.equal((await speelAf(opslag, async () => ({ status: 429, data: null }))).stop, 'server');
  const zonderSleutel: Doe = async ({ methode, pad, json }) => {
    const res = await verzoek(pad, {
      methode,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(json),
    });
    return { status: res.status, data: await res.json() };
  };
  assert.equal((await speelAf(opslag, zonderSleutel)).stop, 'niet_ingelogd');
  assert.equal((await opslag.rij()).length, 1);
  assert.equal((await annotatiesOpServer()).length, 0);
});

test('a write the server refuses for good is dropped and reported; the rest goes on', async () => {
  await verwijderAlles();
  await opslag.zetInRij(maak('Deze zin staat nergens in het boek'));
  await opslag.zetInRij({
    soort: 'wijzig',
    id: crypto.randomUUID(),
    kleur: 'blauw',
    bijgewerkt_op: tijd(1),
  });
  await opslag.zetInRij(maak('Het Dasein is'));
  const stand = await speelAf(opslag, server);
  assert.equal(stand.afgespeeld, 1);
  assert.deepEqual(
    stand.verworpen.map((v) => [v.status, v.code]),
    [
      [422, 'citaat_niet_gevonden'],
      [404, 'niet_gevonden'],
    ],
  );
  assert.deepEqual(await opslag.rij(), []);
  assert.equal((await annotatiesOpServer()).length, 1);
});

test('a queued reading position is replaced by a newer one for the same book', async () => {
  const positie = (cfi: string): Extract<Actie, { soort: 'positie' }> => ({
    soort: 'positie',
    boek,
    cfi,
    fractie: 0.5,
    bijgewerkt_op: tijd(1),
  });
  await opslag.zetInRij(positie('epubcfi(/6/2!/4/2/1:0)'));
  const rij = await opslag.rij();
  assert.equal(teVervangen(rij, positie('epubcfi(/6/4!/4/2/1:0)')), rij[0]!.nr);
  assert.equal(teVervangen(rij, { ...positie('x'), boek: crypto.randomUUID() }), null);
  assert.equal(teVervangen(rij, maak('x')), null);
});

test('sync fills the local copy page by page; a delete arrives as a tombstone', async () => {
  await verwijderAlles();
  for (const exact of ['Het Dasein is', 'tussen dier en mens', 'opnieuw'])
    await opslag.zetInRij(maak(exact));
  await speelAf(opslag, server);
  const kopie = geheugenOpslag();
  const pagina = meeluisteren(async (v) =>
    server({ ...v, pad: v.pad.replace('limiet=500', 'limiet=2') }),
  );
  assert.equal(await haalOp(kopie, pagina.doe), 'ok');
  assert.ok(pagina.verzoeken.length >= 2, 'more than one page');
  assert.equal(bouw([], await kopie.spiegelVan(boek), [], boek).length, 3);

  const [eerste] = await annotatiesOpServer();
  await verzoek(`/api/annotaties/${eerste!.id}`, {
    methode: 'DELETE',
    headers: { Authorization: `Bearer ${apparaat}` },
  });
  assert.equal(await haalOp(kopie, server), 'ok');
  assert.equal(bouw([], await kopie.spiegelVan(boek), [], boek).length, 2);
});

test('sync names the books deleted since the last time, once (LZ-79)', async () => {
  const { boek: weg } = await importeer(await maakEpub({ titel: 'Gaat weg' }));
  const gemeld: string[][] = [];
  const meld = async (ids: string[]) => void gemeld.push(ids);
  assert.equal(await haalOp(opslag, server, meld), 'ok');
  gemeld.length = 0;
  const res = await verzoek(`/api/boeken/${weg.id}`, {
    methode: 'DELETE',
    headers: { Authorization: `Bearer ${apparaat}` },
  });
  assert.equal(res.status, 200);
  assert.equal(await haalOp(opslag, server, meld), 'ok');
  assert.deepEqual(gemeld, [[weg.id]]);
  assert.equal(await haalOp(opslag, server, meld), 'ok');
  assert.equal(gemeld.length, 1);
});

test('sync without a connection or without a paired device says so', async () => {
  assert.equal(
    await haalOp(opslag, async () => {
      throw new TypeError('Load failed');
    }),
    'netwerk',
  );
  assert.equal(await haalOp(opslag, async () => ({ status: 401, data: null })), 'niet_ingelogd');
});

test('sync after a reset starts over from 0 with an empty copy', async () => {
  await opslag.bewaar({
    seq: 99,
    annotaties: [
      {
        id: crypto.randomUUID(),
        boek_id: boek,
        sectie_idx: 0,
        cfi: 'epubcfi(/6/2!/4/2/1:0)',
        citaat: { exact: 'oud', voor: '', na: '' },
        kleur: 'geel',
        noot: null,
        auteur: 'jaap',
        gemaakt_op: tijd(60),
        bijgewerkt_op: tijd(60),
        verwijderd_op: null,
        seq: 5,
      },
    ],
  });
  const verzoeken: string[] = [];
  const doe: Doe = async (v) => {
    verzoeken.push(v.pad);
    return verzoeken.length === 1
      ? { status: 200, data: { seq: 0, meer: true, reset: true, annotaties: [], berichten: [] } }
      : { status: 200, data: { seq: 7, meer: false, annotaties: [], berichten: [] } };
  };
  assert.equal(await haalOp(opslag, doe), 'ok');
  assert.deepEqual(verzoeken, ['/api/sync?sinds=99&limiet=500', '/api/sync?sinds=0&limiet=500']);
  assert.equal(await opslag.seq(), 7);
  assert.deepEqual((await opslag.spiegelVan(boek)).annotaties, []);
});
