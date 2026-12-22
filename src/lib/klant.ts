// HTTP client of the Lezer API for the CLI and the MCP server. No database access:
// the server process is the only writer (docs/reference/agent-tools.md § Waar het draait).
// No imports from server code; runs with Node type stripping.

export interface Verbinding {
  origin: string;
  token: string;
  agent: string;
}

/** A failure the CLI maps to its exit code: 1 caller, 2 connection or auth, 3 server. */
export class KlantFout extends Error {
  readonly exitcode: 1 | 2 | 3;
  readonly code: string;
  readonly details: unknown;
  constructor(exitcode: 1 | 2 | 3, code: string, bericht: string, details?: unknown) {
    super(bericht);
    this.exitcode = exitcode;
    this.code = code;
    this.details = details;
  }
}

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];
const AGENT_NAAM = /^[a-z0-9-]{1,32}$/;

export function verbindingUitOmgeving(
  env: Record<string, string | undefined> = process.env,
): Verbinding {
  let url: URL;
  try {
    url = new URL(env.LEZER_URL ?? '');
  } catch {
    throw new KlantFout(2, 'config', 'LEZER_URL moet een https-origin zijn, of http op loopback.');
  }
  const geldig =
    (url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.includes(url.hostname))) &&
    !url.username &&
    !url.password &&
    url.pathname === '/' &&
    !url.search &&
    !url.hash;
  if (!geldig)
    throw new KlantFout(2, 'config', 'LEZER_URL moet een https-origin zijn, of http op loopback.');
  const token = env.LEZER_TOKEN ?? '';
  if (!/^[\x21-\x7e]{1,512}$/.test(token))
    throw new KlantFout(2, 'config', 'LEZER_TOKEN ontbreekt (het agenttoken van de lezer).');
  const agent = env.LEZER_AGENT || 'claude';
  if (!AGENT_NAAM.test(agent))
    throw new KlantFout(2, 'config', 'LEZER_AGENT moet [a-z0-9-]{1,32} zijn, bijvoorbeeld claude.');
  return { origin: url.origin, token, agent };
}

interface FoutBody {
  fout?: { code?: unknown; bericht?: unknown; details?: unknown };
}

async function vraag(
  v: Verbinding,
  pad: string,
  init: { method?: string; body?: Uint8Array; type?: string; json?: unknown } = {},
): Promise<unknown> {
  if (init.json !== undefined) {
    init = {
      ...init,
      body: new TextEncoder().encode(JSON.stringify(init.json)),
      type: 'application/json',
    };
  }
  let antwoord: Response;
  try {
    antwoord = await fetch(v.origin + pad, {
      method: init.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${v.token}`,
        'X-Lezer-Agent': v.agent,
        // Also on a DELETE without a body: SvelteKit refuses a write without a content type as
        // a possible cross-site form (403).
        ...(init.method ? { 'Content-Type': init.type ?? 'application/json' } : {}),
      },
      ...(init.body ? { body: init.body as Uint8Array<ArrayBuffer> } : {}),
      redirect: 'error',
    });
  } catch {
    throw new KlantFout(2, 'verbinding', `Geen verbinding met ${v.origin}.`);
  }
  if (antwoord.ok) return antwoord.json();
  const body = (await antwoord.json().catch(() => null)) as FoutBody | null;
  const code = typeof body?.fout?.code === 'string' ? body.fout.code : `http_${antwoord.status}`;
  const bericht =
    typeof body?.fout?.bericht === 'string'
      ? body.fout.bericht
      : `De lezer antwoordde ${antwoord.status}.`;
  const exitcode =
    antwoord.status === 401 || antwoord.status === 403 ? 2 : antwoord.status >= 500 ? 3 : 1;
  throw new KlantFout(exitcode, code, bericht, body?.fout?.details);
}

export interface BoekKort {
  id: string;
  titel: string;
  auteur: string;
  secties: number;
  bijgewerkt_op: string;
}

export interface InhoudItem {
  titel: string;
  sectie_idx: number | null;
  /** Only in a contents of our own (LZ-70). */
  cfi?: string;
  kinderen: InhoudItem[];
}

export interface Boek {
  id: string;
  titel: string;
  auteur: string;
  taal: string;
  bytes: number;
  geimporteerd_op: string;
  bijgewerkt_op: string;
  inhoud: InhoudItem[];
  /** `eigen`: a contents set with zet_inhoud (LZ-70) instead of the EPUB's. */
  inhoud_bron: 'epub' | 'eigen';
  secties: { idx: number; titel: string | null; tekens: number; lineair: boolean }[];
}

export interface Pagina {
  tekst: string;
  vanaf: number;
  tot: number;
  tekens: number;
  volgende: number | null;
}

export interface Treffer {
  boek_id: string;
  boek_titel: string;
  sectie_idx: number;
  sectie_titel: string | null;
  fragment: string;
}

export const boeken = async (v: Verbinding) =>
  ((await vraag(v, '/api/boeken')) as { boeken: BoekKort[] }).boeken;

export const prullenbak = async (v: Verbinding) =>
  ((await vraag(v, '/api/prullenbak')) as { boeken: BoekKort[] }).boeken;

export const verwijderBoek = async (v: Verbinding, id: string) =>
  (await vraag(v, `/api/boeken/${encodeURIComponent(id)}`, { method: 'DELETE' })) as {
    verwijderd: string;
  };

export const herstelBoek = async (v: Verbinding, id: string) =>
  (await vraag(v, `/api/boeken/${encodeURIComponent(id)}/herstel`, { method: 'POST' })) as {
    hersteld: string;
  };

export const boek = async (v: Verbinding, id: string) =>
  ((await vraag(v, `/api/boeken/${encodeURIComponent(id)}`)) as { boek: Boek }).boek;

/** A heading for zet_inhoud (LZ-70); without `citaat` its title is the place to find. */
export interface Kop {
  titel: string;
  niveau?: number | undefined;
  citaat?: string | undefined;
  voor?: string | undefined;
  na?: string | undefined;
  sectie?: number | undefined;
}

/** Replaces the book's contents with these headings; all of them anchor or nothing changes. */
export const zetInhoud = async (v: Verbinding, id: string, koppen: Kop[]) =>
  (
    (await vraag(v, `/api/boeken/${encodeURIComponent(id)}/inhoud`, {
      method: 'PUT',
      json: { koppen },
    })) as { boek: Boek }
  ).boek;

/** Back to the contents the EPUB ships. */
export const wisInhoud = async (v: Verbinding, id: string) =>
  (
    (await vraag(v, `/api/boeken/${encodeURIComponent(id)}/inhoud`, { method: 'DELETE' })) as {
      boek: Boek;
    }
  ).boek;

export async function lees(
  v: Verbinding,
  id: string,
  sectie: number,
  vanaf: number,
  lengte?: number,
): Promise<Pagina> {
  const q = new URLSearchParams({ vanaf: String(vanaf) });
  if (lengte !== undefined) q.set('lengte', String(lengte));
  return (await vraag(
    v,
    `/api/boeken/${encodeURIComponent(id)}/secties/${sectie}/tekst?${q}`,
  )) as Pagina;
}

export async function zoek(v: Verbinding, tekst: string, boekId?: string): Promise<Treffer[]> {
  const q = new URLSearchParams({ q: tekst });
  if (boekId) q.set('boek', boekId);
  return ((await vraag(v, `/api/zoek?${q}`)) as { treffers: Treffer[] }).treffers;
}

export const importeer = async (v: Verbinding, bytes: Uint8Array) =>
  (await vraag(v, '/api/boeken', {
    method: 'POST',
    body: bytes,
    type: 'application/epub+zip',
  })) as { boek: Boek; nieuw: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `<boek>` is an id or a unique title fragment; several matches name the candidates. */
export async function vindBoek(v: Verbinding, verwijzing: string): Promise<string> {
  if (UUID.test(verwijzing)) return verwijzing.toLowerCase();
  const fragment = verwijzing.toLocaleLowerCase('nl');
  const treffers = (await boeken(v)).filter((b) =>
    b.titel.toLocaleLowerCase('nl').includes(fragment),
  );
  if (treffers.length === 1) return treffers[0]!.id;
  if (!treffers.length)
    throw new KlantFout(
      1,
      'niet_gevonden',
      `Geen boek met "${verwijzing}" in de titel. Zie boeken.`,
    );
  throw new KlantFout(
    1,
    'dubbel',
    `"${verwijzing}" past op ${treffers.length} boeken: ${treffers
      .map((b) => `${b.titel} (${b.id})`)
      .join('; ')}. Gebruik het id of een langer fragment.`,
  );
}

export interface Bericht {
  id: string;
  annotatie_id: string;
  soort: 'vraag' | 'antwoord' | 'reactie' | 'fout';
  auteur: string;
  tekst: string;
  volgnr: number;
  /** For an `antwoord` of a question's agent and a `fout`: the question it is about (LZ-6). */
  vraag_id?: string | null;
  gemaakt_op: string;
}

export interface Annotatie {
  id: string;
  boek_id: string;
  sectie_idx: number;
  cfi: string;
  citaat: { exact: string; voor: string; na: string };
  kleur: string;
  noot: string | null;
  auteur: string;
  gemaakt_op: string;
  bijgewerkt_op: string;
  berichten: Bericht[];
  open_vraag: boolean;
  /** The address that opens the book on this mark with its note (LZ-44). */
  link?: string;
}

/** A bookmark of Jaap's (LZ-26): a place in the book without a quote. */
export interface Bladwijzer {
  id: string;
  boek_id: string;
  sectie_idx: number;
  cfi: string;
  fractie: number;
  fragment: string;
  gemaakt_op: string;
  bijgewerkt_op: string;
}

/** Jaap's bookmarks in a book, in reading order. Agents read them, never set them. */
export async function bladwijzers(v: Verbinding, boekId: string): Promise<Bladwijzer[]> {
  return (
    (await vraag(v, `/api/boeken/${encodeURIComponent(boekId)}/bladwijzers`)) as {
      bladwijzers: Bladwijzer[];
    }
  ).bladwijzers;
}

export interface Wie {
  houder: 'apparaat' | 'agent' | 'taak' | 'inhoudtaak';
  naam: string;
  boek_id?: string;
  annotatie_id?: string;
}

export const wie = async (v: Verbinding) => (await vraag(v, '/api/wie')) as Wie;

export interface Markering {
  boek: string;
  citaat: { exact: string; voor?: string | undefined; na?: string | undefined };
  sectie?: number | undefined;
  noot?: string | undefined;
  kleur?: string | undefined;
}

/**
 * Marks a quote. The call carries its own uuid, so the one retry after a lost connection
 * cannot make a second annotation.
 */
export async function markeer(
  v: Verbinding,
  markering: Markering,
): Promise<{ annotatie: Annotatie; nieuw: boolean }> {
  const body = { id: crypto.randomUUID(), ...markering };
  const doe = () => vraag(v, '/api/annotaties', { method: 'POST', json: body });
  try {
    return (await doe()) as { annotatie: Annotatie; nieuw: boolean };
  } catch (fout) {
    if (!(fout instanceof KlantFout) || fout.code !== 'verbinding') throw fout;
    return (await doe()) as { annotatie: Annotatie; nieuw: boolean };
  }
}

export async function annotaties(
  v: Verbinding,
  boekId: string,
  sectie?: number,
): Promise<Annotatie[]> {
  const q = sectie === undefined ? '' : `?sectie=${sectie}`;
  return (
    (await vraag(v, `/api/boeken/${encodeURIComponent(boekId)}/annotaties${q}`)) as {
      annotaties: Annotatie[];
    }
  ).annotaties;
}

/** A message in the thread: an answer when the thread has an open question, else a reaction. */
export async function antwoord(
  v: Verbinding,
  annotatieId: string,
  tekst: string,
): Promise<{ bericht: Bericht; nieuw: boolean }> {
  return (await vraag(v, `/api/annotaties/${encodeURIComponent(annotatieId)}/berichten`, {
    method: 'POST',
    json: { id: crypto.randomUUID(), tekst },
  })) as { bericht: Bericht; nieuw: boolean };
}

export interface Wijziging {
  kleur?: string | undefined;
  /** An empty note clears it; the server stores a blank note as none. */
  noot?: string | undefined;
}

/** A change of colour or note (LZ-33). The server decides whose annotation it is. */
export async function wijzig(v: Verbinding, id: string, w: Wijziging): Promise<Annotatie> {
  const body = {
    ...(w.kleur !== undefined ? { kleur: w.kleur } : {}),
    ...(w.noot !== undefined ? { noot: w.noot } : {}),
  };
  return (
    (await vraag(v, `/api/annotaties/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      json: body,
    })) as { annotatie: Annotatie }
  ).annotatie;
}

/** A tombstone for the annotation and its thread (LZ-33). */
export async function verwijder(v: Verbinding, id: string): Promise<void> {
  await vraag(v, `/api/annotaties/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export type PerId<T> =
  { id: string; ok: true; waarde: T } | { id: string; ok: false; fout: KlantFout | null };

/**
 * The bulk form of wijzig and verwijder: one request per id, in order, each with its own
 * outcome, so a refused id (not yours, already gone) does not stop the rest. No connection
 * stops the run; the ids after it come back with `fout: null` (not tried). The rights stay
 * with the server: this checks nothing about whose annotation an id is.
 */
export async function perAnnotatie<T>(
  ids: string[],
  werk: (id: string) => Promise<T>,
): Promise<PerId<T>[]> {
  const uit: PerId<T>[] = [];
  let gestopt = false;
  for (const id of ids) {
    if (gestopt) {
      uit.push({ id, ok: false, fout: null });
      continue;
    }
    try {
      uit.push({ id, ok: true, waarde: await werk(id) });
    } catch (fout) {
      if (!(fout instanceof KlantFout)) throw fout;
      uit.push({ id, ok: false, fout });
      gestopt = fout.code === 'verbinding';
    }
  }
  return uit;
}

/** Ids for wijzig and verwijder: uuids, each once, at most GRENZEN.bulkAnnotaties. */
export function annotatieIds(ids: string[], max: number): string[] {
  const uniek = [...new Set(ids.map((id) => id.toLowerCase()))];
  if (!uniek.length) throw new KlantFout(1, 'ongeldig', 'Geef minstens één annotatie-id.');
  const fout = uniek.find((id) => !UUID.test(id));
  if (fout) throw new KlantFout(1, 'ongeldig', `"${fout}" is geen annotatie-id (zie annotaties).`);
  if (uniek.length > max)
    throw new KlantFout(
      1,
      'ongeldig',
      `Hooguit ${max} annotaties per keer; je gaf er ${uniek.length}. Splits de lijst.`,
    );
  return uniek;
}

export interface Openen {
  boek: string;
  annotatie?: string | undefined;
  apparaat?: string | undefined;
}

/**
 * Makes an open reader jump to the book, or to a mark in it (LZ-8). Without `apparaat` the
 * device Jaap last looked at; no reader open is `geen_lezer_open` (exit code 1).
 */
export async function open(v: Verbinding, o: Openen): Promise<{ id: string; naam: string }> {
  const body = {
    boek: o.boek,
    ...(o.annotatie ? { annotatie: o.annotatie } : {}),
    ...(o.apparaat ? { apparaat: o.apparaat } : {}),
  };
  return (
    (await vraag(v, '/api/live/open', { method: 'POST', json: body })) as {
      apparaat: { id: string; naam: string };
    }
  ).apparaat;
}
