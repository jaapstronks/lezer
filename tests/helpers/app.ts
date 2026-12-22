// The API in-process for tests: hooks.server.ts handle plus the route modules, with a fake
// RequestEvent. Each test file gets its own LEZER_DATA in a temporary directory.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vergeetKoppelpogingen } from '../../src/lib/server/auth.ts';
import { vergeetConfig } from '../../src/lib/server/config.ts';
import { sluitDb } from '../../src/lib/server/db.ts';

export const AGENT_TOKEN = 'agent-token-voor-tests-0123456789abcdef';
export const KOPPEL_TOKEN = 'koppel-token-voor-tests-0123456789abcdef';
export const ORIGIN = 'https://lezer.test';

type Handler = (event: unknown) => Promise<Response>;
type Module = Record<string, Handler | undefined>;

const ROUTES: { id: string; patroon: RegExp; laad: () => Promise<Module> }[] = [
  {
    id: '/api/prullenbak',
    patroon: /^\/api\/prullenbak$/,
    laad: () => import('../../src/routes/api/prullenbak/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/boeken/[id]/herstel',
    patroon: /^\/api\/boeken\/(?<id>[^/]+)\/herstel$/,
    laad: () => import('../../src/routes/api/boeken/[id]/herstel/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/boeken',
    patroon: /^\/api\/boeken$/,
    laad: () => import('../../src/routes/api/boeken/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/boeken/[id]',
    patroon: /^\/api\/boeken\/(?<id>[^/]+)$/,
    laad: () => import('../../src/routes/api/boeken/[id]/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/boeken/[id]/bestand',
    patroon: /^\/api\/boeken\/(?<id>[^/]+)\/bestand$/,
    laad: () => import('../../src/routes/api/boeken/[id]/bestand/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/boeken/[id]/omslag',
    patroon: /^\/api\/boeken\/(?<id>[^/]+)\/omslag$/,
    laad: () => import('../../src/routes/api/boeken/[id]/omslag/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/boeken/[id]/secties/[idx]/tekst',
    patroon: /^\/api\/boeken\/(?<id>[^/]+)\/secties\/(?<idx>[^/]+)\/tekst$/,
    laad: () =>
      import('../../src/routes/api/boeken/[id]/secties/[idx]/tekst/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/boeken/[id]/annotaties',
    patroon: /^\/api\/boeken\/(?<id>[^/]+)\/annotaties$/,
    laad: () => import('../../src/routes/api/boeken/[id]/annotaties/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/boeken/[id]/inhoud',
    patroon: /^\/api\/boeken\/(?<id>[^/]+)\/inhoud$/,
    laad: () => import('../../src/routes/api/boeken/[id]/inhoud/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/boeken/[id]/positie',
    patroon: /^\/api\/boeken\/(?<id>[^/]+)\/positie$/,
    laad: () => import('../../src/routes/api/boeken/[id]/positie/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/boeken/[id]/posities',
    patroon: /^\/api\/boeken\/(?<id>[^/]+)\/posities$/,
    laad: () => import('../../src/routes/api/boeken/[id]/posities/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/boeken/[id]/bladwijzers',
    patroon: /^\/api\/boeken\/(?<id>[^/]+)\/bladwijzers$/,
    laad: () =>
      import('../../src/routes/api/boeken/[id]/bladwijzers/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/bladwijzers',
    patroon: /^\/api\/bladwijzers$/,
    laad: () => import('../../src/routes/api/bladwijzers/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/bladwijzers/[id]',
    patroon: /^\/api\/bladwijzers\/(?<id>[^/]+)$/,
    laad: () => import('../../src/routes/api/bladwijzers/[id]/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/apparaten',
    patroon: /^\/api\/apparaten$/,
    laad: () => import('../../src/routes/api/apparaten/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/apparaten/[id]',
    patroon: /^\/api\/apparaten\/(?<id>[^/]+)$/,
    laad: () => import('../../src/routes/api/apparaten/[id]/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/annotaties',
    patroon: /^\/api\/annotaties$/,
    laad: () => import('../../src/routes/api/annotaties/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/annotaties/[id]',
    patroon: /^\/api\/annotaties\/(?<id>[^/]+)$/,
    laad: () => import('../../src/routes/api/annotaties/[id]/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/annotaties/[id]/berichten',
    patroon: /^\/api\/annotaties\/(?<id>[^/]+)\/berichten$/,
    laad: () =>
      import('../../src/routes/api/annotaties/[id]/berichten/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/sync',
    patroon: /^\/api\/sync$/,
    laad: () => import('../../src/routes/api/sync/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/zoek',
    patroon: /^\/api\/zoek$/,
    laad: () => import('../../src/routes/api/zoek/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/plank',
    patroon: /^\/api\/plank$/,
    laad: () => import('../../src/routes/api/plank/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/ai',
    patroon: /^\/api\/ai$/,
    laad: () => import('../../src/routes/api/ai/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/wie',
    patroon: /^\/api\/wie$/,
    laad: () => import('../../src/routes/api/wie/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/live',
    patroon: /^\/api\/live$/,
    laad: () => import('../../src/routes/api/live/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/live/open',
    patroon: /^\/api\/live\/open$/,
    laad: () => import('../../src/routes/api/live/open/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/instellingen/vraagmodel',
    patroon: /^\/api\/instellingen\/vraagmodel$/,
    laad: () =>
      import('../../src/routes/api/instellingen/vraagmodel/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/instellingen/opzoekmodel',
    patroon: /^\/api\/instellingen\/opzoekmodel$/,
    laad: () =>
      import('../../src/routes/api/instellingen/opzoekmodel/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/opzoeken',
    patroon: /^\/api\/opzoeken$/,
    laad: () => import('../../src/routes/api/opzoeken/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/vraagtaken/[id]/opnieuw',
    patroon: /^\/api\/vraagtaken\/(?<id>[^/]+)\/opnieuw$/,
    laad: () =>
      import('../../src/routes/api/vraagtaken/[id]/opnieuw/+server.ts') as Promise<Module>,
  },
  {
    id: '/api/koppel',
    patroon: /^\/api\/koppel$/,
    laad: () => import('../../src/routes/api/koppel/+server.ts') as Promise<Module>,
  },
];

export interface Opties {
  methode?: string;
  body?: BodyInit;
  headers?: Record<string, string>;
  cookie?: string;
}

export interface Antwoord {
  status: number;
  headers: Headers;
  json: () => Promise<any>;
  bytes: () => Promise<Uint8Array>;
  /** The body as a stream, for an SSE answer that does not end. */
  body: ReadableStream<Uint8Array> | null;
  gezetteCookies: Record<string, { waarde: string; opties: Record<string, unknown> }>;
}

export function startOmgeving(
  modellen: {
    vraag?: string;
    opzoeken?: string;
    inhoud?: string;
    vraagKeuzes?: string;
    opzoekKeuzes?: string;
  } = {
    vraag: 'opus',
    opzoeken: 'sonnet',
    inhoud: 'opus',
    vraagKeuzes: 'astra,fable,opus,sol',
    opzoekKeuzes: 'haiku,sonnet',
  },
): { data: string; stop: () => void } {
  const data = mkdtempSync(join(tmpdir(), 'lezer-test-'));
  process.env.LEZER_DATA = data;
  process.env.LEZER_AGENT_TOKEN = AGENT_TOKEN;
  process.env.LEZER_PAIR_TOKEN = KOPPEL_TOKEN;
  process.env.LEZER_VRAAG_MODEL = modellen.vraag ?? '';
  process.env.LEZER_OPZOEK_MODEL = modellen.opzoeken ?? '';
  process.env.LEZER_INHOUD_MODEL = modellen.inhoud ?? '';
  process.env.LEZER_VRAAG_MODELLEN = modellen.vraagKeuzes ?? '';
  process.env.LEZER_OPZOEK_MODELLEN = modellen.opzoekKeuzes ?? '';
  vergeetConfig();
  sluitDb();
  vergeetKoppelpogingen();
  return {
    data,
    stop: () => {
      sluitDb();
      vergeetConfig();
      rmSync(data, { recursive: true, force: true });
    },
  };
}

export async function verzoek(pad: string, opties: Opties = {}): Promise<Antwoord> {
  const { handle } = await import('../../src/hooks.server.ts');
  const url = new URL(pad, ORIGIN);
  const request = new Request(url, {
    method: opties.methode ?? 'GET',
    headers: opties.headers ?? {},
    ...(opties.body !== undefined ? { body: opties.body, duplex: 'half' } : {}),
  } as RequestInit);
  // Like SvelteKit: routing uses the decoded path, event.url keeps the encoded one.
  const gerouteerd = decodeURI(url.pathname);
  const route = ROUTES.find((r) => r.patroon.test(gerouteerd));
  const params = route ? { ...route.patroon.exec(gerouteerd)!.groups } : {};
  const gezet: Antwoord['gezetteCookies'] = {};
  const event = {
    request,
    url,
    params,
    route: { id: route?.id ?? null },
    locals: {},
    cookies: {
      get: (naam: string) => (naam === 'lezer_apparaat' ? opties.cookie : undefined),
      set: (naam: string, waarde: string, o: Record<string, unknown>) => {
        gezet[naam] = { waarde, opties: o };
      },
      delete: (naam: string, o: Record<string, unknown>) => {
        gezet[naam] = { waarde: '', opties: { ...o, maxAge: 0 } };
      },
    },
  };
  const resolve = async (e: typeof event): Promise<Response> => {
    const module = await route!.laad();
    const handler = module[e.request.method];
    if (!handler) return new Response(null, { status: 405 });
    return handler(e);
  };
  const res = await handle({ event: event as never, resolve: resolve as never });
  return {
    status: res.status,
    headers: res.headers,
    json: () => res.json(),
    bytes: async () => new Uint8Array(await res.arrayBuffer()),
    body: res.body,
    gezetteCookies: gezet,
  };
}

export const alsAgent = (naam = 'claude'): Record<string, string> => ({
  Authorization: `Bearer ${AGENT_TOKEN}`,
  'X-Lezer-Agent': naam,
});

/** Pairs a device through the API and returns its secret. */
export async function koppelApparaat(naam = 'iPhone'): Promise<string> {
  const res = await verzoek('/api/koppel', {
    methode: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ token: KOPPEL_TOKEN, naam }),
  });
  if (res.status !== 201) throw new Error(`koppelen gaf ${res.status}`);
  vergeetKoppelpogingen();
  return res.gezetteCookies.lezer_apparaat!.waarde;
}

/**
 * A loopback HTTP server in front of the in-process app, for real processes (the CLI, the MCP
 * server, the question worker's agent) that talk HTTP to it.
 */
export async function startBrug(): Promise<{ url: string; stop: () => Promise<void> }> {
  const brug: Server = createServer(async (req, res) => {
    // SvelteKit's own CSRF check, which the in-process app skips: a write without a content type
    // and without our Origin never reaches a route (LZ-70).
    if (req.method !== 'GET' && !req.headers['content-type'] && !req.headers.origin) {
      res.writeHead(403).end('Cross-site request forbidden');
      return;
    }
    const delen: Buffer[] = [];
    for await (const deel of req) delen.push(deel as Buffer);
    const headers: Record<string, string> = {};
    for (const [k, w] of Object.entries(req.headers)) if (typeof w === 'string') headers[k] = w;
    const antwoord = await verzoek(req.url!, {
      methode: req.method!,
      headers,
      ...(delen.length ? { body: Buffer.concat(delen) } : {}),
    });
    res.writeHead(antwoord.status, Object.fromEntries(antwoord.headers));
    res.end(await antwoord.bytes());
  });
  await new Promise<void>((klaar) => brug.listen(0, '127.0.0.1', klaar));
  return {
    url: `http://127.0.0.1:${(brug.address() as AddressInfo).port}`,
    stop: () => new Promise((klaar) => brug.close(() => klaar())),
  };
}
