// Global setup of the browser tests: three books in the library (an ordinary one, a boobytrap and
// one with footnotes), this browser paired as a device, and a second device with a position
// further on.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { maakEpub } from '../tests/helpers/epub.ts';
import { E2E, type E2eBoeken } from './omgeving.ts';

const alinea = (n: number) =>
  `<p>Alinea ${n}. Wie leest, schuift steeds een stukje op in de tekst, en de tekst schuift mee met wie leest. Een zin die eerst vanzelf sprak, vraagt bij de tweede lezing om een pauze, een streep, een noot in de kantlijn.</p>`;

const GEWOON = [
  {
    titel: 'Eerste hoofdstuk',
    body: `<h1>Eerste hoofdstuk</h1>
<p>Het zijn is het zijn van een zijnde, zegt de eerste zin, en het zijn van een zijnde is niet zelf een zijnde.</p>
${Array.from({ length: 30 }, (_, i) => alinea(i + 1)).join('\n')}`,
  },
  {
    titel: 'Tweede hoofdstuk',
    body: `<h1>Tweede hoofdstuk</h1>
<p>Een markering zonder noot is een vraag die nog niet gesteld is.</p>
${Array.from({ length: 30 }, (_, i) => alinea(i + 31)).join('\n')}
<p>Zoekanker op een regel met allerlei gewone woorden voor het slotwoord.</p>`,
  },
];

// Every way an EPUB could try to run script in the reader. CSP must stop all of them.
const BOOBYTRAP = [
  {
    titel: 'Valstrik',
    body: `<h1>Valstrik</h1>
<p>Dit boek probeert code te draaien. In de lezer mag niets daarvan werken.</p>
<script>parent.document.title = 'geraakt'; top.__geraakt = 'script';</script>
<p><img src="bestaat-niet.png" alt="kapot" onerror="parent.document.title = 'geraakt'; top.__geraakt = 'onerror'" /></p>
<p><a id="valstrik" href="javascript:parent.document.title = 'geraakt'; top.__geraakt = 'link'; void 0">Klik hier</a></p>
<p><a id="uitgang" href="${E2E.origin}/health">Een link naar buiten</a></p>`,
  },
];

// Footnotes (LZ-24): an EPUB3 noteref to an <aside> footnote, a classic superscript link to a
// numbered paragraph, an ordinary link inside the book, and both kinds of reference to an id that
// is not there. The notes sit in their own chapter, so following one leaves the page.
const NOTEN = [
  {
    titel: 'Met noten',
    body: `<h1>Met noten</h1>
<p>Een zin met een voetnoot<a id="ref1" epub:type="noteref" href="h2.xhtml#noot1">1</a> en een zin met een klassieke noot<sup><a id="ref2" href="h2.xhtml#noot2">2</a></sup>.</p>
<p>Een gewone link <a id="gewoon" href="h2.xhtml">naar de noten</a> blijft een sprong.</p>
<p>Kapotte noten<a id="ref3" epub:type="noteref" href="h2.xhtml#weg">3</a> worden een sprong<sup><a id="ref4" href="h2.xhtml#ook-weg">4</a></sup>.</p>
${Array.from({ length: 6 }, (_, i) => alinea(i + 1)).join('\n')}`,
  },
  {
    titel: 'Noten',
    body: `<h1>Noten</h1>
${Array.from({ length: 12 }, (_, i) => alinea(i + 101)).join('\n')}
<aside epub:type="footnote" id="noot1"><p>De eerste noot, met <a href="h1.xhtml#ref1" epub:type="backlink">↩</a>, <a href="https://example.org/">een site</a> en <a href="h1.xhtml#gewoon">een link in het boek</a>.</p></aside>
<p id="noot2"><a href="h1.xhtml#ref2">2</a> De klassieke noot.</p>`,
  },
];

async function api(pad: string, init: RequestInit & { agent?: boolean } = {}) {
  const headers = new Headers(init.headers);
  if (init.agent) headers.set('Authorization', `Bearer ${E2E.agentToken}`);
  const res = await fetch(`${E2E.origin}${pad}`, { ...init, headers });
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${pad}: ${res.status} ${await res.text()}`);
  return res;
}

async function importeer(titel: string, hoofdstukken: { titel: string; body: string }[]) {
  const epub = await maakEpub({ titel, hoofdstukken });
  const res = await api('/api/boeken', {
    method: 'POST',
    agent: true,
    headers: { 'Content-Type': 'application/epub+zip' },
    body: new Blob([epub as Uint8Array<ArrayBuffer>]),
  });
  return ((await res.json()) as { boek: { id: string } }).boek.id;
}

async function koppel(naam: string): Promise<string> {
  const res = await api('/api/koppel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: E2E.origin },
    body: JSON.stringify({ token: E2E.koppelToken, naam }),
  });
  const cookie = res.headers.get('set-cookie') ?? '';
  const geheim = /lezer_apparaat=([^;]+)/.exec(cookie)?.[1];
  if (!geheim) throw new Error('no device cookie');
  return geheim;
}

export default async function opzet() {
  const gewoon = await importeer('Gewoon boek', GEWOON);
  const boobytrap = await importeer('Valstrik', BOOBYTRAP);
  const noten = await importeer('Met noten', NOTEN);

  // An agent's mark with a note, in chapter 2: drawn in the reader, and a real CFI for the
  // other device's position.
  const markering = await api('/api/annotaties', {
    method: 'POST',
    agent: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      boek: gewoon,
      citaat: { exact: 'Een markering zonder noot is een vraag die nog niet gesteld is.' },
      noot: 'Een noot van de agent.',
      kleur: 'blauw',
    }),
  });
  if (markering.status !== 201) throw new Error(`markeer: ${markering.status}`);

  const geheim = await koppel('Proefbrowser');
  const anderApparaat = await koppel('Telefoon');

  mkdirSync(dirname(E2E.sessie), { recursive: true });
  writeFileSync(
    E2E.sessie,
    JSON.stringify({
      cookies: [
        {
          name: 'lezer_apparaat',
          value: geheim,
          domain: '127.0.0.1',
          path: '/',
          expires: -1,
          httpOnly: true,
          secure: false,
          sameSite: 'Strict',
        },
      ],
      origins: [],
    }),
  );
  const boeken: E2eBoeken = { gewoon, boobytrap, noten, anderApparaat };
  writeFileSync(E2E.boeken, JSON.stringify(boeken));
}
