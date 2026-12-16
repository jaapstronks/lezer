// Opening an untrusted EPUB on the server: zip limits before anything is unpacked, a DRM check,
// then foliate-js's own parser (the one the reader uses) in jsdom, and per spine item the
// readable text from anker.ts. jsdom, because the same parser runs in the browser.
//
// What jsdom does here: DOMParser only. Scripts never run in a parsed document, nothing is
// fetched, and its XML parser (saxes) expands no DTD entities; a section that is not
// well-formed XHTML is read again as HTML, the way a browser would still show it.
import sharp from 'sharp';
import { genreVan, type Genre } from '../plank.ts';
import { JSDOM } from 'jsdom';
import { fouten } from '../../i18n/nl.ts';
import { leesbareTekst } from '../anker.ts';
import { GRENZEN } from '../grenzen.ts';
import type { EPUB as EpubKlasse, TocItem } from '../vendor/foliate-js/epub.js';
import type { Entry } from '../vendor/foliate-js/vendor/zip.js';
import { ApiFout } from './http.ts';
import { meetOpmaak } from './nesting.ts';

// libvips selects the decoder from the buffer. Set the process-wide allowlist once.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({
  operation: [
    'VipsForeignLoadJpegBuffer',
    'VipsForeignLoadPngBuffer',
    'VipsForeignLoadNsgifBuffer',
    'VipsForeignLoadWebpBuffer',
  ],
});

export interface InhoudItem {
  titel: string;
  sectie_idx: number | null;
  /** Where the heading is, only in a contents of our own (LZ-70, server/inhoud.ts). */
  cfi?: string;
  kinderen: InhoudItem[];
}

export interface GelezenSectie {
  idx: number;
  href: string;
  cfi_basis: string;
  titel: string | null;
  lineair: boolean;
  tekst: string;
}

export interface GelezenBoek {
  genre: Genre;
  omslag: Buffer | null;
  titel: string;
  auteur: string;
  taal: string;
  inhoud: InhoudItem[];
  secties: GelezenSectie[];
}

/** The limits leesEpub enforces; tests pass smaller ones. */
export type EpubGrenzen = Record<
  | 'uitgepaktBytes'
  | 'zipItems'
  | 'tekstdocumentBytes'
  | 'tekstTotaalBytes'
  | 'titelTekens'
  | 'auteurTekens'
  | 'taalTekens'
  | 'inhoudItems'
  | 'inhoudDiepte'
  | 'inhoudTitelTekens',
  number
>;

// Font obfuscation is not DRM: foliate undoes it, and the text is never touched by it.
const FONT_OBFUSCATIE = new Set([
  'http://www.idpf.org/2008/embedding',
  'http://ns.adobe.com/pdf/enc#RC',
]);

const venster = new JSDOM('').window;

/**
 * jsdom's DOMParser behind a measurement (nesting.ts): a document nested deeper than the limit,
 * or one the parser would build too many elements from, never reaches jsdom. Every parse of
 * EPUB content goes through this one, foliate's included.
 */
class BegrensdeParser {
  parseFromString(bron: string, type: DOMParserSupportedType): Document {
    const meting = meetOpmaak(bron, type, {
      diepte: GRENZEN.nestingDiepte,
      elementenMarge: GRENZEN.elementenMarge,
    });
    if (meting.te === 'diep')
      throw new ApiFout('geen_epub', fouten.teDiepGenest(GRENZEN.nestingDiepte), {
        max_diepte: GRENZEN.nestingDiepte,
      });
    if (meting.te === 'veel')
      throw new ApiFout('geen_epub', fouten.teVeelElementen, {
        max_elementen: bron.length + GRENZEN.elementenMarge,
      });
    return new venster.DOMParser().parseFromString(bron, type);
  }
}

type Zip = typeof import('../vendor/foliate-js/vendor/zip.js');

// foliate-js reads DOMParser from the global scope (a class field of EPUB). Only the bounded
// parser is installed, nothing else of the window.
let foliate: Promise<{
  EPUB: typeof EpubKlasse;
  zip: Zip;
}>;
function laadFoliate() {
  foliate ??= (async () => {
    globalThis.DOMParser = BegrensdeParser as unknown as typeof DOMParser;
    const zip = await import('../vendor/foliate-js/vendor/zip.js');
    zip.configure({ useWebWorkers: false });
    const { EPUB } = await import('../vendor/foliate-js/epub.js');
    return { EPUB, zip };
  })();
  return foliate;
}

/**
 * Reads one entry, but never more bytes than the zip directory declared for it: a lying
 * entry aborts while inflating instead of filling memory first.
 */
async function leesItem(entry: Entry): Promise<Uint8Array> {
  const max = entry.uncompressedSize;
  const delen: Uint8Array[] = [];
  let totaal = 0;
  // zip.js reports a failed write as a closed-stream error, so the overrun is remembered here.
  let overschreden = false;
  const writable = new WritableStream<Uint8Array>({
    write(deel) {
      totaal += deel.byteLength;
      if (totaal > max) {
        overschreden = true;
        throw new ApiFout('te_groot', fouten.liegendeGrootte);
      }
      delen.push(deel);
    },
  });
  try {
    await entry.getData({ writable });
  } catch (fout) {
    if (overschreden || (fout instanceof Error && /uncompressed size/i.test(fout.message)))
      throw new ApiFout('te_groot', fouten.liegendeGrootte);
    throw new ApiFout('geen_epub', fouten.geenEpub);
  }
  const uit = new Uint8Array(totaal);
  let plek = 0;
  for (const deel of delen) {
    uit.set(deel, plek);
    plek += deel.byteLength;
  }
  return uit;
}

const tekstVan = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

function controleerDrm(items: Map<string, Entry>, encryptie: string | null): void {
  if (items.has('META-INF/rights.xml')) throw new ApiFout('drm', fouten.drm);
  if (encryptie === null) return;
  const doc = new BegrensdeParser().parseFromString(encryptie, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new ApiFout('drm', fouten.drm);
  for (const methode of Array.from(doc.getElementsByTagNameNS('*', 'EncryptionMethod'))) {
    if (!FONT_OBFUSCATIE.has(methode.getAttribute('Algorithm') ?? ''))
      throw new ApiFout('drm', fouten.drm);
  }
}

// foliate parses OPF metadata into strings, language maps ({en: 'x', nl: 'y'}) and contributor
// objects ({name: ...}); this flattens any of those to one plain string.
function platteTekst(waarde: unknown): string {
  if (typeof waarde === 'string') return waarde.replace(/\s+/g, ' ').trim();
  if (Array.isArray(waarde)) return waarde.map(platteTekst).filter(Boolean).join(', ');
  if (waarde && typeof waarde === 'object') {
    const object = waarde as Record<string, unknown>;
    if ('name' in object) return platteTekst(object.name);
    const eerste = Object.values(object)[0];
    return platteTekst(eerste);
  }
  return '';
}

// Cut to at most `max` UTF-16 units including the ellipsis, never inside a surrogate pair.
const kap = (tekst: string, max: number): string =>
  tekst.length > max ? `${Array.from(tekst.slice(0, max)).slice(0, -1).join('')}…` : tekst;

/**
 * The table of contents, capped: it lands in `boeken.inhoud` and in every book response, so
 * entries past the limits (count, depth, title length) are dropped or cut off.
 */
function inhoudVan(
  toc: TocItem[] | null | undefined,
  secties: { id: string }[],
  grenzen: EpubGrenzen,
): InhoudItem[] {
  const idxVan = new Map(secties.map((s, i) => [s.id, i] as const));
  let over = grenzen.inhoudItems;
  const loop = (items: TocItem[] | null | undefined, diepte: number): InhoudItem[] => {
    const uit: InhoudItem[] = [];
    if (!items || diepte > grenzen.inhoudDiepte) return uit;
    for (const item of items) {
      if (over <= 0) break;
      over--;
      const pad = item.href?.split('#')[0] ?? '';
      uit.push({
        titel: kap(platteTekst(item.label ?? ''), grenzen.inhoudTitelTekens),
        sectie_idx: idxVan.get(pad) ?? null,
        kinderen: loop(item.subitems, diepte + 1),
      });
    }
    return uit;
  };
  return loop(toc, 1);
}

/** First table-of-contents title per section, depth first. */
export function sectietitels(inhoud: InhoudItem[]): Map<number, string> {
  const uit = new Map<number, string>();
  const loop = (items: InhoudItem[]) => {
    for (const item of items) {
      if (item.sectie_idx !== null && item.titel && !uit.has(item.sectie_idx))
        uit.set(item.sectie_idx, item.titel);
      loop(item.kinderen);
    }
  };
  loop(inhoud);
  return uit;
}

function parseSectie(bron: string, mediaType: string): Document {
  const parser = new BegrensdeParser();
  if (mediaType !== 'text/html') {
    const xml = parser.parseFromString(bron, 'application/xhtml+xml');
    if (!xml.getElementsByTagName('parsererror').length) return xml;
  }
  return parser.parseFromString(bron, 'text/html');
}

/**
 * The zip directory, one entry at a time: the item and size limits stop the loop, so a
 * directory with millions of tiny entries never becomes millions of objects.
 */
async function leesDirectory(zip: Zip, bytes: Uint8Array, grenzen: EpubGrenzen): Promise<Entry[]> {
  const lezer = new zip.ZipReader(new zip.BlobReader(new Blob([bytes as Uint8Array<ArrayBuffer>])));
  const entries: Entry[] = [];
  let uitgepakt = 0;
  try {
    for await (const entry of lezer.getEntriesGenerator()) {
      entries.push(entry);
      uitgepakt += entry.uncompressedSize;
      if (entries.length > grenzen.zipItems)
        throw new ApiFout('te_groot', fouten.teVeelItems(grenzen.zipItems), {
          max_items: grenzen.zipItems,
        });
      if (uitgepakt > grenzen.uitgepaktBytes)
        throw new ApiFout('te_groot', fouten.uitgepaktTeGroot(grenzen.uitgepaktBytes), {
          max_bytes: grenzen.uitgepaktBytes,
        });
    }
  } catch (fout) {
    if (fout instanceof ApiFout) throw fout;
    throw new ApiFout('geen_epub', fouten.geenEpub);
  }
  return entries;
}

/** An opened EPUB: foliate's book plus a text reader that enforces the per-document limit. */
async function openEpub(bytes: Uint8Array, grenzen: EpubGrenzen) {
  const { EPUB, zip } = await laadFoliate();
  const entries = await leesDirectory(zip, bytes, grenzen);

  const items = new Map(entries.filter((e) => !e.directory).map((e) => [e.filename, e]));
  // Every text document goes whole into a synchronous parser, so each one has its own limit,
  // checked on the declared size before inflating (leesItem stops an entry that lies about it).
  const leesTekst = async (naam: string): Promise<string | null> => {
    const entry = items.get(naam);
    if (!entry) return null;
    if (entry.uncompressedSize > grenzen.tekstdocumentBytes)
      throw new ApiFout('te_groot', fouten.tekstdocumentTeGroot(grenzen.tekstdocumentBytes), {
        max_bytes: grenzen.tekstdocumentBytes,
      });
    return tekstVan(await leesItem(entry));
  };

  controleerDrm(items, await leesTekst('META-INF/encryption.xml'));

  let boek: EpubKlasse;
  try {
    boek = await new EPUB({
      loadText: leesTekst,
      loadBlob: async (naam: string, type?: string) => {
        const entry = items.get(naam);
        return entry
          ? new Blob([(await leesItem(entry)) as Uint8Array<ArrayBuffer>], { type: type ?? '' })
          : null;
      },
      getSize: (naam: string) => items.get(naam)?.uncompressedSize ?? 0,
    }).init();
  } catch (fout) {
    if (fout instanceof ApiFout) throw fout;
    throw new ApiFout('geen_epub', fouten.geenEpub);
  }
  if (!boek.sections.length) throw new ApiFout('geen_epub', fouten.geenSecties);
  return { boek, items, leesTekst };
}

/** One section as a document, the way the import read it: for anchoring a quote (LZ-4). */
export async function sectieDocument(
  bytes: Uint8Array,
  idx: number,
  grenzen: EpubGrenzen = GRENZEN,
): Promise<Document> {
  const { boek, leesTekst } = await openEpub(bytes, grenzen);
  const sectie = boek.sections[idx];
  if (!sectie) throw new ApiFout('niet_gevonden', fouten.sectieNietGevonden(boek.sections.length));
  const bron = (await leesTekst(sectie.id)) ?? '';
  try {
    return parseSectie(bron, boek.resources.getItemByHref(sectie.id)?.mediaType ?? '');
  } catch (fout) {
    if (fout instanceof ApiFout) throw fout;
    throw new ApiFout('geen_epub', fouten.sectieOnleesbaar);
  }
}

export async function leesEpub(
  bytes: Uint8Array,
  grenzen: EpubGrenzen = GRENZEN,
): Promise<GelezenBoek> {
  const { boek, items, leesTekst } = await openEpub(bytes, grenzen);
  // Each spine item is under its own limit, but many of them together still cost seconds of
  // parsing and GBs of memory; the declared sizes say so before anything is inflated. An item
  // the spine lists twice is parsed twice, so it counts twice.
  const tekstTotaal = boek.sections.reduce(
    (som, sectie) => som + (items.get(sectie.id)?.uncompressedSize ?? 0),
    0,
  );
  if (tekstTotaal > grenzen.tekstTotaalBytes)
    throw new ApiFout('te_groot', fouten.tekstTotaalTeGroot(grenzen.tekstTotaalBytes), {
      max_bytes: grenzen.tekstTotaalBytes,
    });

  const inhoud = inhoudVan(boek.toc, boek.sections, grenzen);
  const titels = sectietitels(inhoud);
  const secties: GelezenSectie[] = [];
  for (const [idx, sectie] of boek.sections.entries()) {
    const bron = await leesTekst(sectie.id);
    const mediaType = boek.resources.getItemByHref(sectie.id)?.mediaType ?? '';
    let tekst = '';
    try {
      if (bron !== null) tekst = leesbareTekst(parseSectie(bron, mediaType));
    } catch (fout) {
      if (fout instanceof ApiFout) throw fout;
      // Whatever else jsdom or the text walk trips over is bad input, not a server fault.
      throw new ApiFout('geen_epub', fouten.sectieOnleesbaar);
    }
    secties.push({
      idx,
      href: sectie.id,
      cfi_basis: sectie.cfi,
      titel: titels.get(idx) ?? null,
      lineair: sectie.linear !== 'no',
      tekst,
    });
  }

  const metadata = boek.metadata ?? {};
  return {
    ...(await tegelVan(boek, items)),
    titel: kap(platteTekst(metadata.title), grenzen.titelTekens) || 'Zonder titel',
    auteur: kap(platteTekst(metadata.author), grenzen.auteurTekens),
    taal: kap(platteTekst(metadata.language), grenzen.taalTekens),
    inhoud,
    secties,
  };
}

/** Extract shelf metadata without parsing the chapters again. Only decode raster covers. */
export async function leesTegel(bytes: Uint8Array) {
  const { boek, items } = await openEpub(bytes, GRENZEN);
  return tegelVan(boek, items);
}

const OMSLAG_SIGNATURES = [
  Buffer.from([255, 216, 255]),
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  Buffer.from('GIF87a'),
  Buffer.from('GIF89a'),
];
const RIFF = Buffer.from('RIFF');
const WEBP = Buffer.from('WEBP');

export function isRasterOmslag(bron: Buffer): boolean {
  return (
    OMSLAG_SIGNATURES.some((signature) => bron.subarray(0, signature.length).equals(signature)) ||
    (bron.subarray(0, 4).equals(RIFF) && bron.subarray(8, 12).equals(WEBP))
  );
}

async function tegelVan(boek: EpubKlasse, items: Map<string, Entry>) {
  const onderwerpen = boek.metadata?.subject;
  const genre = genreVan(
    (Array.isArray(onderwerpen) ? onderwerpen : [onderwerpen]).map(platteTekst),
  );
  const cover = boek.resources.cover;
  const entry = cover && items.get(cover.href);
  let omslag: Buffer | null = null;
  if (entry && entry.uncompressedSize <= 12 * 1024 * 1024) {
    try {
      const bron = Buffer.from(await leesItem(entry));
      if (isRasterOmslag(bron))
        omslag = await sharp(bron, { limitInputPixels: 32000000 })
          .rotate()
          .resize({ width: 384, height: 576, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 72 })
          .toBuffer();
    } catch {
      // A damaged cover leaves the book readable with a typeset cover.
    }
  }
  return { genre, omslag };
}
