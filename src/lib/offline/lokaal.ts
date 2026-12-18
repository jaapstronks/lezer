// The reader's writes and its local copy (LZ-7), browser only. A write goes straight to the
// server on the server's clock (LZ-5) when the queue is empty; without a connection, or while
// older writes still wait, it joins the queue with the device clock of this moment and is
// replayed in order. After replay the local copy fetches what changed (GET /api/sync).
import { copy as nlCopy } from '../../i18n/nl.ts';
import { clientTaal } from '../../i18n/taal.ts';
import { LezerFout, vraag } from '../api.ts';
import { wisConcepten } from '../lezer/concepten.ts';
import { DATA_CACHE, wisBoeken } from './cachebeleid.ts';
import { DATABASE, openIdb } from './idb.ts';
import { geheugenOpslag, type Opslag } from './spiegel.ts';
import {
  bewaarAntwoord,
  haalOp,
  speelAf,
  teVervangen,
  verzoekVoor,
  type Actie,
  type Doe,
  type Verworpen,
} from './wachtrij.ts';

export interface Syncstand {
  /** Writes on this device that the server does not have yet. */
  wachtend: number;
  /** The last replay could not reach the server. */
  offline: boolean;
  /** Writes the server refused for good in the last replay; shown once. */
  verworpen: Verworpen[];
}

let opslagBelofte: Promise<Opslag> | null = null;

function opslag(): Promise<Opslag> {
  // Without IndexedDB (a private window, a full disk) the queue lives as long as the page.
  opslagBelofte ??= openIdb().catch(() => geheugenOpslag());
  return opslagBelofte;
}

const luisteraars = new Set<(stand: Syncstand) => void>();
let laatste: Syncstand = { wachtend: 0, offline: false, verworpen: [] };

async function meld(verandering: Partial<Syncstand> = {}): Promise<void> {
  const wachtend = (await (await opslag()).rij()).length;
  laatste = { ...laatste, verworpen: [], ...verandering, wachtend };
  for (const f of luisteraars) f(laatste);
}

/** Calls `f` with every change in the queue or the local copy; returns the unsubscribe. */
export function opWijziging(f: (stand: Syncstand) => void): () => void {
  luisteraars.add(f);
  return () => luisteraars.delete(f);
}

export const klok = () => new Date().toISOString();

const doe: Doe = async ({ methode, pad, json }) => {
  const antwoord = await fetch(pad, {
    method: methode,
    headers: {
      'X-Lezer-Taal': clientTaal(),
      ...(json === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(json === undefined ? {} : { body: JSON.stringify(json) }),
  });
  return { status: antwoord.status, data: await antwoord.json().catch(() => null) };
};

/**
 * Writes an action. Online with an empty queue: straight to the server, and the answer comes
 * back as `{ data }` (a refusal throws its LezerFout, as before) once the local copy has
 * fetched the result, tombstones included. Otherwise it waits in the queue: `{ wacht: true }`.
 * Either way, what the reader shows comes from `stand()` afterwards.
 */
export async function schrijf<T>(actie: Actie): Promise<{ data: T } | { wacht: true }> {
  const o = await opslag();
  const rij = await o.rij();
  if (!rij.length) {
    const v = verzoekVoor(actie, false);
    try {
      const data = await vraag<T>(v.pad, { methode: v.methode, json: v.json });
      await bewaarAntwoord(o, actie, data);
      // A delete answers without the row, and the page data still has it: sync brings the
      // tombstone, so the reader stops drawing it. Positions are not in the local copy.
      if (actie.soort !== 'positie') await synchroniseer();
      return { data };
    } catch (e) {
      if (!(e instanceof LezerFout) || e.code !== 'netwerk') throw e;
    }
  }
  const oud = teVervangen(rij, actie);
  if (oud === null) await o.zetInRij(actie);
  else await o.vervangInRij(oud, actie);
  await meld({ offline: true });
  void synchroniseer();
  return { wacht: true };
}

/** The local copy of one book and the queued writes, for spiegel.ts bouw(). */
export async function stand(boek: string) {
  const o = await opslag();
  const [spiegel, rij] = await Promise.all([o.spiegelVan(boek), o.rij()]);
  return { spiegel, acties: rij.map((r) => r.actie) };
}

let keten: Promise<void> = Promise.resolve();
let volgende: Promise<void> | null = null;

/**
 * Replays the queue, then fetches what changed. One round at a time; a call always gets a
 * round that starts after it (at most one waits behind the running one), so a write made just
 * now is never missed by a round that was already under way.
 */
export function synchroniseer(): Promise<void> {
  volgende ??= keten.then(() => {
    volgende = null;
    return ronde();
  });
  keten = volgende;
  return volgende;
}

async function ronde(): Promise<void> {
  try {
    const o = await opslag();
    const af = await speelAf(o, doe);
    if (af.stop === 'niet_ingelogd') return ontkoppeld();
    if (af.stop) return void (await meld({ offline: true, verworpen: af.verworpen }));
    const op = await haalOp(o, doe, wisBewaardeBoeken);
    if (op === 'niet_ingelogd') return ontkoppeld();
    await meld({ offline: op === 'netwerk', verworpen: af.verworpen });
  } catch {
    // A broken store or an unexpected answer: try again at the next trigger.
  }
}

/**
 * The stored page and EPUB of deleted books (LZ-79). Their marks stay in the local copy: the same
 * file added again brings the book back with them, under its old id. A cache that fails must not
 * stop the sync.
 */
async function wisBewaardeBoeken(ids: string[]): Promise<void> {
  if (!('caches' in globalThis)) return;
  try {
    await wisBoeken(await caches.open(DATA_CACHE), ids, (pad) =>
      fetch(pad, { headers: { Accept: 'text/html' }, cache: 'no-store' }),
    );
  } catch {
    // What is left is only read offline; the server refuses the book.
  }
}

/** The server no longer knows this device: /koppel, which deletes everything local. */
function ontkoppeld(): void {
  if (location.pathname !== '/koppel') location.assign('/koppel');
}

/**
 * Deletes the device's drafts, queue, local copy and stored pages and books. Called by /koppel once the server has confirmed (401) that this device is not paired.
 */
export async function wisLokaal(): Promise<void> {
  wisConcepten();
  if (opslagBelofte) {
    const o = opslagBelofte;
    opslagBelofte = null;
    await o.catch(() => {});
  }
  await Promise.all([
    'caches' in globalThis ? caches.delete(DATA_CACHE).catch(() => false) : false,
    new Promise<void>((klaar) => {
      if (!('indexedDB' in globalThis)) return klaar();
      const weg = indexedDB.deleteDatabase(DATABASE);
      weg.onsuccess = weg.onerror = weg.onblocked = () => klaar();
    }),
  ]);
}

/**
 * Keeps the queue moving on every page of a paired device: at start, when the connection
 * comes back, when the page becomes visible, and every 20 seconds while writes wait.
 */
export function houdBij(): () => void {
  const probeer = () => void synchroniseer();
  const zichtbaar = () => {
    if (document.visibilityState === 'visible') probeer();
  };
  addEventListener('online', probeer);
  document.addEventListener('visibilitychange', zichtbaar);
  const klokje = setInterval(() => {
    if (laatste.wachtend) probeer();
  }, 20_000);
  void meld().then(probeer);
  return () => {
    removeEventListener('online', probeer);
    document.removeEventListener('visibilitychange', zichtbaar);
    clearInterval(klokje);
  };
}

export const syncTekst = (s: Syncstand, copy = nlCopy): string =>
  s.wachtend
    ? copy.sync.wachtend(s.wachtend, s.offline)
    : s.verworpen.length
      ? copy.sync.verworpen(s.verworpen.length)
      : '';
