// Live control (LZ-8, docs/reference/agent-tools.md § Live bediening): the open SSE connections
// of paired devices. The server sends `wijziging {seq}` after every committed write (db.ts
// transactie), so an open reader fetches sync at once, and `open {boek, annotatie?, cfi?}` to
// one reader when an agent or device asks for it (POST /api/live/open).
//
// The reader keeps its connection only while the page is visible (src/lib/live.ts), so "the
// most recent connection" is the device Jaap last looked at. No database access here: db.ts
// imports this module to report writes.
import { fouten } from '../../i18n/nl.ts';
import { GRENZEN } from '../grenzen.ts';
import { ApiFout, ongeldig } from './http.ts';

/** Tailscale Serve and Safari close a connection that stays silent; 25 s keeps it alive. */
export const HARTSLAG_MS = 25_000;
/** Connections per device; a new one beyond this closes the oldest (a tab left open). */
export const MAX_PER_APPARAAT = 4;

export interface Opdracht {
  boek: string;
  annotatie?: string;
  cfi?: string;
}

interface Verbinding {
  nr: number;
  apparaat: { id: string; naam: string };
  stuur: (tekst: string) => boolean;
  sluit: () => void;
}

const verbindingen = new Map<number, Verbinding>();
let teller = 0;
const encoder = new TextEncoder();

const gebeurtenis = (soort: string, data: unknown) =>
  `event: ${soort}\ndata: ${JSON.stringify(data)}\n\n`;

/**
 * The SSE answer for this device. The connection lives until the client goes away (adapter-node
 * cancels the stream), the device is revoked (sluitApparaat) or the server stops.
 */
export function verbind(apparaat: { id: string; naam: string }): Response {
  const nr = ++teller;
  let hartslag: ReturnType<typeof setInterval> | undefined;
  const weg = () => {
    clearInterval(hartslag);
    verbindingen.delete(nr);
  };
  const stroom = new ReadableStream<Uint8Array>({
    start(controller) {
      const stuur = (tekst: string): boolean => {
        try {
          controller.enqueue(encoder.encode(tekst));
          return true;
        } catch {
          // Already closed: the client left between two events.
          weg();
          return false;
        }
      };
      const sluit = () => {
        weg();
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      };
      const eigen = [...verbindingen.values()].filter((v) => v.apparaat.id === apparaat.id);
      for (const oud of eigen.slice(0, Math.max(0, eigen.length - MAX_PER_APPARAAT + 1)))
        oud.sluit();
      verbindingen.set(nr, {
        nr,
        apparaat: { id: apparaat.id, naam: apparaat.naam },
        stuur,
        sluit,
      });
      // A comment first, so every proxy on the way passes the headers on at once.
      stuur(`retry: 5000\n: verbonden\n\n`);
      hartslag = setInterval(() => stuur(': hartslag\n\n'), HARTSLAG_MS);
      hartslag.unref?.();
    },
    cancel: weg,
  });
  return new Response(stroom, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    },
  });
}

/** After every committed write: each open reader fetches sync. */
export function meldWijziging(seq: number): void {
  if (!verbindingen.size) return;
  const tekst = gebeurtenis('wijziging', { seq });
  for (const v of [...verbindingen.values()]) v.stuur(tekst);
}

/**
 * Sends `open` to one reader: the newest connection of the named device (id or name, case
 * does not matter), or without a name the newest connection of all. No open reader: 409
 * `geen_lezer_open`, naming the devices that do have one, so an agent can tell Jaap.
 */
export function openOp(opdracht: Opdracht, apparaat?: string): { id: string; naam: string } {
  const gezocht = apparaat?.toLocaleLowerCase('nl');
  const alle = [...verbindingen.values()];
  const kandidaten = gezocht
    ? alle.filter(
        (v) => v.apparaat.id === apparaat || v.apparaat.naam.toLocaleLowerCase('nl') === gezocht,
      )
    : alle;
  // Newest first; a connection whose client is already gone drops out and the next one tries.
  for (const v of kandidaten.sort((a, b) => b.nr - a.nr))
    if (v.stuur(gebeurtenis('open', opdracht))) return v.apparaat;
  const open = [...new Set([...verbindingen.values()].map((v) => v.apparaat.naam))];
  throw new ApiFout('geen_lezer_open', fouten.geenLezerOpen(apparaat, open));
}

/** A revoked device hears nothing more: its open connections close at once. */
export function sluitApparaat(id: string): void {
  for (const v of [...verbindingen.values()]) if (v.apparaat.id === id) v.sluit();
}

/** Server shutdown and tests: closes every connection. */
export function sluitAlles(): void {
  for (const v of [...verbindingen.values()]) v.sluit();
}

/** Tests and diagnosis: the devices with an open connection, newest first. */
export function openLezers(): { id: string; naam: string }[] {
  return [...verbindingen.values()].sort((a, b) => b.nr - a.nr).map((v) => v.apparaat);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CFI = /^epubcfi\(.+\)$/s;

/** The body of POST /api/live/open, checked on shape only; the route looks up book and mark. */
export function leesOpen(body: unknown): Opdracht & { apparaat?: string } {
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    throw ongeldig({ body: 'JSON-object' });
  const { boek, annotatie, cfi, apparaat } = body as Record<string, unknown>;
  const fout: Record<string, string> = {};
  if (typeof boek !== 'string' || !UUID.test(boek)) fout.boek = 'uuid van een boek';
  if (annotatie !== undefined && (typeof annotatie !== 'string' || !UUID.test(annotatie)))
    fout.annotatie = 'uuid van een annotatie';
  if (
    cfi !== undefined &&
    (typeof cfi !== 'string' || !CFI.test(cfi) || cfi.length > GRENZEN.cfiTekens)
  )
    fout.cfi = `epubcfi(...), max ${GRENZEN.cfiTekens} tekens`;
  if (
    apparaat !== undefined &&
    (typeof apparaat !== 'string' ||
      !apparaat.trim() ||
      apparaat.length > GRENZEN.apparaatNaamTekens)
  )
    fout.apparaat = `naam of id van een apparaat, 1 tot ${GRENZEN.apparaatNaamTekens} tekens`;
  if (Object.keys(fout).length) throw ongeldig(fout);
  return {
    boek: boek as string,
    ...(annotatie === undefined ? {} : { annotatie: annotatie as string }),
    ...(cfi === undefined ? {} : { cfi: cfi as string }),
    ...(apparaat === undefined ? {} : { apparaat: (apparaat as string).trim() }),
  };
}
