// LZ-2: auth on every /api route (docs/reference/api.md § Auth). 401 without or with wrong
// credentials, 403 for a holder that may not, CSRF on cookie writes, pairing with its rate
// limit, and a server that refuses to start without proper tokens.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { leesConfig } from '../src/lib/server/config.ts';
import { db } from '../src/lib/server/db.ts';
import { importeer } from '../src/lib/server/import.ts';
import {
  AGENT_TOKEN,
  alsAgent,
  KOPPEL_TOKEN,
  koppelApparaat,
  ORIGIN,
  startOmgeving,
  verzoek,
} from './helpers/app.ts';
import { maakEpub } from './helpers/epub.ts';

let omgeving: ReturnType<typeof startOmgeving>;
let boekId: string;
let apparaat: string;

before(async () => {
  omgeving = startOmgeving();
  boekId = (await importeer(await maakEpub())).boek.id;
  apparaat = await koppelApparaat('MacBook');
});
after(() => omgeving.stop());

const ROUTES = () => [
  { methode: 'GET', pad: '/api/boeken', agent: true },
  { methode: 'POST', pad: '/api/boeken', agent: true },
  { methode: 'GET', pad: `/api/boeken/${boekId}`, agent: true },
  { methode: 'DELETE', pad: `/api/boeken/${GEEN}`, agent: true },
  { methode: 'GET', pad: '/api/prullenbak', agent: true },
  { methode: 'POST', pad: `/api/boeken/${boekId}/herstel`, agent: true },
  { methode: 'GET', pad: `/api/boeken/${boekId}/bestand`, agent: false },
  { methode: 'GET', pad: `/api/boeken/${boekId}/secties/1/tekst`, agent: true },
  { methode: 'GET', pad: '/api/zoek?q=dasein', agent: true },
  { methode: 'GET', pad: '/api/wie', agent: true },
  { methode: 'GET', pad: '/api/ai', agent: false },
  { methode: 'GET', pad: '/api/plank', agent: false },
  // LZ-4
  { methode: 'GET', pad: `/api/boeken/${boekId}/annotaties`, agent: true },
  { methode: 'POST', pad: '/api/annotaties', agent: true },
  { methode: 'PATCH', pad: `/api/annotaties/${GEEN}`, agent: true },
  { methode: 'DELETE', pad: `/api/annotaties/${GEEN}`, agent: true },
  { methode: 'POST', pad: `/api/annotaties/${GEEN}/berichten`, agent: true },
  { methode: 'GET', pad: '/api/sync', agent: false },
  // LZ-5
  { methode: 'PUT', pad: `/api/boeken/${boekId}/positie`, agent: false },
  { methode: 'GET', pad: `/api/boeken/${boekId}/posities`, agent: false },
  { methode: 'GET', pad: '/api/apparaten', agent: false },
  { methode: 'DELETE', pad: `/api/apparaten/${GEEN}`, agent: false },
  // LZ-8
  { methode: 'GET', pad: '/api/live', agent: false },
  { methode: 'POST', pad: '/api/live/open', agent: true },
  // LZ-6
  { methode: 'POST', pad: `/api/vraagtaken/${GEEN}/opnieuw`, agent: false },
  // LZ-26: an agent reads bookmarks, never sets or removes them.
  { methode: 'GET', pad: `/api/boeken/${boekId}/bladwijzers`, agent: true },
  { methode: 'POST', pad: '/api/bladwijzers', agent: false },
  { methode: 'DELETE', pad: `/api/bladwijzers/${GEEN}`, agent: false },
];
const GEEN = '00000000-0000-4000-8000-000000000000';

test('the server refuses to start without both tokens, with equal or short ones', () => {
  const lang = 'x'.repeat(32);
  const ander = 'y'.repeat(32);
  assert.throws(() => leesConfig({}), /required/);
  assert.throws(() => leesConfig({ LEZER_AGENT_TOKEN: lang }), /required/);
  assert.throws(() => leesConfig({ LEZER_PAIR_TOKEN: lang }), /required/);
  assert.throws(() => leesConfig({ LEZER_AGENT_TOKEN: lang, LEZER_PAIR_TOKEN: lang }), /differ/);
  assert.throws(
    () => leesConfig({ LEZER_AGENT_TOKEN: 'kort', LEZER_PAIR_TOKEN: ander }),
    /at least 32/,
  );
  const config = leesConfig({
    LEZER_AGENT_TOKEN: lang,
    LEZER_PAIR_TOKEN: ander,
    LEZER_DATA: '/tmp/x',
  });
  assert.equal(config.data, '/tmp/x');
  assert.ok(!JSON.stringify(config).includes(lang), 'only digests are kept');
});

test('every /api route answers 401 in the error shape without credentials', async () => {
  for (const r of ROUTES()) {
    const res = await verzoek(r.pad, { methode: r.methode });
    assert.equal(res.status, 401, `${r.methode} ${r.pad}`);
    const body = await res.json();
    assert.equal(body.fout.code, 'niet_ingelogd');
    assert.equal(typeof body.fout.bericht, 'string');
  }
  // An unknown /api path does not reveal itself without credentials either.
  assert.equal((await verzoek('/api/geheim')).status, 401);
});

test('every answer of the hook carries nosniff: a refusal, JSON and the EPUB itself', async () => {
  for (const res of [
    await verzoek('/api/boeken'),
    await verzoek('/api/geheim', { headers: alsAgent() }),
    await verzoek('/api/boeken', { headers: alsAgent() }),
    await verzoek(`/api/boeken/${boekId}/bestand`, { cookie: apparaat }),
  ])
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff', String(res.status));
});

test('wrong bearer tokens are 401: a guess, the pairing token, a malformed header', async () => {
  for (const kop of [
    `Bearer ${'z'.repeat(40)}`,
    `Bearer ${KOPPEL_TOKEN}`,
    `Bearer ${AGENT_TOKEN} extra`,
    `Basic ${AGENT_TOKEN}`,
    'Bearer ',
  ]) {
    const res = await verzoek('/api/boeken', { headers: { Authorization: kop } });
    assert.equal(res.status, 401, kop);
  }
});

test('the agent may manage the library but cannot download a book', async () => {
  for (const r of ROUTES()) {
    if (r.methode === 'POST') continue;
    const res = await verzoek(r.pad, { methode: r.methode, headers: alsAgent() });
    if (r.agent) assert.notEqual(res.status, 403, `${r.methode} ${r.pad}`);
    else {
      assert.equal(res.status, 403, `${r.methode} ${r.pad}`);
      assert.equal((await res.json()).fout.code, 'niet_toegestaan');
    }
  }
});

test('the agent name comes from X-Lezer-Agent, default claude, and must be well-formed', async () => {
  const wie = await verzoek('/api/wie', { headers: alsAgent('codex') });
  assert.deepEqual(await wie.json(), { houder: 'agent', naam: 'codex' });
  const standaard = await verzoek('/api/wie', {
    headers: { Authorization: `Bearer ${AGENT_TOKEN}` },
  });
  assert.deepEqual(await standaard.json(), { houder: 'agent', naam: 'claude' });
  const fout = await verzoek('/api/wie', { headers: alsAgent('Claude Code') });
  assert.equal(fout.status, 400);
});

test('a paired device may do everything, by bearer or by cookie', async () => {
  const wie = await verzoek('/api/wie', { headers: { Authorization: `Bearer ${apparaat}` } });
  assert.deepEqual(await wie.json(), { houder: 'apparaat', naam: 'MacBook' });
  const bestand = await verzoek(`/api/boeken/${boekId}/bestand`, { cookie: apparaat });
  assert.equal(bestand.status, 200);
  assert.equal(bestand.headers.get('content-type'), 'application/epub+zip');
  assert.match(bestand.headers.get('cache-control')!, /private.*immutable/);
  const etag = bestand.headers.get('etag')!;
  const opnieuw = await verzoek(`/api/boeken/${boekId}/bestand`, {
    cookie: apparaat,
    headers: { 'If-None-Match': etag },
  });
  assert.equal(opnieuw.status, 304);
});

test('a cookie write needs our own Origin; a bearer write does not', async () => {
  const { boek } = await importeer(await maakEpub({ titel: 'CSRF-doelwit' }));
  const zonder = await verzoek(`/api/boeken/${boek.id}`, { methode: 'DELETE', cookie: apparaat });
  assert.equal(zonder.status, 403);
  const vreemd = await verzoek(`/api/boeken/${boek.id}`, {
    methode: 'DELETE',
    cookie: apparaat,
    headers: { Origin: 'https://evil.test' },
  });
  assert.equal(vreemd.status, 403);
  const eigen = await verzoek(`/api/boeken/${boek.id}`, {
    methode: 'DELETE',
    cookie: apparaat,
    headers: { Origin: ORIGIN },
  });
  assert.equal(eigen.status, 200);
  // Reading with the cookie needs no Origin.
  assert.equal((await verzoek('/api/boeken', { cookie: apparaat })).status, 200);
});

test('pairing sets an HttpOnly, SameSite=Strict cookie and stores only a hash', async () => {
  const res = await verzoek('/api/koppel', {
    methode: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ token: KOPPEL_TOKEN, naam: '  iPad  ' }),
  });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.apparaat.naam, 'iPad');
  assert.ok(!('geheim' in body.apparaat), 'the secret never appears in the body');
  const cookie = res.gezetteCookies.lezer_apparaat!;
  assert.equal(cookie.opties.httpOnly, true);
  assert.equal(cookie.opties.secure, true);
  assert.equal(cookie.opties.sameSite, 'strict');
  assert.equal(cookie.opties.maxAge, 400 * 24 * 60 * 60);
  const rij = db()
    .prepare('SELECT geheim_hash FROM apparaten WHERE id = ?')
    .get(body.apparaat.id) as { geheim_hash: string };
  assert.notEqual(rij.geheim_hash, cookie.waarde);
  assert.match(rij.geheim_hash, /^[0-9a-f]{64}$/);
});

test('pairing refuses a wrong token, a foreign Origin, and a sixth attempt within a minute', async () => {
  const { vergeetKoppelpogingen } = await import('../src/lib/server/auth.ts');
  vergeetKoppelpogingen();
  const poging = (token: string, origin = ORIGIN) =>
    verzoek('/api/koppel', {
      methode: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ token, naam: 'Dief' }),
    });
  assert.equal((await poging(KOPPEL_TOKEN, 'https://evil.test')).status, 403);
  for (let i = 0; i < 5; i++) assert.equal((await poging('geraden-token')).status, 401);
  const zesde = await poging(KOPPEL_TOKEN);
  assert.equal(zesde.status, 429);
  assert.equal((await zesde.json()).fout.code, 'te_vaak');
  vergeetKoppelpogingen();
});

test('a revoked device is 401 again', async () => {
  const geheim = await koppelApparaat('Kwijt');
  assert.equal((await verzoek('/api/wie', { cookie: geheim })).status, 200);
  db()
    .prepare("UPDATE apparaten SET ingetrokken_op = '2026-11-30T00:00:00.000Z' WHERE naam = ?")
    .run('Kwijt');
  assert.equal((await verzoek('/api/wie', { cookie: geheim })).status, 401);
});

test('revoking this very device with its cookie deletes the cookie; another device or a bearer does not', async () => {
  const wie = async (geheim: string) =>
    (await (await verzoek('/api/wie', { cookie: geheim })).json()) as { naam: string };
  const lijst = async (geheim: string) =>
    (
      (await (await verzoek('/api/apparaten', { cookie: geheim })).json()) as {
        dit_apparaat: string;
      }
    ).dit_apparaat;
  const zelf = await koppelApparaat('Zelf');
  const ander = await koppelApparaat('Ander');
  const anderId = await lijst(ander);
  const intrekken = (id: string, o: { cookie?: string; headers?: Record<string, string> }) =>
    verzoek(`/api/apparaten/${id}`, {
      methode: 'DELETE',
      ...o,
      headers: { Origin: ORIGIN, ...o.headers },
    });
  const elders = await intrekken(anderId, { cookie: zelf });
  assert.equal(elders.status, 200);
  assert.equal(elders.gezetteCookies.lezer_apparaat, undefined, 'another device: cookie stays');
  assert.equal((await wie(zelf)).naam, 'Zelf');
  const eigen = await intrekken(await lijst(zelf), { cookie: zelf });
  assert.equal(eigen.status, 200);
  const weg = eigen.gezetteCookies.lezer_apparaat!;
  assert.equal(weg.waarde, '');
  assert.equal(weg.opties.maxAge, 0);
  assert.equal(weg.opties.path, '/');
  assert.equal(weg.opties.sameSite, 'strict');
  // By bearer there is no cookie to delete.
  const bearer = await koppelApparaat('Bearer');
  const viaBearer = await intrekken(await lijst(bearer), {
    headers: { Authorization: `Bearer ${bearer}` },
  });
  assert.equal(viaBearer.status, 200);
  assert.equal(viaBearer.gezetteCookies.lezer_apparaat, undefined);
});

test('an unknown /api path with credentials is 404 in the error shape', async () => {
  const res = await verzoek('/api/bestaat-niet', { headers: alsAgent() });
  assert.equal(res.status, 404);
  assert.equal((await res.json()).fout.code, 'niet_gevonden');
});

test('an encoded /api path is judged like /api itself, never past the hook', async () => {
  // SvelteKit routes /%61pi/wie to /api/wie while event.url.pathname stays encoded (review N1).
  for (const pad of ['/%61pi/wie', '/%61%70%69/wie', '/api/%77ie', '/%61pi/bestaat-niet']) {
    const zonder = await verzoek(pad);
    assert.equal(zonder.status, 401, `${pad} without credentials`);
    assert.equal((await zonder.json()).fout.code, 'niet_ingelogd');
  }
  const met = await verzoek('/%61pi/wie', { headers: alsAgent() });
  assert.equal(met.status, 200);
  assert.deepEqual(await met.json(), { houder: 'agent', naam: 'claude' });
  const onbekend = await verzoek('/%61pi/bestaat-niet', { headers: alsAgent() });
  assert.equal(onbekend.status, 404);
  // The CSRF check holds on the encoded path too.
  const geheim = await koppelApparaat('Omweg');
  const res = await verzoek('/%61pi/boeken', {
    methode: 'POST',
    cookie: geheim,
    headers: { Origin: 'https://kwaad.example', 'Content-Type': 'application/epub+zip' },
    body: new Uint8Array(10),
  });
  assert.equal(res.status, 403);
  // The open pairing route stays open when encoded, and still checks its token.
  const koppel = await verzoek('/%61pi/koppel', {
    methode: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://lezer.test' },
    body: JSON.stringify({ token: 'fout', naam: 'x' }),
  });
  assert.equal(koppel.status, 401);
});
