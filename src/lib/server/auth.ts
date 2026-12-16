// Who is asking (docs/reference/api.md § Auth). Four holders: a paired device (cookie or bearer
// with its own secret), an agent (bearer with LEZER_AGENT_TOKEN plus X-Lezer-Agent), and since
// LZ-6 the task of one question (bearer with the token the worker made for it, valid only while
// the task runs and only for its book and thread). LZ-72 adds the contents task of an imported
// book: a kind of its own, so a route that lets a question's task in does not let this one in.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { fouten } from '../../i18n/nl.ts';
import { GRENZEN } from '../grenzen.ts';
import { config, digest } from './config.ts';
import { db, nu } from './db.ts';
import { ApiFout } from './http.ts';

export type Houder =
  | { soort: 'apparaat'; id: string; naam: string; via: 'cookie' | 'bearer' }
  | { soort: 'agent'; naam: string }
  | { soort: 'taak'; naam: typeof TAAK_NAAM; id: string; boek_id: string; annotatie_id: string }
  | { soort: 'inhoudtaak'; naam: typeof INHOUDTAAK_NAAM; id: string; boek_id: string };

/** The author name of every task: its messages are `agent:vraag`. */
export const TAAK_NAAM = 'vraag';
export const INHOUDTAAK_NAAM = 'inhoud';

export const COOKIE = 'lezer_apparaat';
export const AGENT_HEADER = 'x-lezer-agent';
export const AGENT_NAAM = /^[a-z0-9-]{1,32}$/;
const STANDAARD_AGENT = 'claude';
// Only refresh laatst_gezien when it is older than this, so reading is not a write per request.
const GEZIEN_INTERVAL_MS = 5 * 60 * 1000;

export const hex = (waarde: string): string => createHash('sha256').update(waarde).digest('hex');
const gelijk = (a: Buffer, b: Buffer): boolean => a.length === b.length && timingSafeEqual(a, b);

interface ApparaatRij {
  id: string;
  naam: string;
  laatst_gezien: string | null;
}

function apparaatMetGeheim(geheim: string): ApparaatRij | undefined {
  if (!geheim || geheim.length > 256) return undefined;
  const rij = db()
    .prepare(
      'SELECT id, naam, laatst_gezien FROM apparaten WHERE geheim_hash = ? AND ingetrokken_op IS NULL',
    )
    .get(hex(geheim)) as ApparaatRij | undefined;
  if (!rij) return undefined;
  const gezien = rij.laatst_gezien ? Date.parse(rij.laatst_gezien) : 0;
  if (Date.now() - gezien > GEZIEN_INTERVAL_MS)
    db().prepare('UPDATE apparaten SET laatst_gezien = ? WHERE id = ?').run(nu(), rij.id);
  return rij;
}

/** A running task with this token; a task that is waiting, done or failed has none. */
function taakMetToken(token: string): Extract<Houder, { soort: 'taak' }> | undefined {
  const rij = db()
    .prepare(
      "SELECT id, boek_id, annotatie_id FROM vraagtaken WHERE token_hash = ? AND status = 'bezig'",
    )
    .get(hex(token)) as { id: string; boek_id: string; annotatie_id: string } | undefined;
  return rij && { soort: 'taak', naam: TAAK_NAAM, ...rij };
}

/** A running contents task with this token (LZ-72); storing the contents ends it. */
function inhoudtaakMetToken(token: string): Extract<Houder, { soort: 'inhoudtaak' }> | undefined {
  const rij = db()
    .prepare("SELECT id, boek_id FROM inhoudtaken WHERE token_hash = ? AND status = 'bezig'")
    .get(hex(token)) as { id: string; boek_id: string } | undefined;
  return rij && { soort: 'inhoudtaak', naam: INHOUDTAAK_NAAM, ...rij };
}

/**
 * The holder behind these credentials, or an ApiFout: 401 when they are missing or wrong,
 * 400 for an agent name outside [a-z0-9-]{1,32}. A bearer token is tried as the agent token
 * first (constant time on digests), then as a task token and a device secret (lookups by their
 * sha256).
 */
export function bepaalHouder(request: Request, cookie: string | undefined): Houder {
  const kop = request.headers.get('authorization');
  if (kop !== null) {
    const treffer = /^Bearer ([\x21-\x7e]{1,512})$/.exec(kop);
    if (!treffer) throw new ApiFout('niet_ingelogd', fouten.nietIngelogd);
    const token = treffer[1]!;
    if (gelijk(digest(token), config().agentDigest)) {
      const naam = request.headers.get(AGENT_HEADER) ?? STANDAARD_AGENT;
      if (!AGENT_NAAM.test(naam)) throw new ApiFout('ongeldig', fouten.agentNaam);
      return { soort: 'agent', naam };
    }
    const taak = taakMetToken(token) ?? inhoudtaakMetToken(token);
    if (taak) return taak;
    const apparaat = apparaatMetGeheim(token);
    if (apparaat) return { soort: 'apparaat', id: apparaat.id, naam: apparaat.naam, via: 'bearer' };
    throw new ApiFout('niet_ingelogd', fouten.nietIngelogd);
  }
  if (cookie) {
    const apparaat = apparaatMetGeheim(cookie);
    if (apparaat) return { soort: 'apparaat', id: apparaat.id, naam: apparaat.naam, via: 'cookie' };
  }
  throw new ApiFout('niet_ingelogd', fouten.nietIngelogd);
}

// POST /api/koppel: five attempts per minute for all callers together. Behind Tailscale Serve
// every request comes from loopback, so a per-address limit would mean nothing.
let pogingen: number[] = [];

export function telKoppelpoging(tijd = Date.now()): void {
  pogingen = pogingen.filter((t) => tijd - t < 60_000);
  if (pogingen.length >= GRENZEN.koppelPogingenPerMinuut)
    throw new ApiFout('te_vaak', fouten.teVaak);
  pogingen.push(tijd);
}

/** Tests only. */
export function vergeetKoppelpogingen(): void {
  pogingen = [];
}

export function koppelTokenKlopt(token: string): boolean {
  return gelijk(digest(token), config().koppelDigest);
}

/** Creates a device with a fresh 32-byte secret; only its hash is stored. */
export function maakApparaat(naam: string): { id: string; naam: string; geheim: string } {
  const id = randomUUID();
  const geheim = randomBytes(32).toString('base64url');
  const tijd = nu();
  db()
    .prepare(
      'INSERT INTO apparaten (id, naam, geheim_hash, gekoppeld_op, laatst_gezien) VALUES (?, ?, ?, ?, ?)',
    )
    .run(id, naam, hex(geheim), tijd, tijd);
  return { id, naam, geheim };
}
