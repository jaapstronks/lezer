// Writes the test fixture EPUB to a file, for trying the CLI by hand:
//   node scripts/maak-fixture.ts .scratch/proefboek.epub
// With --slechte-inhoud a longer book whose contents names only the title page, so an import
// starts the agent that sets one (LZ-72); it should find the five chapters.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { maakEpub, type FixtureOpties } from '../tests/helpers/epub.ts';

const TITELS = ['De aankomst', 'Een brief', 'Het huis aan de dijk', 'De buurman', 'Terug naar zee'];

const slechteInhoud = (): FixtureOpties => ({
  titel: `Proefboek zonder inhoud ${new Date().toISOString()}`,
  hoofdstukken: [
    {
      titel: 'Title Page',
      body: TITELS.map(
        (titel, i) =>
          `<p><b>${i + 1}. ${titel}</b></p>${`<p>${`In deel ${i + 1} vroeg iemand aan tafel waarom het zo was. `.repeat(10)}</p>`.repeat(10)}`,
      ).join('\n'),
    },
  ],
});

const pad = process.argv[2];
if (!pad) {
  console.error('Gebruik: node scripts/maak-fixture.ts <uit.epub> [--slechte-inhoud]');
  process.exit(1);
}
await mkdir(dirname(pad), { recursive: true });
await writeFile(pad, await maakEpub(process.argv[3] === '--slechte-inhoud' ? slechteInhoud() : {}));
console.log(pad);
