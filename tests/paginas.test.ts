// LZ-11: "every page needs a paired device" is the hook's job, not a convention per page. Outside
// /api the hook lets a route through only with the device cookie, except /koppel and /health; /api
// keeps its own auth. A route nobody wrote a check for (a new page, layout load, form action or
// endpoint) is closed by default.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { isRedirect } from '@sveltejs/kit';
import { OPEN_PAGINAS } from '../src/lib/server/pagina.ts';
import { alsAgent, koppelApparaat, ORIGIN, startOmgeving, verzoek } from './helpers/app.ts';

let omgeving: ReturnType<typeof startOmgeving>;
let apparaat: string;

before(async () => {
  omgeving = startOmgeving();
  apparaat = await koppelApparaat('iPhone');
});
after(() => omgeving.stop());

interface Uitkomst {
  /** Where the hook redirected to, or null when it let the request through. */
  naar: string | null;
  /** The redirect as a response of the hook itself (not thrown for SvelteKit to answer). */
  antwoord: Response | null;
  /** A refusal (not a redirect) by the hook itself, such as a 403 for a foreign Origin. */
  geweigerd: Response | null;
  locals: App.Locals;
}

/**
 * Runs the hook for a route outside /api with a resolve that only records it was reached, so the
 * route's own code (its load, its vereisApparaat) cannot be what closes it.
 */
async function pagina(
  route: string | null,
  pad: string,
  opties: {
    cookie?: string;
    headers?: Record<string, string>;
    methode?: string;
    remote?: boolean;
  } = {},
): Promise<Uitkomst> {
  const { handle } = await import('../src/hooks.server.ts');
  const url = new URL(pad, ORIGIN);
  const event = {
    request: new Request(url, { method: opties.methode ?? 'GET', headers: opties.headers ?? {} }),
    url,
    params: {},
    route: { id: route },
    isRemoteRequest: opties.remote ?? false,
    locals: {} as App.Locals,
    cookies: {
      get: (naam: string) => (naam === 'lezer_apparaat' ? opties.cookie : undefined),
    },
  };
  try {
    const res = await handle({
      event: event as never,
      resolve: (async () => new Response('doorgelaten')) as never,
    });
    if (res.status === 303)
      return {
        naar: res.headers.get('location'),
        antwoord: res,
        geweigerd: null,
        locals: event.locals,
      };
    if (res.status !== 200)
      return { naar: null, antwoord: null, geweigerd: res, locals: event.locals };
    assert.equal(await res.text(), 'doorgelaten');
    return { naar: null, antwoord: null, geweigerd: null, locals: event.locals };
  } catch (fout) {
    if (!isRedirect(fout)) throw fout;
    assert.equal(fout.status, 303);
    return { naar: fout.location, antwoord: null, geweigerd: null, locals: event.locals };
  }
}

test('the open routes outside /api are exactly /koppel and /health', () => {
  // Adding one is a decision about the auth boundary: it changes this test on purpose.
  assert.deepEqual([...OPEN_PAGINAS].sort(), ['/health', '/koppel']);
});

test('/koppel is open without a cookie', async () => {
  const { naar } = await pagina('/koppel', '/koppel?terug=%2Fapparaten');
  assert.equal(naar, null);
});

test('/health is open without a cookie', async () => {
  assert.equal((await pagina('/health', '/health')).naar, null);
  assert.equal((await pagina('/health', '/health', { methode: 'HEAD' })).naar, null);
});

test('/api keeps its own auth: a 401 in JSON, not a redirect to /koppel', async () => {
  const res = await verzoek('/api/wie');
  assert.equal(res.status, 401);
  assert.equal((await res.json()).fout.code, 'niet_ingelogd');
  assert.equal((await verzoek('/api/boeken', { headers: alsAgent() })).status, 200);
});

test('a new route without a check of its own is closed: redirect to /koppel with the way back', async () => {
  // /nieuw exists nowhere in src/routes: it stands for the page, layout load, form action or
  // endpoint someone adds later and forgets to guard.
  assert.equal((await pagina('/nieuw', '/nieuw')).naar, '/koppel?terug=%2Fnieuw');
  assert.equal(
    (await pagina('/nieuw', '/nieuw', { methode: 'POST' })).naar,
    '/koppel?terug=%2Fnieuw',
  );
  assert.equal((await pagina('/', '/')).naar, '/koppel');
  assert.equal(
    (await pagina('/boek/[id]', '/boek/abc?annotatie=x')).naar,
    `/koppel?terug=${encodeURIComponent('/boek/abc?annotatie=x')}`,
  );
});

test('an unknown path is closed too: no 404 page without a device', async () => {
  assert.equal((await pagina(null, '/bestaat-niet')).naar, '/koppel?terug=%2Fbestaat-niet');
});

test('a path SvelteKit cannot decode is closed with a response, not a thrown redirect', async () => {
  // respond() calls the hook for such a path outside the try that answers a thrown redirect:
  // thrown, it would be a 500 for anyone who types /%zz.
  const { naar, antwoord } = await pagina(null, '/%zz');
  assert.equal(naar, '/koppel?terug=%2F%25zz');
  assert.ok(antwoord, 'answered by the hook itself');
  assert.equal(antwoord.headers.get('x-content-type-options'), 'nosniff');
  assert.ok((await pagina(null, '/%E0%A4%A')).antwoord);
  // An escaped percent sign is not malformed: SvelteKit decodes around it.
  assert.equal((await pagina(null, '/100%25')).antwoord, null);
});

test("a remote function call is never open: its route id is the client's own claim", async () => {
  // SvelteKit sets event.url and route.id of a remote call from the x-sveltekit-pathname header,
  // so /koppel, /health or /api/koppel there must not open it.
  for (const route of ['/koppel', '/health', '/api/koppel', '/api/wie', null])
    assert.match(
      (await pagina(route, route ?? '/_app/remote/abc/def', { remote: true })).naar ?? '',
      /^\/koppel/,
      String(route),
    );
  // Not with a bearer token either, also when it claims an /api route.
  assert.match(
    (await pagina('/api/wie', '/api/wie', { remote: true, headers: alsAgent() })).naar ?? '',
    /^\/koppel/,
  );
  const { naar, locals } = await pagina('/koppel', '/koppel', { remote: true, cookie: apparaat });
  assert.equal(naar, null);
  assert.equal(locals.houder?.soort, 'apparaat');
});

test('a wrong cookie or a bearer token does not open a page', async () => {
  assert.equal(
    (await pagina('/nieuw', '/nieuw', { cookie: 'fout' })).naar,
    '/koppel?terug=%2Fnieuw',
  );
  // An agent reads books through /api, never through the reader's pages.
  assert.equal(
    (await pagina('/nieuw', '/nieuw', { headers: alsAgent() })).naar,
    '/koppel?terug=%2Fnieuw',
  );
  assert.equal(
    (await pagina('/nieuw', '/nieuw', { headers: { Authorization: `Bearer ${apparaat}` } })).naar,
    '/koppel?terug=%2Fnieuw',
  );
});

test('a paired device gets through, with locals.houder set for the route', async () => {
  const { naar, locals } = await pagina('/nieuw', '/nieuw', { cookie: apparaat });
  assert.equal(naar, null);
  assert.equal(locals.houder?.soort, 'apparaat');
  assert.equal(locals.houder?.soort === 'apparaat' && locals.houder.naam, 'iPhone');
});

test('outside /api a write with the cookie needs our own Origin, as under /api (LZ-17)', async () => {
  // /nieuw stands for a future +server.ts that writes with the device cookie and takes JSON:
  // SvelteKit checks the Origin only for form content, and SameSite=Strict lets a page of another
  // service on the same host name through. A remote function call (a JSON POST) is the same case.
  const json = (origin?: string) => ({
    cookie: apparaat,
    methode: 'POST',
    headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) },
  });
  for (const opties of [json('https://elders.test'), json('https://lezer.test:8443'), json()]) {
    const { naar, geweigerd, locals } = await pagina('/nieuw', '/nieuw', opties);
    assert.equal(naar, null);
    assert.ok(geweigerd, 'refused by the hook');
    assert.equal(geweigerd.status, 403);
    assert.equal((await geweigerd.json()).fout.code, 'niet_toegestaan');
    assert.equal(geweigerd.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(locals.houder, undefined);
  }
  for (const methode of ['PUT', 'PATCH', 'DELETE'])
    assert.equal(
      (await pagina('/nieuw', '/nieuw', { ...json('https://elders.test'), methode })).geweigerd
        ?.status,
      403,
      methode,
    );
  const remote = await pagina('/koppel', '/koppel', {
    ...json('https://elders.test'),
    remote: true,
  });
  assert.equal(remote.geweigerd?.status, 403);
  // Our own Origin gets through, with the holder set.
  const eigen = await pagina('/nieuw', '/nieuw', json(ORIGIN));
  assert.equal(eigen.geweigerd, null);
  assert.equal(eigen.naar, null);
  assert.equal(eigen.locals.houder?.soort, 'apparaat');
  // Reading needs no Origin; neither does a write without a valid cookie (nothing to forge).
  assert.equal((await pagina('/nieuw', '/nieuw', { cookie: apparaat })).geweigerd, null);
  assert.equal(
    (await pagina('/nieuw', '/nieuw', { ...json('https://elders.test'), cookie: 'fout' })).naar,
    '/koppel?terug=%2Fnieuw',
  );
  // /koppel stays open without a cookie, also for a write from elsewhere: SvelteKit's own form
  // check and /api/koppel's Origin check are what guard pairing.
  assert.equal((await pagina('/koppel', '/koppel', { methode: 'POST' })).geweigerd, null);
});

test('the open routes exist, so the exceptions are not stale', () => {
  const routes = new Set<string>();
  const loop = (map: string): void => {
    for (const item of readdirSync(map, { withFileTypes: true })) {
      if (item.isDirectory()) loop(join(map, item.name));
      else if (/^\+(page|server)\./.test(item.name))
        routes.add(map.slice('src/routes'.length) || '/');
    }
  };
  loop('src/routes');
  for (const route of OPEN_PAGINAS) assert.ok(routes.has(route), route);
});
