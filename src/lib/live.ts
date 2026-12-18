// The reader's live channel (LZ-8, docs/reference/agent-tools.md § Live bediening), browser only.
// One EventSource on GET /api/live while the page is visible: `wijziging` fetches sync, `open`
// makes the reader jump. Hidden, the connection closes, so the server's "most recent
// connection" is the device Jaap last looked at, and a locked iPhone never holds an `open` that
// was meant for the Mac. Becoming visible again connects anew and syncs what it missed.
//
// The request is not cached: the service worker passes every /api route other than a book's
// bytes straight to the network (lib/offline/cachebeleid.ts, tested in cachebeleid.test.ts).
import { synchroniseer } from './offline/lokaal.ts';

export interface OpenOpdracht {
  boek: string;
  annotatie?: string;
  cfi?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CFI = /^epubcfi\(.+\)$/s;

/** An `open` event's data as sent by the server, or null for anything else. */
export function leesOpdracht(data: string): OpenOpdracht | null {
  let ruw: unknown;
  try {
    ruw = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof ruw !== 'object' || ruw === null) return null;
  const { boek, annotatie, cfi } = ruw as Record<string, unknown>;
  if (typeof boek !== 'string' || !UUID.test(boek)) return null;
  if (annotatie !== undefined && (typeof annotatie !== 'string' || !UUID.test(annotatie)))
    return null;
  if (cfi !== undefined && (typeof cfi !== 'string' || !CFI.test(cfi))) return null;
  return {
    boek,
    ...(annotatie === undefined ? {} : { annotatie }),
    ...(cfi === undefined ? {} : { cfi }),
  };
}

/** Where a reader that is not on this book goes: the book page with the mark or place. */
export function padVoor(o: OpenOpdracht): string {
  const zoek = new URLSearchParams();
  if (o.annotatie) zoek.set('annotatie', o.annotatie);
  else if (o.cfi) zoek.set('cfi', o.cfi);
  const q = zoek.toString();
  return `/boek/${o.boek}${q ? `?${q}` : ''}`;
}

type Afhandelaar = (o: OpenOpdracht) => boolean;
let afhandelaar: Afhandelaar | null = null;

/**
 * The open book page takes an `open` for its own book itself (jump without reloading): `f`
 * returns true when it did. Returns the unsubscribe.
 */
export function bijOpen(f: Afhandelaar): () => void {
  afhandelaar = f;
  return () => {
    if (afhandelaar === f) afhandelaar = null;
  };
}

let plankLuisteraar: (() => void) | null = null;

/** Refresh the open library without navigating or invalidating another page. */
export function bijPlankWijziging(f: () => void): () => void {
  plankLuisteraar = f;
  return () => {
    if (plankLuisteraar === f) plankLuisteraar = null;
  };
}

/**
 * Keeps the live channel open while the page is visible; `ga` navigates to another page (the
 * layout passes SvelteKit's goto). Returns the stop.
 */
export function houdLive(
  ga: (pad: string) => void,
  ververs?: (verbonden: boolean) => void,
): () => void {
  let bron: EventSource | null = null;
  let opnieuw: ReturnType<typeof setTimeout> | undefined;
  let wacht = 5_000;

  const sluit = () => {
    clearTimeout(opnieuw);
    bron?.close();
    bron = null;
  };

  const open = () => {
    if (bron || document.visibilityState !== 'visible') return;
    const b = new EventSource('/api/live');
    bron = b;
    const bijgewerkt = (verbonden: boolean) => {
      void synchroniseer();
      ververs?.(verbonden);
      plankLuisteraar?.();
    };
    b.onopen = () => {
      wacht = 5_000;
      // What changed while there was no connection.
      bijgewerkt(true);
    };
    b.addEventListener('wijziging', () => bijgewerkt(false));
    b.addEventListener('open', (e) => {
      const o = leesOpdracht((e as MessageEvent<string>).data);
      if (o && !afhandelaar?.(o)) ga(padVoor(o));
    });
    b.onerror = () => {
      // CONNECTING: the browser tries again itself. CLOSED: a refusal (401 after unpairing, a
      // 502 while the server restarts). Sync finds out which and sends an unpaired device to
      // /koppel; meanwhile try again, slower each time.
      if (b.readyState !== EventSource.CLOSED) return;
      bron = null;
      void synchroniseer();
      clearTimeout(opnieuw);
      opnieuw = setTimeout(open, wacht);
      wacht = Math.min(wacht * 2, 60_000);
    };
  };

  const zichtbaar = () => (document.visibilityState === 'visible' ? open() : sluit());
  document.addEventListener('visibilitychange', zichtbaar);
  addEventListener('online', open);
  // pagehide: Safari keeps a page in its back-forward cache; a live connection would hold it.
  addEventListener('pagehide', sluit);
  addEventListener('pageshow', open);
  open();
  return () => {
    document.removeEventListener('visibilitychange', zichtbaar);
    removeEventListener('online', open);
    removeEventListener('pagehide', sluit);
    removeEventListener('pageshow', open);
    sluit();
  };
}
