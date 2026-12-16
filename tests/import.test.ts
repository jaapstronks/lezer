// LZ-2: importing an EPUB is a security boundary. Zip limits before unpacking, DRM refused,
// font obfuscation allowed, dedupe on sha256, readable text per section.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { importeer } from '../src/lib/server/import.ts';
import { leesEpub } from '../src/lib/server/epub.ts';
import { ApiFout } from '../src/lib/server/http.ts';
import { GRENZEN } from '../src/lib/grenzen.ts';
import { alsAgent, startOmgeving, verzoek } from './helpers/app.ts';
import { encryptie, liegOverGrootte, maakEpub, veelItems, zipGroottes } from './helpers/epub.ts';

let omgeving: ReturnType<typeof startOmgeving>;
before(() => {
  omgeving = startOmgeving();
});
after(() => omgeving.stop());

async function weigert(belofte: Promise<unknown>, code: string): Promise<ApiFout> {
  try {
    await belofte;
  } catch (fout) {
    assert.ok(fout instanceof ApiFout, `expected ApiFout, got ${String(fout)}`);
    assert.equal(fout.code, code);
    return fout;
  }
  assert.fail(`expected ${code}`);
}

test('the limits are the ones in the contract', () => {
  assert.equal(GRENZEN.uploadBytes, 100 * 1024 * 1024);
  assert.equal(GRENZEN.uitgepaktBytes, 500 * 1024 * 1024);
  assert.equal(GRENZEN.zipItems, 10_000);
  assert.equal(GRENZEN.tekstdocumentBytes, 16 * 1024 * 1024);
  assert.equal(GRENZEN.tekstTotaalBytes, 64 * 1024 * 1024);
  assert.equal(GRENZEN.leesMax, 20_000);
  assert.equal(GRENZEN.nestingDiepte, 256);
});

test('import reads metadata, contents and readable text per section', async () => {
  const res = await verzoek('/api/boeken', {
    methode: 'POST',
    headers: { ...alsAgent(), 'Content-Type': 'application/epub+zip' },
    body: (await maakEpub()) as Uint8Array<ArrayBuffer>,
  });
  assert.equal(res.status, 201);
  const { boek, nieuw } = await res.json();
  assert.equal(nieuw, true);
  assert.equal(boek.titel, 'Proefboek');
  assert.equal(boek.auteur, 'Proefauteur');
  assert.equal(boek.taal, 'nl');
  assert.deepEqual(
    boek.secties.map((s: { idx: number; titel: string | null; lineair: boolean }) => [
      s.idx,
      s.titel,
      s.lineair,
    ]),
    [
      [0, null, false],
      [1, 'Eerste hoofdstuk', true],
      [2, 'Tweede hoofdstuk', true],
    ],
  );
  assert.deepEqual(boek.inhoud, [
    { titel: 'Eerste hoofdstuk', sectie_idx: 1, kinderen: [] },
    { titel: 'Tweede hoofdstuk', sectie_idx: 2, kinderen: [] },
  ]);

  const tekst = await verzoek(`/api/boeken/${boek.id}/secties/1/tekst`, { headers: alsAgent() });
  assert.equal(tekst.status, 200);
  const pagina = await tekst.json();
  assert.equal(
    pagina.tekst,
    'Eerste hoofdstuk\n\nHet Dasein is in-de-wereld-zijn, en die wereld is altijd al gedeeld met anderen.\n\n' +
      'Een “geworpen” bestaan ontwerpt zich naar zijn mogelijkheden – telkens opnieuw.',
  );
  assert.ok(!pagina.tekst.includes('boobytrap'), 'script text is not book text');
  assert.equal(pagina.volgende, null);
  assert.ok(existsSync(join(omgeving.data, 'boeken')), 'books directory exists');
});

test('the same file twice gives the existing book back', async () => {
  const bytes = await maakEpub({ titel: 'Dubbel' });
  const eerste = await importeer(bytes);
  const tweede = await importeer(bytes);
  assert.equal(eerste.nieuw, true);
  assert.equal(tweede.nieuw, false);
  assert.equal(tweede.boek.id, eerste.boek.id);
  const res = await verzoek('/api/boeken', {
    methode: 'POST',
    headers: alsAgent(),
    body: bytes as Uint8Array<ArrayBuffer>,
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).boek.id, eerste.boek.id);
});

test('DRM is refused: rights.xml, or encryption that is not font obfuscation', async () => {
  await weigert(leesEpub(await maakEpub({ extra: { 'META-INF/rights.xml': '<rights/>' } })), 'drm');
  await weigert(
    leesEpub(
      await maakEpub({
        extra: {
          'META-INF/encryption.xml': encryptie('http://www.w3.org/2001/04/xmlenc#aes128-cbc'),
        },
      }),
    ),
    'drm',
  );
  const res = await verzoek('/api/boeken', {
    methode: 'POST',
    headers: alsAgent(),
    body: (await maakEpub({
      titel: 'Adobe',
      extra: { 'META-INF/rights.xml': '<r/>' },
    })) as Uint8Array<ArrayBuffer>,
  });
  assert.equal(res.status, 415);
  assert.equal((await res.json()).fout.code, 'drm');
});

test('font obfuscation is not DRM and imports', async () => {
  for (const algoritme of [
    'http://www.idpf.org/2008/embedding',
    'http://ns.adobe.com/pdf/enc#RC',
  ]) {
    const boek = await leesEpub(
      await maakEpub({ extra: { 'META-INF/encryption.xml': encryptie(algoritme) } }),
    );
    assert.equal(boek.titel, 'Proefboek');
  }
});

test('not a zip, or no package document: geen_epub', async () => {
  await weigert(leesEpub(new TextEncoder().encode('dit is geen zip')), 'geen_epub');
  await weigert(leesEpub(await maakEpub({ zonderOpf: true })), 'geen_epub');
});

test('zip limits are checked on the directory, before anything is inflated', async () => {
  const bytes = await maakEpub();
  // Six entries, a few kB unpacked: one fewer item or byte than that is over the line.
  const fout = await weigert(
    leesEpub(bytes, { ...GRENZEN, zipItems: 5, uitgepaktBytes: 1e9 }),
    'te_groot',
  );
  assert.deepEqual(fout.details, { max_items: 5 });
  const groot = await weigert(
    leesEpub(bytes, { ...GRENZEN, zipItems: 100, uitgepaktBytes: 1000 }),
    'te_groot',
  );
  assert.deepEqual(groot.details, { max_bytes: 1000 });
});

test('a directory with millions of entries stops at the item limit, not after reading them all', async () => {
  // 2 million entries of 47 bytes: 94 MB, under the upload limit. Reading the whole directory
  // first ran the heap out (review B1); stopping at item 10.001 takes milliseconds.
  const bytes = veelItems(2_000_000);
  assert.ok(bytes.byteLength < GRENZEN.uploadBytes);
  const heapVoor = process.memoryUsage().heapUsed;
  const start = performance.now();
  const fout = await weigert(leesEpub(bytes), 'te_groot');
  assert.deepEqual(fout.details, { max_items: GRENZEN.zipItems });
  assert.ok(performance.now() - start < 2_000, 'refused quickly');
  const groei = process.memoryUsage().heapUsed - heapVoor;
  assert.ok(groei < 64 * 1024 * 1024, `heap grew ${Math.round(groei / 1024 / 1024)} MB`);
});

test('one text document over its own limit is refused before it is inflated', async () => {
  // A small zip that unpacks one section just over the limit: before review B2 it went whole
  // into jsdom (300 MB took the process down).
  const alinea = `<p>${'lorem ipsum dolor sit amet '.repeat(36)}</p>\n`;
  const body = alinea.repeat(Math.ceil((GRENZEN.tekstdocumentBytes + 1) / alinea.length));
  const bytes = await maakEpub({ hoofdstukken: [{ titel: 'Groot', body }] });
  assert.ok(bytes.byteLength < 1024 * 1024, 'the upload itself is small');
  const start = performance.now();
  const fout = await weigert(leesEpub(bytes), 'te_groot');
  assert.deepEqual(fout.details, { max_bytes: GRENZEN.tekstdocumentBytes });
  assert.match(fout.bericht, /tekstbestand/);
  assert.ok(performance.now() - start < 2_000, 'refused without parsing');
  // The OPF and nav fall under the same limit.
  const klein = { ...GRENZEN, tekstdocumentBytes: 200 };
  await weigert(leesEpub(await maakEpub(), klein), 'te_groot');
});

test('the text documents together over their limit are refused before any is inflated', async () => {
  // Review R1 on LZ-2: 31 chapters just under the per-document limit were a successful import
  // after 31 s, 2.5 GB RSS and 1.2 GB on disk. Here five chapters of 13.5 MB, 67.5 MB together.
  const alinea = `<p>${'lorem ipsum dolor sit amet '.repeat(36)}</p>\n`;
  const body = alinea.repeat(Math.floor((13.5 * 1024 * 1024) / alinea.length));
  const hoofdstukken = Array.from({ length: 5 }, (_, i) => ({ titel: `Deel ${i}`, body }));
  const bytes = await maakEpub({ hoofdstukken });
  assert.ok(bytes.byteLength < 2 * 1024 * 1024, 'the upload itself is small');
  const start = performance.now();
  const fout = await weigert(leesEpub(bytes), 'te_groot');
  assert.deepEqual(fout.details, { max_bytes: GRENZEN.tekstTotaalBytes });
  assert.match(fout.bericht, /hoofdstukken van dit EPUB zijn samen/);
  assert.ok(performance.now() - start < 2_000, 'refused without parsing');
});

test('the text total counts the spine, and a book just under it still imports', async () => {
  const bytes = await maakEpub();
  const boek = await leesEpub(bytes);
  // What this fixture's spine declares; the limit exactly there passes, one byte less does not.
  const groottes = zipGroottes(bytes);
  const som = boek.secties.reduce((t, s) => t + (groottes.get(s.href) ?? 0), 0);
  assert.ok(
    boek.secties.every((s) => groottes.has(s.href)),
    'every spine item is in the directory',
  );
  await leesEpub(bytes, { ...GRENZEN, tekstTotaalBytes: som });
  await weigert(leesEpub(bytes, { ...GRENZEN, tekstTotaalBytes: som - 1 }), 'te_groot');
});

test('deep nesting in a section is refused before jsdom parses it (LZ-9)', async () => {
  // 20,000 nested divs, 0.2 MB: jsdom spent about 9 s on it before its stack overflowed.
  const diep = `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body>${'<div>'.repeat(20_000)}x${'</div>'.repeat(20_000)}</body></html>`;
  const bytes = await maakEpubMetRuweSecties([diep]);
  const start = performance.now();
  const fout = await weigert(leesEpub(bytes), 'geen_epub');
  assert.ok(
    performance.now() - start < 1_000,
    `refused in ${Math.round(performance.now() - start)} ms`,
  );
  assert.deepEqual(fout.details, { max_diepte: GRENZEN.nestingDiepte });
  assert.match(fout.bericht, /256 niveaus diep/);

  const res = await verzoek('/api/boeken', {
    methode: 'POST',
    headers: { ...alsAgent(), 'Content-Type': 'application/epub+zip' },
    body: bytes as Uint8Array<ArrayBuffer>,
  });
  assert.equal(res.status, 415);
  assert.equal((await res.json()).fout.code, 'geen_epub');
});

test('deep nesting in the package document is refused too', async () => {
  // foliate parses the OPF with the same bounded parser.
  const titel = `${'<span>'.repeat(20_000)}x${'</span>'.repeat(20_000)}`;
  const start = performance.now();
  await weigert(leesEpub(await maakEpub({ titel })), 'geen_epub');
  assert.ok(performance.now() - start < 1_000);
});

test('HTML that the parser would rebuild into millions of elements is refused quickly', async () => {
  // Not well-formed XML, so read as HTML: every <b> rebuilds all earlier ones. 90 kB of this
  // took jsdom 4 GB and 88 s.
  const herbouw = Array.from({ length: 3_000 }, (_, i) => `<div><b x="${i}"></div>`).join('');
  const bytes = await maakEpubMetRuweSecties([`<html><body>${herbouw}x</body></html>`]);
  const start = performance.now();
  await weigert(leesEpub(bytes), 'geen_epub');
  assert.ok(performance.now() - start < 1_000);
});

test('title, author, language and contents are capped', async () => {
  const lang = 'Heel lang '.repeat(200);
  const hoofdstukken = Array.from({ length: 30 }, (_, i) => ({
    titel: `${lang}${i}`,
    body: `<p>Hoofdstuk ${i}</p>`,
  }));
  const bytes = await maakEpub({ titel: lang, hoofdstukken });
  const boek = await leesEpub(bytes, { ...GRENZEN, inhoudItems: 10 });
  assert.equal(boek.titel.length, GRENZEN.titelTekens);
  assert.ok(boek.titel.endsWith('…'));
  assert.equal(boek.inhoud.length, 10);
  for (const item of boek.inhoud) assert.ok(item.titel.length <= GRENZEN.inhoudTitelTekens);
  assert.equal(boek.secties.length, 31, 'every section is still read');
});

test('an entry larger than its declared size is refused while inflating', async () => {
  const lang = `<p>${'zip-bom '.repeat(20_000)}</p>`;
  const bytes = liegOverGrootte(
    await maakEpub({ hoofdstukken: [{ titel: 'Bom', body: lang }] }),
    'OEBPS/h1.xhtml',
    100,
  );
  await weigert(leesEpub(bytes), 'te_groot');
});

test('an upload over 100 MB is refused on Content-Length without reading it', async () => {
  const res = await verzoek('/api/boeken', {
    methode: 'POST',
    headers: { ...alsAgent(), 'Content-Length': String(GRENZEN.uploadBytes + 1) },
    body: new Uint8Array(10),
  });
  assert.equal(res.status, 413);
  assert.equal((await res.json()).fout.code, 'te_groot');
});

test('entity expansion in a section does not explode, and broken XHTML is read as HTML', async () => {
  const lach = `<?xml version="1.0"?>
<!DOCTYPE html [<!ENTITY a "hahahahahahahahahaha"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">
<!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;"><!ENTITY d "&c;&c;&c;&c;&c;&c;&c;&c;&c;&c;">]>
<html xmlns="http://www.w3.org/1999/xhtml"><body><p>&d;&d;&d;&d;&d;&d;&d;&d;&d;&d;</p></body></html>`;
  const kapot = '<html><body><p>Open alinea zonder sluittag<p>Tweede</body></html>';
  const boek = await leesEpub(await maakEpubMetRuweSecties([lach, kapot]));
  const [lachTekst, kapotTekst] = [boek.secties[1]!.tekst, boek.secties[2]!.tekst];
  assert.ok(lachTekst.length < 10_000, `no entity blow-up (${lachTekst.length} characters)`);
  assert.match(kapotTekst, /Open alinea zonder sluittag/);
  assert.match(kapotTekst, /Tweede/);
});

async function maakEpubMetRuweSecties(bronnen: string[]): Promise<Uint8Array> {
  const extra: Record<string, string> = {};
  bronnen.forEach((bron, i) => (extra[`OEBPS/r${i + 1}.xhtml`] = bron));
  const { configure, TextReader, Uint8ArrayWriter, ZipWriter } = await import('@zip.js/zip.js');
  configure({ useWebWorkers: false });
  const zip = new ZipWriter(new Uint8ArrayWriter());
  await zip.add('mimetype', new TextReader('application/epub+zip'), { level: 0 });
  await zip.add(
    'META-INF/container.xml',
    new TextReader(
      '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    ),
  );
  await zip.add(
    'OEBPS/content.opf',
    new TextReader(`<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">x</dc:identifier><dc:title>Vijandig</dc:title></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
${bronnen.map((_, i) => `<item id="r${i + 1}" href="r${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest>
<spine><itemref idref="nav"/>${bronnen.map((_, i) => `<itemref idref="r${i + 1}"/>`).join('')}</spine></package>`),
  );
  await zip.add(
    'OEBPS/nav.xhtml',
    new TextReader(
      '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="r1.xhtml">r1</a></li></ol></nav></body></html>',
    ),
  );
  for (const [naam, bron] of Object.entries(extra)) await zip.add(naam, new TextReader(bron));
  return zip.close();
}
