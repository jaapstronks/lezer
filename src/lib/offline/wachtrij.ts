// The offline write queue (LZ-7, docs/reference/datamodel.md § Sync). A write the reader could
// not send waits here with its client id and the device clock of the moment it was made, and is
// replayed in order once there is a connection again. Plain logic: the store (IndexedDB in the
// browser, memory in tests) and the HTTP call come from outside, so tests/wachtrij.test.ts can
// drive it without a browser. No server imports.
import {
  naarSpiegel,
  type Opslag,
  type SpiegelAnnotatie,
  type SpiegelBericht,
  type SpiegelBladwijzer,
} from './spiegel.ts';

/** One write of the reader. `bijgewerkt_op` is the device clock when Jaap made it. */
export type Actie =
  | {
      soort: 'maak';
      id: string;
      boek: string;
      sectie: number;
      citaat: { exact: string };
      cfi: string;
      kleur: string;
      bijgewerkt_op: string;
    }
  | {
      soort: 'wijzig';
      id: string;
      kleur?: string;
      noot?: string | null;
      bijgewerkt_op: string;
    }
  | { soort: 'verwijder'; id: string; bijgewerkt_op: string }
  | {
      soort: 'bericht';
      id: string;
      annotatie_id: string;
      tekst: string;
      /** A question (LZ-6) instead of a reaction; a row queued before LZ-6 has none. */
      vraag?: boolean;
      bijgewerkt_op: string;
    }
  | { soort: 'positie'; boek: string; cfi: string; fractie: number; bijgewerkt_op: string }
  | {
      /** A bookmark (LZ-26) on the page Jaap was on. */
      soort: 'bladwijzer';
      id: string;
      boek: string;
      sectie: number;
      cfi: string;
      fractie: number;
      fragment: string;
      bijgewerkt_op: string;
    }
  | { soort: 'bladwijzer_weg'; id: string; bijgewerkt_op: string };

export interface Rij {
  nr: number;
  actie: Actie;
}

export interface Verzoek {
  methode: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';
  pad: string;
  json?: unknown;
}

/** The HTTP call: resolves with any status, rejects only when there is no connection. */
export type Doe = (verzoek: Verzoek) => Promise<{ status: number; data: unknown }>;

const id = encodeURIComponent;

/**
 * The request for an action. Online the reader writes on the server's clock (LZ-5: a device
 * whose clock runs behind must not get a 409 after an agent's write), so only a replay from the
 * queue brings `bijgewerkt_op` along.
 */
export function verzoekVoor(actie: Actie, metKlok: boolean): Verzoek {
  const klok = metKlok ? { bijgewerkt_op: actie.bijgewerkt_op } : {};
  switch (actie.soort) {
    case 'maak':
      return {
        methode: 'POST',
        pad: '/api/annotaties',
        json: {
          id: actie.id,
          boek: actie.boek,
          sectie: actie.sectie,
          citaat: actie.citaat,
          cfi: actie.cfi,
          kleur: actie.kleur,
          ...klok,
        },
      };
    case 'wijzig': {
      const json: Record<string, unknown> = { ...klok };
      if (actie.kleur !== undefined) json.kleur = actie.kleur;
      if (actie.noot !== undefined) json.noot = actie.noot;
      return { methode: 'PATCH', pad: `/api/annotaties/${id(actie.id)}`, json };
    }
    case 'verwijder':
      return {
        methode: 'DELETE',
        pad:
          `/api/annotaties/${id(actie.id)}` +
          (metKlok ? `?bijgewerkt_op=${id(actie.bijgewerkt_op)}` : ''),
      };
    case 'bericht':
      return {
        methode: 'POST',
        pad: `/api/annotaties/${id(actie.annotatie_id)}/berichten`,
        json: { id: actie.id, soort: actie.vraag ? 'vraag' : 'reactie', tekst: actie.tekst },
      };
    case 'positie':
      return {
        methode: 'PUT',
        pad: `/api/boeken/${id(actie.boek)}/positie`,
        json: { cfi: actie.cfi, fractie: actie.fractie, ...klok },
      };
    case 'bladwijzer':
      return {
        methode: 'POST',
        pad: '/api/bladwijzers',
        json: {
          id: actie.id,
          boek: actie.boek,
          sectie: actie.sectie,
          cfi: actie.cfi,
          fractie: actie.fractie,
          fragment: actie.fragment,
          ...klok,
        },
      };
    case 'bladwijzer_weg':
      return {
        methode: 'DELETE',
        pad:
          `/api/bladwijzers/${id(actie.id)}` +
          (metKlok ? `?bijgewerkt_op=${id(actie.bijgewerkt_op)}` : ''),
      };
  }
}

/**
 * Only the newest reading position per book is worth sending: a queued one for the same book
 * is replaced instead of joined. Returns the number of the row to replace, or null.
 */
export function teVervangen(rij: Rij[], actie: Actie): number | null {
  if (actie.soort !== 'positie') return null;
  const oud = rij.find((r) => r.actie.soort === 'positie' && r.actie.boek === actie.boek);
  return oud ? oud.nr : null;
}

/**
 * Store what the server answered, so the local copy shows it before the next sync. Annotations
 * come with their thread; a delete answers with nothing worth keeping (the next sync brings the
 * tombstone).
 */
export async function bewaarAntwoord(opslag: Opslag, actie: Actie, data: unknown): Promise<void> {
  const d = data as { annotatie?: unknown; bericht?: unknown; bladwijzer?: unknown } | null;
  if (actie.soort === 'bladwijzer' && d?.bladwijzer) {
    await opslag.bewaar({ bladwijzers: [d.bladwijzer as SpiegelBladwijzer] });
  } else if ((actie.soort === 'maak' || actie.soort === 'wijzig') && d?.annotatie) {
    const { annotatie, berichten } = naarSpiegel(d.annotatie);
    await opslag.bewaar({ annotaties: [annotatie], berichten });
  } else if (actie.soort === 'bericht' && d?.bericht) {
    await opslag.bewaar({ berichten: [d.bericht as SpiegelBericht] });
  }
}

/** The annotation id an action is about (its own id for `maak`). */
function annotatieVan(actie: Actie): string | null {
  if (actie.soort === 'bericht') return actie.annotatie_id;
  if (actie.soort === 'positie' || actie.soort === 'bladwijzer' || actie.soort === 'bladwijzer_weg')
    return null;
  return actie.id;
}

function metAnnotatie(actie: Actie, nieuw: string): Actie {
  if (actie.soort === 'bericht') return { ...actie, annotatie_id: nieuw };
  if (actie.soort === 'wijzig' || actie.soort === 'verwijder') return { ...actie, id: nieuw };
  return actie;
}

export interface Verworpen {
  actie: Actie;
  status: number;
  code: string;
  bericht: string;
}

export interface Afspeelstand {
  afgespeeld: number;
  /** 409: the server had a newer version; that one is now in the local copy. */
  overgenomen: number;
  /** Refused for good (400, 403, 404, 422 …): dropped from the queue, reported once. */
  verworpen: Verworpen[];
  /** Why replay stopped before the queue was empty; null when it is empty. */
  stop: null | 'netwerk' | 'server' | 'niet_ingelogd';
}

const fout = (data: unknown) =>
  ((data as { fout?: { code?: string; bericht?: string; details?: unknown } } | null)?.fout ??
    {}) as { code?: string; bericht?: string; details?: unknown };

/**
 * Replays the queue in order. Every row leaves the queue once the server has given a final
 * answer: done (2xx, including 200 for an id it already had), taken over (409: the server's
 * row replaces the local change), or refused. No connection, a server error or 429 stop the
 * replay with the row still queued; 401 stops it too (the device is no longer paired).
 */
export async function speelAf(opslag: Opslag, doe: Doe): Promise<Afspeelstand> {
  const stand: Afspeelstand = { afgespeeld: 0, overgenomen: 0, verworpen: [], stop: null };
  // Rows added while replaying are picked up by the next round.
  for (let rondes = 0; rondes < 10; rondes++) {
    const rij = await opslag.rij();
    if (!rij.length) return stand;
    for (let i = 0; i < rij.length; i++) {
      const { nr, actie } = rij[i]!;
      let antwoord: { status: number; data: unknown };
      try {
        antwoord = await doe(verzoekVoor(actie, true));
      } catch {
        stand.stop = 'netwerk';
        return stand;
      }
      const { status, data } = antwoord;
      if (status >= 200 && status < 300) {
        await bewaarAntwoord(opslag, actie, data);
        // Marking a place Jaap had already marked gives the existing annotation, with its own
        // id: later rows about the client id go to that one. The same for a bookmark.
        const echt = (data as { annotatie?: { id?: string } } | null)?.annotatie?.id;
        if (actie.soort === 'maak' && echt && echt !== actie.id) {
          for (const later of rij.slice(i + 1)) {
            if (annotatieVan(later.actie) !== actie.id) continue;
            later.actie = metAnnotatie(later.actie, echt);
            await opslag.vervangInRij(later.nr, later.actie);
          }
        }
        const echteBladwijzer = (data as { bladwijzer?: { id?: string } } | null)?.bladwijzer?.id;
        if (actie.soort === 'bladwijzer' && echteBladwijzer && echteBladwijzer !== actie.id) {
          for (const later of rij.slice(i + 1)) {
            if (later.actie.soort !== 'bladwijzer_weg' || later.actie.id !== actie.id) continue;
            later.actie = { ...later.actie, id: echteBladwijzer };
            await opslag.vervangInRij(later.nr, later.actie);
          }
        }
        stand.afgespeeld++;
      } else if (status === 401) {
        stand.stop = 'niet_ingelogd';
        return stand;
      } else if (status === 409 && fout(data).code === 'verouderd') {
        const huidig = (fout(data).details as { huidig?: unknown } | undefined)?.huidig;
        if (huidig && actie.soort === 'bladwijzer_weg') {
          await opslag.bewaar({ bladwijzers: [huidig as SpiegelBladwijzer] });
        } else if (huidig && actie.soort !== 'positie' && actie.soort !== 'bladwijzer') {
          const { annotatie, berichten } = naarSpiegel(huidig);
          await opslag.bewaar({ annotaties: [annotatie], berichten });
        }
        stand.overgenomen++;
      } else if (status === 0 || status === 429 || status >= 500) {
        stand.stop = 'server';
        return stand;
      } else {
        const f = fout(data);
        stand.verworpen.push({
          actie,
          status,
          code: f.code ?? `http_${status}`,
          bericht: f.bericht ?? '',
        });
      }
      await opslag.haalUitRij(nr);
    }
  }
  return stand;
}

/**
 * Fetches every change since the last one this device saw into the local copy. `wisBoeken` gets
 * the books deleted since then (LZ-79), before this device counts them as seen.
 */
export async function haalOp(
  opslag: Opslag,
  doe: Doe,
  wisBoeken?: (ids: string[]) => Promise<void>,
): Promise<'ok' | 'netwerk' | 'niet_ingelogd' | 'fout'> {
  let seq = await opslag.seq();
  for (let pagina = 0; pagina < 1000; pagina++) {
    let antwoord: { status: number; data: unknown };
    try {
      antwoord = await doe({ methode: 'GET', pad: `/api/sync?sinds=${seq}&limiet=500` });
    } catch {
      return 'netwerk';
    }
    if (antwoord.status === 401) return 'niet_ingelogd';
    if (antwoord.status !== 200) return 'fout';
    const p = antwoord.data as {
      seq: number;
      meer: boolean;
      reset?: boolean;
      boeken?: { id: string; verwijderd_op: string | null }[];
      annotaties: SpiegelAnnotatie[];
      berichten: SpiegelBericht[];
      /** Absent from a server before LZ-26. */
      bladwijzers?: SpiegelBladwijzer[];
    };
    if (p.reset) {
      // Tombstones before our point were cleaned up on the server: start over from 0.
      await opslag.bewaar({ reset: true, seq: 0 });
      seq = 0;
      continue;
    }
    const weg = (p.boeken ?? []).filter((b) => b.verwijderd_op).map((b) => b.id);
    if (weg.length) await wisBoeken?.(weg);
    await opslag.bewaar({
      annotaties: p.annotaties,
      berichten: p.berichten,
      bladwijzers: p.bladwijzers ?? [],
      seq: p.seq,
    });
    seq = p.seq;
    if (!p.meer) return 'ok';
  }
  return 'ok';
}
