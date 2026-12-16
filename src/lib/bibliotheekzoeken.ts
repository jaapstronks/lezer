// Searching the whole library (LZ-34). GET /api/zoek searches every book on the server (FTS per
// section) and gives at most GRENZEN.zoekTreffers hits, each with a fragment in which the
// matching words stand between `**`. This turns those hits into what the library page shows
// (grouped per book, the fragment as plain parts, never HTML) and into the link that opens the
// book on the match and searches on with the in-book search of LZ-25. The fragment is
// book text: data. A `**` in the book itself only shifts the emphasis, it can never become
// markup. No DOM: tests/bibliotheekzoeken.test.ts runs this in Node.
import { GRENZEN } from './grenzen.ts';

/** One hit as /api/zoek gives it (docs/reference/api.md). */
export interface BibliotheekTreffer {
  boek_id: string;
  boek_titel: string;
  sectie_idx: number;
  sectie_titel: string | null;
  fragment: string;
  anker?: Zoekanker | null;
}

/** UTF-16 offsets of the first highlighted match in the section text without whitespace. */
export interface Zoekanker {
  vanaf: number;
  tot: number;
}

/** A piece of a fragment; `nadruk` for the words the search matched. */
export interface Deel {
  tekst: string;
  nadruk: boolean;
}

/** `voor **woord** na` → [voor, woord (nadruk), na]; empty pieces left out. */
export function fragmentDelen(fragment: string): Deel[] {
  return fragment
    .replace(/\s+/g, ' ')
    .split('**')
    .map((tekst, i) => ({ tekst, nadruk: i % 2 === 1 }))
    .filter((d) => d.tekst);
}

export interface BoekTreffers {
  boek_id: string;
  boek_titel: string;
  treffers: BibliotheekTreffer[];
}

/**
 * The hits per book, books in the order of their best hit (the server sorts on rank), the hits
 * of one book in that same order.
 */
export function perBoek(treffers: readonly BibliotheekTreffer[]): BoekTreffers[] {
  const uit = new Map<string, BoekTreffers>();
  for (const t of treffers) {
    let boek = uit.get(t.boek_id);
    if (!boek) {
      boek = { boek_id: t.boek_id, boek_titel: t.boek_titel, treffers: [] };
      uit.set(t.boek_id, boek);
    }
    boek.treffers.push(t);
  }
  return [...uit.values()];
}

/** Whether the server stopped at its maximum: there may be more than these. */
export const afgekapt = (treffers: readonly unknown[]): boolean =>
  treffers.length >= GRENZEN.zoekTreffers;

/** Only the numeric anchor and the user's query go in the address. */
export function trefferLink(
  t: Pick<BibliotheekTreffer, 'boek_id' | 'sectie_idx' | 'anker'>,
  vraag: string,
) {
  const zoek = new URLSearchParams({ sectie: String(t.sectie_idx), zoek: vraag.trim() });
  if (t.anker) zoek.set('treffer', `${t.anker.vanaf}-${t.anker.tot}`);
  return `/boek/${t.boek_id}?${zoek}`;
}

export interface ZoekOpdracht {
  vraag: string;
  sectie: number;
  anker?: Zoekanker;
}

export function leesZoekanker(waarde: string): Zoekanker | null {
  const delen = /^(\d{1,9})-(\d{1,9})$/.exec(waarde);
  if (!delen) return null;
  const vanaf = Number(delen[1]);
  const tot = Number(delen[2]);
  return vanaf < tot ? { vanaf, tot } : null;
}

/** The search in a book page's address (from trefferLink); null when there is none or it is odd. */
export function zoekUitAdres(params: Pick<URLSearchParams, 'get'>): ZoekOpdracht | null {
  const vraag = params.get('zoek')?.trim() ?? '';
  const sectie = params.get('sectie') ?? '';
  if (!vraag || vraag.length > GRENZEN.zoekVraagTekens || !/^\d{1,6}$/.test(sectie)) return null;
  const anker = leesZoekanker(params.get('treffer') ?? '');
  return { vraag, sectie: Number(sectie), ...(anker ? { anker } : {}) };
}

/**
 * The first hit of the in-book search that lies in `sectie`; `sectieVan` resolves a hit's CFI
 * to its section (the view knows how). -1 when there is none (yet).
 */
export function eersteInSectie(
  treffers: readonly { cfi: string }[],
  sectie: number,
  sectieVan: (cfi: string) => number | undefined,
): number {
  return treffers.findIndex((t) => {
    try {
      return sectieVan(t.cfi) === sectie;
    } catch {
      return false;
    }
  });
}
