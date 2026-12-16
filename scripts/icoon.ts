// Draws the app icon (LZ-7): an open book in highlight yellow on the primary brown, as PNG
// without dependencies. `node scripts/icoon.ts` writes static/icoon-180.png and icoon-512.png.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BRUIN = [0x7a, 0x3e, 0x1d];
const PAPIER = [0xff, 0xfd, 0xf9];
const GEEL = [0xf5, 0xd7, 0x6e];

function kleur(x: number, y: number): number[] {
  // Coordinates from 0 to 1. Two pages with a fold in the middle, a yellow line on the left page.
  const binnen = y > 0.3 && y < 0.72 && x > 0.18 && x < 0.82;
  if (!binnen) return BRUIN;
  if (Math.abs(x - 0.5) < 0.012) return BRUIN;
  if (x > 0.25 && x < 0.44 && y > 0.44 && y < 0.5) return GEEL;
  return PAPIER;
}

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc = (b: Buffer) => {
  let c = -1;
  for (const x of b) c = CRC[(c ^ x) & 0xff]! ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
function blok(soort: string, data: Buffer): Buffer {
  const lengte = Buffer.alloc(4);
  lengte.writeUInt32BE(data.length);
  const inhoud = Buffer.concat([Buffer.from(soort, 'ascii'), data]);
  const som = Buffer.alloc(4);
  som.writeUInt32BE(crc(inhoud));
  return Buffer.concat([lengte, inhoud, som]);
}

function png(maat: number): Buffer {
  const kop = Buffer.alloc(13);
  kop.writeUInt32BE(maat, 0);
  kop.writeUInt32BE(maat, 4);
  kop[8] = 8; // bit depth
  kop[9] = 2; // RGB
  const rauw = Buffer.alloc(maat * (maat * 3 + 1));
  for (let y = 0; y < maat; y++) {
    const regel = y * (maat * 3 + 1);
    for (let x = 0; x < maat; x++)
      Buffer.from(kleur((x + 0.5) / maat, (y + 0.5) / maat)).copy(rauw, regel + 1 + x * 3);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    blok('IHDR', kop),
    blok('IDAT', deflateSync(rauw)),
    blok('IEND', Buffer.alloc(0)),
  ]);
}

for (const maat of [180, 512]) writeFileSync(`static/icoon-${maat}.png`, png(maat));
