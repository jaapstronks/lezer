// Small EPUBs built in the test with zip.js, so no book text of anyone else lands in git.
import {
  configure,
  TextReader,
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipWriter,
} from '@zip.js/zip.js';

configure({ useWebWorkers: false });

export interface FixtureOpties {
  titel?: string;
  onderwerp?: string;
  omslag?: Uint8Array;
  /** XHTML bodies of the chapters; default: two short chapters. */
  hoofdstukken?: { titel: string; body: string }[];
  /** The list items of the nav, for nested contents; default: one per chapter. */
  nav?: string;
  /** Extra files, e.g. META-INF/encryption.xml or META-INF/rights.xml. */
  extra?: Record<string, string | Uint8Array>;
  /** Leave out the OPF (to test geen_epub). */
  zonderOpf?: boolean;
}

export const STANDAARD_HOOFDSTUKKEN = [
  {
    titel: 'Eerste hoofdstuk',
    body: `<h1>Eerste hoofdstuk</h1>
<p>Het Dasein is in-de-wereld-zijn, en die wereld is altijd al gedeeld met anderen.</p>
<p>Een “geworpen” bestaan ontwerpt zich naar zijn mogelijkheden – telkens opnieuw.</p>
<script>document.title = 'boobytrap'</script>`,
  },
  {
    titel: 'Tweede hoofdstuk',
    body: `<h1>Tweede hoofdstuk</h1>
<p>De cyborg is een geval van grenzen: tussen mens en machine, tussen dier en mens.</p>`,
  },
];

const xhtml = (titel: string, body: string) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="nl">
<head><title>${titel}</title></head>
<body>
${body}
</body>
</html>`;

export async function maakEpub(opties: FixtureOpties = {}): Promise<Uint8Array> {
  const titel = opties.titel ?? 'Proefboek';
  const hoofdstukken = opties.hoofdstukken ?? STANDAARD_HOOFDSTUKKEN;
  const zip = new ZipWriter(new Uint8ArrayWriter(), {
    extendedTimestamp: false,
    // Fixed, so the same options give the same bytes (and book id) across a clock tick.
    lastModDate: new Date('2026-11-30T00:00:00Z'),
  });
  await zip.add('mimetype', new TextReader('application/epub+zip'), { level: 0 });
  await zip.add(
    'META-INF/container.xml',
    new TextReader(`<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`),
  );
  if (!opties.zonderOpf)
    await zip.add(
      'OEBPS/content.opf',
      new TextReader(`<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:0b6f5f0e-0000-4000-8000-000000000001</dc:identifier>
    <dc:title>${titel}</dc:title>
    <dc:creator>Proefauteur</dc:creator>
    <dc:language>nl</dc:language>
    ${opties.onderwerp ? `<dc:subject>${opties.onderwerp}</dc:subject>` : ''}
    <meta property="dcterms:modified">2026-11-30T00:00:00Z</meta>
  </metadata>
  <manifest>
    ${opties.omslag ? '<item id="cover" href="cover.png" media-type="image/png" properties="cover-image"/>' : ''}
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
${hoofdstukken.map((_, i) => `    <item id="h${i + 1}" href="h${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('\n')}
  </manifest>
  <spine>
    <itemref idref="nav" linear="no"/>
${hoofdstukken.map((_, i) => `    <itemref idref="h${i + 1}"/>`).join('\n')}
  </spine>
</package>`),
    );
  await zip.add(
    'OEBPS/nav.xhtml',
    new TextReader(
      xhtml(
        'Inhoud',
        `<nav epub:type="toc"><ol>
${opties.nav ?? hoofdstukken.map((h, i) => `<li><a href="h${i + 1}.xhtml">${h.titel}</a></li>`).join('\n')}
</ol></nav>`,
      ),
    ),
  );
  for (const [i, h] of hoofdstukken.entries())
    await zip.add(`OEBPS/h${i + 1}.xhtml`, new TextReader(xhtml(h.titel, h.body)));
  if (opties.omslag) await zip.add('OEBPS/cover.png', new Uint8ArrayReader(opties.omslag));
  for (const [naam, inhoud] of Object.entries(opties.extra ?? {}))
    await zip.add(
      naam,
      typeof inhoud === 'string' ? new TextReader(inhoud) : new Uint8ArrayReader(inhoud),
    );
  return zip.close();
}

export const encryptie = (algoritme: string) => `<?xml version="1.0"?>
<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container"
  xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
  <enc:EncryptedData>
    <enc:EncryptionMethod Algorithm="${algoritme}"/>
    <enc:CipherData><enc:CipherReference URI="OEBPS/font.otf"/></enc:CipherData>
  </enc:EncryptedData>
</encryption>`;

/** Overwrites the uncompressed size of `naam` in the central directory: a lying zip. */
export function liegOverGrootte(zip: Uint8Array, naam: string, grootte: number): Uint8Array {
  const kopie = zip.slice();
  const dv = new DataView(kopie.buffer);
  const naamBytes = new TextEncoder().encode(naam);
  for (let i = 0; i < kopie.length - 46; i++) {
    if (dv.getUint32(i, true) !== 0x02014b50) continue;
    const lengte = dv.getUint16(i + 28, true);
    const gevonden = kopie.subarray(i + 46, i + 46 + lengte);
    if (lengte === naamBytes.length && gevonden.every((b, j) => b === naamBytes[j])) {
      dv.setUint32(i + 24, grootte, true);
      return kopie;
    }
  }
  throw new Error(`${naam} not in the central directory`);
}

/** Name → uncompressed size, as the central directory declares it. */
export function zipGroottes(zip: Uint8Array): Map<string, number> {
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const uit = new Map<string, number>();
  for (let i = 0; i < zip.length - 46; i++) {
    if (dv.getUint32(i, true) !== 0x02014b50) continue;
    const lengte = dv.getUint16(i + 28, true);
    uit.set(
      new TextDecoder().decode(zip.subarray(i + 46, i + 46 + lengte)),
      dv.getUint32(i + 24, true),
    );
  }
  return uit;
}

/** A zip64 directory of `aantal` empty entries and nothing else (recipe from the LZ-2 review). */
export function veelItems(aantal: number): Uint8Array {
  const per = 47; // 46-byte header plus a 1-character name
  const cd = aantal * per;
  const uit = new Uint8Array(cd + 56 + 20 + 22);
  const dv = new DataView(uit.buffer);
  for (let i = 0; i < aantal; i++) {
    const o = i * per;
    dv.setUint32(o, 0x02014b50, true);
    dv.setUint16(o + 4, 20, true);
    dv.setUint16(o + 6, 20, true);
    dv.setUint16(o + 28, 1, true);
    uit[o + 46] = 97;
  }
  let o = cd; // zip64 end of central directory
  dv.setUint32(o, 0x06064b50, true);
  dv.setBigUint64(o + 4, 44n, true);
  dv.setUint16(o + 12, 45, true);
  dv.setUint16(o + 14, 45, true);
  dv.setBigUint64(o + 24, BigInt(aantal), true);
  dv.setBigUint64(o + 32, BigInt(aantal), true);
  dv.setBigUint64(o + 40, BigInt(cd), true);
  o += 56; // zip64 locator
  dv.setUint32(o, 0x07064b50, true);
  dv.setBigUint64(o + 8, BigInt(cd), true);
  dv.setUint32(o + 16, 1, true);
  o += 20; // end of central directory
  dv.setUint32(o, 0x06054b50, true);
  dv.setUint16(o + 8, 0xffff, true);
  dv.setUint16(o + 10, 0xffff, true);
  dv.setUint32(o + 12, 0xffffffff, true);
  dv.setUint32(o + 16, 0xffffffff, true);
  return uit;
}
