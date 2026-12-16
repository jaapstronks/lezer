// The device's local copy of annotations and threads (LZ-7, docs/reference/datamodel.md § Sync):
// rows from GET /api/sync plus what the server answered to the reader's own writes, newest seq
// wins per row. `bouw` turns page data, this copy and the queued writes into what the reader
// shows, so a mark made offline is there at once and stays there after a reload without network.
// Plain logic and a memory store; the IndexedDB store is in idb.ts. No server imports.
import { heeftOpenVraag } from '../draad.ts';
import type { Annotatie, Bericht } from '../klant.ts';
import type { Actie, Rij } from './wachtrij.ts';

/** An annotation row as GET /api/sync gives it: with tombstone and seq, without thread. */
export interface SpiegelAnnotatie {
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
  verwijderd_op: string | null;
  seq: number;
}

/** A bookmark (LZ-26) as GET /api/sync and the API give it. */
export interface SpiegelBladwijzer {
  id: string;
  boek_id: string;
  sectie_idx: number;
  cfi: string;
  fractie: number;
  fragment: string;
  gemaakt_op: string;
  bijgewerkt_op: string;
  verwijderd_op: string | null;
  seq: number;
}

/** A bookmark as the reader shows it. */
export type LokaleBladwijzer = Omit<SpiegelBladwijzer, 'verwijderd_op' | 'seq'> & {
  /** Set on this device and not yet on the server. */
  wacht?: boolean;
};

export interface SpiegelBericht extends Bericht {
  bijgewerkt_op: string;
  verwijderd_op: string | null;
  seq: number;
}

/** What the reader draws: an annotation with its thread, possibly still waiting in the queue. */
export interface LokaleAnnotatie extends Annotatie {
  /** Made or changed on this device and not yet on the server. */
  wacht?: boolean;
}

export interface Bewaring {
  annotaties?: SpiegelAnnotatie[];
  berichten?: SpiegelBericht[];
  bladwijzers?: SpiegelBladwijzer[];
  /** The highest seq this copy now holds. */
  seq?: number;
  /** Empty the copy first (the server answered `reset`). */
  reset?: boolean;
}

/** The queue and the local copy. One implementation per platform, same behaviour. */
export interface Opslag {
  rij(): Promise<Rij[]>;
  zetInRij(actie: Actie): Promise<void>;
  vervangInRij(nr: number, actie: Actie): Promise<void>;
  haalUitRij(nr: number): Promise<void>;
  seq(): Promise<number>;
  /** Stores rows, keeping per id the one with the highest seq. */
  bewaar(b: Bewaring): Promise<void>;
  spiegelVan(boek: string): Promise<Spiegel>;
}

/** The local copy of one book. */
export interface Spiegel {
  annotaties: SpiegelAnnotatie[];
  berichten: SpiegelBericht[];
  bladwijzers: SpiegelBladwijzer[];
}

/** An API annotation (with or without thread) split into a sync row and its messages. */
export function naarSpiegel(waarde: unknown): {
  annotatie: SpiegelAnnotatie;
  berichten: SpiegelBericht[];
} {
  const {
    berichten,
    open_vraag: _open,
    ...annotatie
  } = waarde as SpiegelAnnotatie & {
    berichten?: SpiegelBericht[];
    open_vraag?: boolean;
  };
  return {
    annotatie: { ...annotatie, verwijderd_op: annotatie.verwijderd_op ?? null },
    berichten: berichten ?? [],
  };
}

/** The row to keep: a higher seq is a later write on the server. */
export const nieuwste = <T extends { seq: number }>(bestaand: T | undefined, nieuw: T): T =>
  bestaand && bestaand.seq > nieuw.seq ? bestaand : nieuw;

type Draadloos = Omit<LokaleAnnotatie, 'berichten' | 'open_vraag'> & {
  seq: number;
  verwijderd_op: string | null;
};

/**
 * The annotations of `boek` as the reader shows them: the page data (rendered by the server, or
 * a cached copy of that page when offline), overruled per row by a newer one from the local
 * copy, with the queued writes applied on top in order.
 */
export function bouw(
  pagina: Annotatie[],
  spiegel: Pick<Spiegel, 'annotaties' | 'berichten'>,
  acties: Actie[],
  boek: string,
): LokaleAnnotatie[] {
  const annotaties = new Map<string, Draadloos>();
  const berichten = new Map<string, SpiegelBericht & { wacht?: boolean }>();
  for (const a of pagina) {
    const { berichten: draad, open_vraag: _open, ...rest } = a as Annotatie & { seq?: number };
    annotaties.set(a.id, { seq: 0, verwijderd_op: null, ...rest });
    for (const b of draad)
      berichten.set(b.id, { seq: 0, bijgewerkt_op: b.gemaakt_op, verwijderd_op: null, ...b });
  }
  for (const a of spiegel.annotaties)
    if (a.boek_id === boek) annotaties.set(a.id, nieuwste(annotaties.get(a.id), a));
  for (const b of spiegel.berichten) berichten.set(b.id, nieuwste(berichten.get(b.id), b));
  for (const [id, a] of annotaties) if (a.verwijderd_op) annotaties.delete(id);

  let volgnr = Number.MAX_SAFE_INTEGER - acties.length;
  for (const actie of acties) {
    if (actie.soort === 'maak') {
      if (actie.boek !== boek || annotaties.has(actie.id)) continue;
      // The server answers a second mark on the same place with the first one.
      const al = [...annotaties.values()].some((a) => a.cfi === actie.cfi && a.auteur === 'jaap');
      if (al) continue;
      annotaties.set(actie.id, {
        id: actie.id,
        boek_id: actie.boek,
        sectie_idx: actie.sectie,
        cfi: actie.cfi,
        citaat: { exact: actie.citaat.exact, voor: '', na: '' },
        kleur: actie.kleur,
        noot: null,
        auteur: 'jaap',
        gemaakt_op: actie.bijgewerkt_op,
        bijgewerkt_op: actie.bijgewerkt_op,
        verwijderd_op: null,
        seq: Number.MAX_SAFE_INTEGER,
        wacht: true,
      });
    } else if (actie.soort === 'wijzig') {
      const a = annotaties.get(actie.id);
      if (!a) continue;
      annotaties.set(actie.id, {
        ...a,
        ...(actie.kleur !== undefined ? { kleur: actie.kleur } : {}),
        ...(actie.noot !== undefined ? { noot: actie.noot } : {}),
        wacht: true,
      });
    } else if (actie.soort === 'verwijder') {
      annotaties.delete(actie.id);
    } else if (actie.soort === 'bericht') {
      if (!annotaties.has(actie.annotatie_id) || berichten.has(actie.id)) continue;
      berichten.set(actie.id, {
        id: actie.id,
        annotatie_id: actie.annotatie_id,
        soort: actie.vraag ? 'vraag' : 'reactie',
        auteur: 'jaap',
        tekst: actie.tekst,
        volgnr: volgnr++,
        vraag_id: null,
        gemaakt_op: actie.bijgewerkt_op,
        bijgewerkt_op: actie.bijgewerkt_op,
        verwijderd_op: null,
        seq: Number.MAX_SAFE_INTEGER,
        wacht: true,
      });
    }
  }

  const draden = new Map<string, Bericht[]>();
  for (const b of [...berichten.values()].sort((x, y) => x.volgnr - y.volgnr)) {
    if (b.verwijderd_op) continue;
    const { seq: _s, verwijderd_op: _v, bijgewerkt_op: _b, ...bericht } = b;
    const draad = draden.get(b.annotatie_id);
    if (draad) draad.push(bericht);
    else draden.set(b.annotatie_id, [bericht]);
  }
  return [...annotaties.values()].map(({ seq: _s, verwijderd_op: _v, ...a }) => {
    const draad = draden.get(a.id) ?? [];
    return { ...a, berichten: draad, open_vraag: heeftOpenVraag(draad) };
  });
}

/**
 * The bookmarks of `boek` as the reader shows them, built like the annotations: page data,
 * overruled per row by a newer one from the local copy, queued sets and removals on top.
 */
export function bouwBladwijzers(
  pagina: readonly Omit<SpiegelBladwijzer, 'verwijderd_op' | 'seq'>[],
  spiegel: readonly SpiegelBladwijzer[],
  acties: readonly Actie[],
  boek: string,
): LokaleBladwijzer[] {
  const rijen = new Map<string, SpiegelBladwijzer & { wacht?: boolean }>();
  for (const b of pagina) rijen.set(b.id, { seq: 0, verwijderd_op: null, ...b });
  for (const b of spiegel) if (b.boek_id === boek) rijen.set(b.id, nieuwste(rijen.get(b.id), b));
  for (const [id, b] of rijen) if (b.verwijderd_op) rijen.delete(id);
  for (const actie of acties) {
    if (actie.soort === 'bladwijzer') {
      if (actie.boek !== boek || rijen.has(actie.id)) continue;
      // The server answers a second bookmark on the same place with the first one.
      if ([...rijen.values()].some((b) => b.cfi === actie.cfi)) continue;
      rijen.set(actie.id, {
        id: actie.id,
        boek_id: actie.boek,
        sectie_idx: actie.sectie,
        cfi: actie.cfi,
        fractie: actie.fractie,
        fragment: actie.fragment,
        gemaakt_op: actie.bijgewerkt_op,
        bijgewerkt_op: actie.bijgewerkt_op,
        verwijderd_op: null,
        seq: Number.MAX_SAFE_INTEGER,
        wacht: true,
      });
    } else if (actie.soort === 'bladwijzer_weg') {
      rijen.delete(actie.id);
    }
  }
  return [...rijen.values()].map(({ seq: _s, verwijderd_op: _v, ...b }) => b);
}

/** The store in memory: for tests, and in a browser where IndexedDB will not open. */
export function geheugenOpslag(): Opslag {
  let rij: Rij[] = [];
  let volgende = 1;
  let seq = 0;
  let annotaties = new Map<string, SpiegelAnnotatie>();
  let berichten = new Map<string, SpiegelBericht>();
  let bladwijzers = new Map<string, SpiegelBladwijzer>();
  return {
    rij: async () => rij.map((r) => ({ nr: r.nr, actie: structuredClone(r.actie) })),
    zetInRij: async (actie) => {
      rij.push({ nr: volgende++, actie: structuredClone(actie) });
    },
    vervangInRij: async (nr, actie) => {
      rij = rij.map((r) => (r.nr === nr ? { nr, actie: structuredClone(actie) } : r));
    },
    haalUitRij: async (nr) => {
      rij = rij.filter((r) => r.nr !== nr);
    },
    seq: async () => seq,
    bewaar: async (b) => {
      if (b.reset) {
        annotaties = new Map();
        berichten = new Map();
        bladwijzers = new Map();
      }
      for (const a of b.annotaties ?? []) annotaties.set(a.id, nieuwste(annotaties.get(a.id), a));
      for (const x of b.berichten ?? []) berichten.set(x.id, nieuwste(berichten.get(x.id), x));
      for (const x of b.bladwijzers ?? [])
        bladwijzers.set(x.id, nieuwste(bladwijzers.get(x.id), x));
      if (b.seq !== undefined) seq = b.seq;
    },
    spiegelVan: async (boek) => {
      const eigen = [...annotaties.values()].filter((a) => a.boek_id === boek);
      const ids = new Set(eigen.map((a) => a.id));
      return {
        annotaties: eigen,
        berichten: [...berichten.values()].filter((b) => ids.has(b.annotatie_id)),
        bladwijzers: [...bladwijzers.values()].filter((b) => b.boek_id === boek),
      };
    },
  };
}
