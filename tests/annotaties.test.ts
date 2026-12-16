// LZ-4: marking through the API. An agent marks on a quote; the server anchors it in the book
// itself, keeps one annotation per (book, cfi, author), and guards who may change what.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { importeer } from '../src/lib/server/import.ts';
import { alsAgent, koppelApparaat, ORIGIN, startOmgeving, verzoek } from './helpers/app.ts';
import { maakEpub } from './helpers/epub.ts';

let omgeving: ReturnType<typeof startOmgeving>;
let boek: string;
let apparaat: string;

before(async () => {
  omgeving = startOmgeving();
  ({
    boek: { id: boek },
  } = await importeer(await maakEpub({ titel: 'Markeerboek' })));
  apparaat = await koppelApparaat();
});
after(() => omgeving.stop());

const json = (body: unknown) => JSON.stringify(body);
const alsApparaat = (): Record<string, string> => ({ Authorization: `Bearer ${apparaat}` });

async function markeer(body: Record<string, unknown>, headers = alsAgent()) {
  return verzoek('/api/annotaties', {
    methode: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: json({ boek, ...body }),
  });
}

async function plaats(annotatie: string, body: Record<string, unknown>, headers = alsAgent()) {
  return verzoek(`/api/annotaties/${annotatie}/berichten`, {
    methode: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: json(body),
  });
}

test('an agent marks a quote: 201 with the CFI, the context and its own name', async () => {
  const res = await markeer({ citaat: { exact: 'altijd al gedeeld' }, noot: 'Mitsein.' });
  assert.equal(res.status, 201);
  const { annotatie, nieuw } = await res.json();
  assert.equal(nieuw, true);
  assert.equal(annotatie.sectie_idx, 1);
  assert.match(annotatie.cfi, /^epubcfi\(\/6\/4!.+\)$/);
  assert.deepEqual(annotatie.citaat, {
    exact: 'altijd al gedeeld',
    voor: 'is in-de-wereld-zijn, en die wereld is ',
    na: ' met anderen. Een “geworpen” bestaan ont',
  });
  assert.equal(annotatie.kleur, 'geel');
  assert.equal(annotatie.noot, 'Mitsein.');
  assert.equal(annotatie.auteur, 'agent:claude');
  assert.deepEqual(annotatie.berichten, []);
  // LZ-44: the address that opens the book on it, for a note or a document.
  assert.equal(annotatie.link, `${ORIGIN}/boek/${boek}?annotatie=${annotatie.id}`);

  // The same mark again, or the same id again: the existing one, nothing doubled.
  const nogEens = await markeer({ citaat: { exact: 'altijd  al\ngedeeld' }, noot: 'anders' });
  assert.equal(nogEens.status, 200);
  assert.equal((await nogEens.json()).annotatie.id, annotatie.id);
});

test('a client id makes a retry idempotent', async () => {
  const id = '6f0c2a43-6a51-4c55-9d0a-6a1e1f6c0a01';
  const eerst = await markeer({ id, citaat: { exact: 'De cyborg is een geval' } });
  assert.equal(eerst.status, 201);
  const weer = await markeer({ id, citaat: { exact: 'De cyborg is een geval' } });
  assert.equal(weer.status, 200);
  assert.equal((await weer.json()).annotatie.id, id);
});

test('straightened quotes and dashes anchor on the typographic text', async () => {
  const res = await markeer({ citaat: { exact: 'Een "geworpen" bestaan ontwerpt zich' } });
  assert.equal(res.status, 201);
  // Stored as the book has it.
  assert.equal((await res.json()).annotatie.citaat.exact, 'Een “geworpen” bestaan ontwerpt zich');
});

test('twice in the book: citaat_dubbel with candidates; voor or na picks one', async () => {
  const res = await markeer({ citaat: { exact: 'mens' } });
  assert.equal(res.status, 422);
  const { fout } = await res.json();
  assert.equal(fout.code, 'citaat_dubbel');
  assert.equal(fout.details.aantal, 2);
  assert.deepEqual(
    fout.details.kandidaten.map((k: { sectie: number; na: string }) => [k.sectie, k.na]),
    [
      [2, ' en machine, tussen dier en mens.'],
      [2, '.'],
    ],
  );
  const metNa = await markeer({ citaat: { exact: 'mens', na: 'en machine' } });
  assert.equal(metNa.status, 201);
  const metVoor = await markeer({ citaat: { exact: 'mens', voor: 'dier en' }, kleur: 'blauw' });
  assert.equal(metVoor.status, 201);
  assert.notEqual((await metNa.json()).annotatie.cfi, (await metVoor.json()).annotatie.cfi);

  const nergens = await markeer({ citaat: { exact: 'mens', voor: 'kat en' } });
  assert.equal((await nergens.json()).fout.code, 'citaat_dubbel');
});

test('the reader picks one of several by sending its CFI; a CFI of none is refused', async () => {
  const lijst = (
    await (await verzoek(`/api/boeken/${boek}/annotaties`, { headers: alsAgent() })).json()
  ).annotaties as { cfi: string; citaat: { exact: string }; citaat_na?: string }[];
  const tweede = lijst.filter((a) => a.citaat.exact === 'mens')[1]!;
  const res = await markeer({ citaat: { exact: 'mens' }, cfi: tweede.cfi }, alsApparaat());
  assert.equal(res.status, 201);
  const { annotatie } = await res.json();
  assert.equal(annotatie.cfi, tweede.cfi);
  assert.equal(annotatie.auteur, 'jaap');

  const fout = await markeer(
    { citaat: { exact: 'mens' }, cfi: 'epubcfi(/6/6!/4/2,/1:0,/1:4)' },
    alsApparaat(),
  );
  assert.equal((await fout.json()).fout.code, 'citaat_dubbel');
});

test('not found tells how far it matched; across sections is its own error', async () => {
  const res = await markeer({ citaat: { exact: 'Het Dasein is in-de-wereld-ZIJN' } });
  assert.equal(res.status, 422);
  const { fout } = await res.json();
  assert.equal(fout.code, 'citaat_niet_gevonden');
  assert.deepEqual(fout.details, { gevonden_tot: 27 });
  assert.match(fout.bericht, /eerste 27 tekens/);

  const over = await markeer({ citaat: { exact: 'telkens opnieuw. Tweede hoofdstuk' } });
  assert.equal((await over.json()).fout.code, 'citaat_over_secties');

  // sectie narrows the search: Dasein is not in section 2.
  const elders = await markeer({ citaat: { exact: 'Dasein' }, sectie: 2 });
  assert.equal((await elders.json()).fout.code, 'citaat_niet_gevonden');
  const geenSectie = await markeer({ citaat: { exact: 'Dasein' }, sectie: 9 });
  assert.equal(geenSectie.status, 404);
});

test('input is checked: colour, lengths, ids, a quote of only whitespace', async () => {
  const gevallen: [Record<string, unknown>, string][] = [
    [{ citaat: { exact: 'Dasein' }, kleur: 'oranje' }, 'kleur'],
    [{ citaat: { exact: 'x'.repeat(1001) } }, 'citaat.exact'],
    [{ citaat: { exact: 'Dasein', voor: 'x'.repeat(65) } }, 'citaat.voor'],
    [{ citaat: {} }, 'citaat.exact'],
    [{ citaat: { exact: 'Dasein' }, id: 'geen-uuid' }, 'id'],
    [{ citaat: { exact: 'Dasein' }, bijgewerkt_op: 'gisteren' }, 'bijgewerkt_op'],
    [{ citaat: { exact: ' \n ' } }, 'citaat.exact'],
  ];
  for (const [body, veld] of gevallen) {
    const res = await markeer(body);
    assert.equal(res.status, 400, veld);
    assert.ok(veld in (await res.json()).fout.details.velden, veld);
  }
  const vreemdBoek = await verzoek('/api/annotaties', {
    methode: 'POST',
    headers: { ...alsAgent(), 'Content-Type': 'application/json' },
    body: json({ boek: '00000000-0000-4000-8000-000000000000', citaat: { exact: 'x' } }),
  });
  assert.equal(vreemdBoek.status, 404);
});

test('an agent changes only its own annotations; the reader changes any', async () => {
  const { annotatie } = await (await markeer({ citaat: { exact: 'is in-de-wereld-zijn' } })).json();
  const patch = (headers: Record<string, string>, body: unknown) =>
    verzoek(`/api/annotaties/${annotatie.id}`, {
      methode: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: json(body),
    });
  assert.equal((await patch(alsAgent('codex'), { kleur: 'groen' })).status, 403);
  const eigen = await patch(alsAgent(), { noot: 'Zie §12.' });
  assert.equal(eigen.status, 200);
  const gewijzigd = (await eigen.json()).annotatie;
  assert.equal(gewijzigd.noot, 'Zie §12.');
  assert.equal(gewijzigd.link, `${ORIGIN}/boek/${boek}?annotatie=${annotatie.id}`);
  const lijst = await verzoek(`/api/boeken/${boek}/annotaties`, { headers: alsAgent() });
  const inLijst = (await lijst.json()).annotaties.find(
    (a: { id: string }) => a.id === annotatie.id,
  );
  assert.equal(inLijst.link, gewijzigd.link);
  const doorJaap = await patch(alsApparaat(), {
    kleur: 'roze',
    bijgewerkt_op: '2099-01-01T00:00:00.000Z',
  });
  assert.equal((await doorJaap.json()).annotatie.kleur, 'roze');

  // An older clock than the stored one: 409 with the current row.
  const oud = await patch(alsApparaat(), {
    kleur: 'paars',
    bijgewerkt_op: '2026-01-01T00:00:00.000Z',
  });
  assert.equal(oud.status, 409);
  const { fout } = await oud.json();
  assert.equal(fout.code, 'verouderd');
  assert.equal(fout.details.huidig.kleur, 'roze');

  assert.equal((await patch(alsAgent(), {})).status, 400);
  const weg = await verzoek(`/api/annotaties/${annotatie.id}`, {
    methode: 'DELETE',
    headers: alsAgent('codex'),
  });
  assert.equal(weg.status, 403);
});

test('a clock ahead of the server never locks a row: clamped for the reader, ignored for an agent', async () => {
  const toekomst = '9999-12-31T23:59:59.000Z';
  const voor = Date.now();
  const res = await markeer({
    citaat: { exact: 'een geval van grenzen' },
    bijgewerkt_op: toekomst,
  });
  assert.equal(res.status, 201);
  const { annotatie } = await res.json();
  assert.ok(Date.parse(annotatie.bijgewerkt_op) <= Date.now(), annotatie.bijgewerkt_op);
  const stuur = (methode: string, headers: Record<string, string>, body?: unknown, q = '') =>
    verzoek(`/api/annotaties/${annotatie.id}${q}`, {
      methode,
      headers: { ...headers, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: json(body) }),
    });

  // An agent's clock counts for nothing, ahead or behind: the server's own is stored.
  const agent = await stuur('PATCH', alsAgent(), { noot: 'n', bijgewerkt_op: toekomst });
  assert.equal(agent.status, 200);
  assert.ok(Date.parse((await agent.json()).annotatie.bijgewerkt_op) <= Date.now());
  const oud = await stuur('PATCH', alsAgent(), {
    noot: 'm',
    bijgewerkt_op: '2020-01-01T00:00:00.000Z',
  });
  assert.equal(oud.status, 200);
  assert.ok(Date.parse((await oud.json()).annotatie.bijgewerkt_op) >= voor);

  // The reader's clock is kept when it is behind and cut back to the server's when ahead.
  const vooruit = await stuur('PATCH', alsApparaat(), { kleur: 'blauw', bijgewerkt_op: toekomst });
  assert.equal(vooruit.status, 200);
  assert.ok(Date.parse((await vooruit.json()).annotatie.bijgewerkt_op) <= Date.now());

  // So the reader, writing with its own honest clock, still deletes the agent's annotation.
  const nu = encodeURIComponent(new Date(Date.now() + 5).toISOString());
  const weg = await stuur('DELETE', alsApparaat(), undefined, `?bijgewerkt_op=${nu}`);
  assert.equal(weg.status, 200);
});

test('a thread: the reader asks, an agent answers, then reacts; who may post what', async () => {
  const { annotatie } = await (
    await markeer({ citaat: { exact: 'ontwerpt zich naar zijn mogelijkheden' } })
  ).json();
  const vraag = await plaats(
    annotatie.id,
    { soort: 'vraag', tekst: 'Wat bedoelt hij met ontwerpen?' },
    alsApparaat(),
  );
  assert.equal(vraag.status, 201);
  assert.equal((await vraag.json()).bericht.auteur, 'jaap');

  let lijst = (
    await (await verzoek(`/api/boeken/${boek}/annotaties?sectie=1`, { headers: alsAgent() })).json()
  ).annotaties;
  assert.equal(lijst.find((a: { id: string }) => a.id === annotatie.id).open_vraag, true);

  const antwoord = await plaats(annotatie.id, {
    tekst: 'Entwurf: het Dasein is zijn mogelijkheden.',
  });
  assert.equal((await antwoord.json()).bericht.soort, 'antwoord');
  const daarna = await plaats(annotatie.id, { tekst: 'Zie ook §31.' });
  assert.equal((await daarna.json()).bericht.soort, 'reactie');

  lijst = (
    await (await verzoek(`/api/boeken/${boek}/annotaties?sectie=1`, { headers: alsAgent() })).json()
  ).annotaties;
  const draad = lijst.find((a: { id: string }) => a.id === annotatie.id);
  assert.equal(draad.open_vraag, false);
  assert.deepEqual(
    draad.berichten.map((b: { soort: string; auteur: string }) => [b.soort, b.auteur]),
    [
      ['vraag', 'jaap'],
      ['antwoord', 'agent:claude'],
      ['reactie', 'agent:claude'],
    ],
  );

  assert.equal((await plaats(annotatie.id, { soort: 'vraag', tekst: 'x' })).status, 403);
  assert.equal(
    (await plaats(annotatie.id, { soort: 'antwoord', tekst: 'x' }, alsApparaat())).status,
    403,
  );
  assert.equal((await plaats(annotatie.id, { soort: 'fout', tekst: 'x' })).status, 400);
  assert.equal((await plaats(annotatie.id, { tekst: '  ' })).status, 400);

  const id = '6f0c2a43-6a51-4c55-9d0a-6a1e1f6c0a02';
  assert.equal((await plaats(annotatie.id, { id, tekst: 'eens' })).status, 201);
  assert.equal((await plaats(annotatie.id, { id, tekst: 'eens' })).status, 200);
});

test('deleting: a tombstone with its thread, gone from the list, present in sync', async () => {
  const { annotatie } = await (await markeer({ citaat: { exact: 'tussen dier' } })).json();
  await plaats(annotatie.id, { tekst: 'Een grens.' });
  const res = await verzoek(`/api/annotaties/${annotatie.id}`, {
    methode: 'DELETE',
    headers: alsAgent(),
  });
  assert.equal(res.status, 200);
  const lijst = (
    await (await verzoek(`/api/boeken/${boek}/annotaties`, { headers: alsAgent() })).json()
  ).annotaties;
  assert.ok(!lijst.some((a: { id: string }) => a.id === annotatie.id));
  assert.equal(
    (await verzoek(`/api/annotaties/${annotatie.id}`, { methode: 'DELETE', headers: alsAgent() }))
      .status,
    404,
  );

  // Marking the same spot again is a new annotation; the tombstone freed it.
  assert.equal((await markeer({ citaat: { exact: 'tussen dier' } })).status, 201);

  const sync = await (await verzoek('/api/sync?sinds=0', { headers: alsApparaat() })).json();
  const weg = sync.annotaties.find((a: { id: string }) => a.id === annotatie.id);
  assert.ok(weg.verwijderd_op);
  assert.ok(
    sync.berichten
      .filter((b: { annotatie_id: string }) => b.annotatie_id === annotatie.id)
      .every((b: { verwijderd_op: string | null }) => b.verwijderd_op),
  );
});

test('sync pages through everything in seq order and ends on the counter', async () => {
  const alles = await (
    await verzoek('/api/sync?sinds=0&limiet=1000', { headers: alsApparaat() })
  ).json();
  assert.equal(alles.meer, false);
  const totaal = alles.boeken.length + alles.annotaties.length + alles.berichten.length;
  assert.ok(totaal > 5);

  let sinds = 0;
  let gezien = 0;
  let paginas = 0;
  for (;;) {
    const pagina = await (
      await verzoek(`/api/sync?sinds=${sinds}&limiet=2`, { headers: alsApparaat() })
    ).json();
    const rijen = [...pagina.boeken, ...pagina.annotaties, ...pagina.berichten];
    assert.ok(rijen.length <= 2);
    assert.ok(rijen.every((r: { seq: number }) => r.seq > sinds && r.seq <= pagina.seq));
    gezien += rijen.length;
    sinds = pagina.seq;
    paginas++;
    if (!pagina.meer) break;
  }
  assert.equal(gezien, totaal);
  assert.equal(sinds, alles.seq);
  assert.ok(paginas >= totaal / 2);
  assert.deepEqual(
    (await (await verzoek(`/api/sync?sinds=${sinds}`, { headers: alsApparaat() })).json())
      .annotaties,
    [],
  );

  // Only a device syncs.
  assert.equal((await verzoek('/api/sync', { headers: alsAgent() })).status, 403);
  assert.equal((await verzoek('/api/sync?limiet=0', { headers: alsApparaat() })).status, 400);
});

test('writing with the cookie still needs the own Origin', async () => {
  const res = await verzoek('/api/annotaties', {
    methode: 'POST',
    cookie: apparaat,
    headers: { 'Content-Type': 'application/json', Origin: 'https://elders.test' },
    body: json({ boek, citaat: { exact: 'Dasein' } }),
  });
  assert.equal(res.status, 403);
  const goed = await verzoek('/api/annotaties', {
    methode: 'POST',
    cookie: apparaat,
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: json({ boek, citaat: { exact: 'Het Dasein' } }),
  });
  assert.equal(goed.status, 201);
});
