// The API's error shape and the helpers every route uses (docs/reference/api.md § Foutvorm).
// Routes wrap their handler in api(): an ApiFout becomes its status and shape, anything else
// becomes 500 `intern` without stack or paths, logged as one JSON line on stderr.
import type { RequestEvent } from '@sveltejs/kit';
import { fouten } from './taal.ts';
import type { Houder } from './auth.ts';

export type FoutCode =
  | 'ongeldig'
  | 'niet_ingelogd'
  | 'niet_toegestaan'
  | 'model_onbeschikbaar'
  | 'niet_gevonden'
  | 'verouderd'
  | 'geen_lezer_open'
  | 'te_groot'
  | 'geen_epub'
  | 'drm'
  | 'citaat_niet_gevonden'
  | 'citaat_dubbel'
  | 'citaat_over_secties'
  | 'inhoud_geweigerd'
  | 'te_vaak'
  | 'even_wachten'
  | 'opzoeken_mislukt'
  | 'intern';

const STATUS: Record<FoutCode, number> = {
  ongeldig: 400,
  niet_ingelogd: 401,
  niet_toegestaan: 403,
  model_onbeschikbaar: 403,
  niet_gevonden: 404,
  verouderd: 409,
  geen_lezer_open: 409,
  te_groot: 413,
  geen_epub: 415,
  drm: 415,
  citaat_niet_gevonden: 422,
  citaat_dubbel: 422,
  citaat_over_secties: 422,
  inhoud_geweigerd: 422,
  te_vaak: 429,
  even_wachten: 429,
  intern: 500,
  opzoeken_mislukt: 502,
};

export class ApiFout extends Error {
  readonly code: FoutCode;
  readonly bericht: string;
  readonly details: Record<string, unknown> | undefined;
  constructor(code: FoutCode, bericht: string, details?: Record<string, unknown>) {
    super(code);
    this.code = code;
    this.bericht = bericht;
    this.details = details;
  }
}

export function foutAntwoord(fout: ApiFout): Response {
  const body = {
    fout: {
      code: fout.code,
      bericht: fout.bericht,
      ...(fout.details ? { details: fout.details } : {}),
    },
  };
  return Response.json(body, {
    status: STATUS[fout.code],
    headers: { 'Cache-Control': 'no-store' },
  });
}

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

// Method and route pattern only, never ids, bodies, headers or tokens.
export function logOnverwacht(methode: string, route: string | null, fout: unknown): void {
  const naam = fout instanceof Error ? fout.name : typeof fout;
  const melding = fout instanceof Error ? fout.message.slice(0, 300) : '';
  const stack =
    fout instanceof Error && fout.stack
      ? fout.stack
          .split('\n')
          .filter((r) => r.trimStart().startsWith('at '))
          .slice(0, 15)
          .map((r) => r.trim())
      : [];
  console.error(
    JSON.stringify({ level: 'error', method: methode, route, name: naam, message: melding, stack }),
  );
}

export const intern = (): ApiFout => new ApiFout('intern', fouten.intern);

export function api(
  handler: (event: RequestEvent) => Promise<Response> | Response,
): (event: RequestEvent) => Promise<Response> {
  return async (event) => {
    try {
      return await handler(event);
    } catch (fout) {
      if (fout instanceof ApiFout) return foutAntwoord(fout);
      logOnverwacht(event.request.method, event.route.id, fout);
      return foutAntwoord(intern());
    }
  };
}

/** The holder of this request if it is one of `soorten`; 401 without one, 403 otherwise. */
export function vereis<S extends Houder['soort']>(
  locals: App.Locals,
  ...soorten: S[]
): Extract<Houder, { soort: S }> {
  const houder = locals.houder;
  if (!houder) throw new ApiFout('niet_ingelogd', fouten.nietIngelogd);
  if (!(soorten as string[]).includes(houder.soort))
    throw new ApiFout('niet_toegestaan', fouten.nietToegestaan);
  return houder as Extract<Houder, { soort: S }>;
}

/**
 * A task (LZ-6, LZ-72) works in its own book only: anything else is 403, before the book is looked up,
 * so a task cannot even learn whether another id exists.
 */
export function binnenBoek(houder: Houder, boekId: string | undefined): void {
  if ((houder.soort === 'taak' || houder.soort === 'inhoudtaak') && boekId !== houder.boek_id)
    throw new ApiFout('niet_toegestaan', fouten.taakBuitenBoek);
}

/** A task writes in its own thread only. */
export function binnenDraad(houder: Houder, annotatieId: string): void {
  if (houder.soort === 'taak' && annotatieId !== houder.annotatie_id)
    throw new ApiFout('niet_toegestaan', fouten.taakBuitenDraad);
}

/**
 * Reads at most `max` bytes of the body; more is 413 before the rest is read. The stream is
 * read chunk by chunk, so a lying or missing Content-Length cannot make us buffer more.
 */
export async function leesBytes(
  request: Request,
  max: number,
  teGroot: () => ApiFout,
): Promise<Uint8Array> {
  const lengte = Number(request.headers.get('content-length'));
  if (Number.isFinite(lengte) && lengte > max) throw teGroot();
  if (!request.body) return new Uint8Array(0);
  const lezer = request.body.getReader();
  const delen: Uint8Array[] = [];
  let totaal = 0;
  for (;;) {
    const { done, value } = await lezer.read();
    if (done) break;
    totaal += value.byteLength;
    if (totaal > max) {
      await lezer.cancel().catch(() => {});
      throw teGroot();
    }
    delen.push(value);
  }
  const uit = new Uint8Array(totaal);
  let plek = 0;
  for (const deel of delen) {
    uit.set(deel, plek);
    plek += deel.byteLength;
  }
  return uit;
}

export async function leesJson(request: Request, max: number): Promise<unknown> {
  const bytes = await leesBytes(
    request,
    max,
    () => new ApiFout('te_groot', fouten.jsonTeGroot, { max_bytes: max }),
  );
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    throw new ApiFout('ongeldig', fouten.ongeldigeJson);
  }
}

export function ongeldig(velden: Record<string, string>): ApiFout {
  return new ApiFout('ongeldig', fouten.ongeldig, { velden });
}

/** A non-negative integer from a path or query parameter, or 400 naming the field. */
export function geheel(
  waarde: string | null | undefined,
  veld: string,
  standaard?: number,
): number {
  if ((waarde === null || waarde === undefined || waarde === '') && standaard !== undefined)
    return standaard;
  if (!waarde || !/^(0|[1-9][0-9]{0,8})$/.test(waarde))
    throw ongeldig({ [veld]: 'geheel getal van 0 of meer' });
  return Number(waarde);
}
