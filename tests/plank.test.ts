import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import sharp from 'sharp';
import { startOmgeving } from './helpers/app.ts';
import { maakEpub } from './helpers/epub.ts';
import { importeer } from '../src/lib/server/import.ts';
import { boekBestand } from '../src/lib/server/boeken.ts';
import { db } from '../src/lib/server/db.ts';
import { ApiFout } from '../src/lib/server/http.ts';
import { isRasterOmslag, leesTegel } from '../src/lib/server/epub.ts';
import { boekgegevens, plank, wijzigTegel } from '../src/lib/server/plank.ts';
import { migreer, MIGRATIES, SCHEMA_VERSIE } from '../src/lib/server/schema.ts';
import { meldingNaSprong } from '../src/lib/plank.ts';

test('omslagsignatures moeten byte voor byte kloppen', () => {
  for (const { tekst, posities } of [
    { tekst: 'GIF87a', posities: [0, 1, 2, 3, 4, 5] },
    { tekst: 'GIF89a', posities: [0, 1, 2, 3, 4, 5] },
    { tekst: 'RIFF1234WEBP', posities: [0, 1, 2, 3, 8, 9, 10, 11] },
  ]) {
    const signature = Buffer.from(tekst);
    assert.equal(isRasterOmslag(signature), true);
    assert.equal(isRasterOmslag(signature.subarray(0, -1)), false);
    for (const positie of posities) {
      const afwijkend = Buffer.from(signature);
      afwijkend[positie]! |= 0x80;
      assert.equal(isRasterOmslag(afwijkend), false, `${tekst}, byte ${positie}`);
    }
  }
});

test('Sharp kan de vier toegestane bufferformaten lezen en blokkeert TIFF', async () => {
  const bron = sharp({ create: { width: 2, height: 2, channels: 3, background: 'red' } });
  for (const formaat of ['jpeg', 'png', 'gif', 'webp'] as const) {
    const omslag = await bron.clone().toFormat(formaat).toBuffer();
    const tegel = await leesTegel(await maakEpub({ omslag }));
    assert.ok(tegel.omslag, formaat);
    assert.equal((await sharp(tegel.omslag).metadata()).format, 'webp');
  }
  const tiff = await bron.tiff().toBuffer();
  await assert.rejects(sharp(tiff).metadata(), /unsupported image format|blocked/i);
});

test('nieuwe en bestaande boeken krijgen een verkleind omslag, een kapot omslag krijgt de teksttegel', async () => {
  const omgeving = startOmgeving();
  try {
    const omslag = await sharp({
      create: { width: 640, height: 960, channels: 3, background: 'red' },
    })
      .png()
      .toBuffer();
    const { boek } = await importeer(await maakEpub({ omslag, onderwerp: 'Nonfiction' }));
    const { boek: beschadigd } = await importeer(
      await maakEpub({ titel: 'Beschadigd omslag', omslag: Buffer.from('kapot') }),
    );
    const lees = () =>
      db().prepare('SELECT omslag FROM boeken WHERE id=?').get(boek.id)!.omslag as Uint8Array;
    const origineel = lees();
    const meta = await sharp(origineel).metadata();
    assert.equal(meta.format, 'webp');
    assert.equal(meta.width, 384);
    assert.equal(meta.height, 576);
    db().prepare('UPDATE boeken SET genre=NULL, omslag=NULL, omslag_verwerkt=0').run();
    // Opening a legacy book backfills that book before presenting its edit controls.
    assert.deepEqual(
      { ...(await boekgegevens(boek.id)) },
      { genre: 'non-fictie', status: 'ongelezen', sprongmelding: 'vanzelf' },
    );
    assert.equal(
      db().prepare('SELECT omslag_verwerkt FROM boeken WHERE id=?').get(beschadigd.id)
        ?.omslag_verwerkt,
      0,
    );
    const boeken = await plank('mac');
    assert.equal(boeken.find((b) => b.id === boek.id)?.genre, 'non-fictie');
    assert.deepEqual(lees(), origineel);
    assert.equal(boeken.find((b) => b.id !== boek.id)?.omslag, 0);
    wijzigTegel(boek.id, { genre: 'fictie' });
    assert.equal((await plank('iphone')).find((b) => b.id === boek.id)?.genre, 'fictie');
  } finally {
    omgeving.stop();
  }
});

test('een onleesbare oudere EPUB krijgt een teksttegel die de volgende plankaanvraag hergebruikt', async () => {
  const omgeving = startOmgeving();
  try {
    const omslag = await sharp({
      create: { width: 2, height: 2, channels: 3, background: 'red' },
    })
      .png()
      .toBuffer();
    const bytes = await maakEpub({ omslag, onderwerp: 'Nonfiction' });
    const { boek } = await importeer(bytes);
    const { pad: bestand } = boekBestand(boek.id);
    db()
      .prepare("UPDATE boeken SET genre='fictie', omslag=NULL, omslag_verwerkt=0 WHERE id=?")
      .run(boek.id);
    writeFileSync(bestand, 'onleesbare EPUB');
    const eerste = await plank('mac');
    assert.equal(eerste[0]?.omslag, 0);
    assert.equal(eerste[0]?.genre, 'fictie');
    assert.equal(db().prepare('SELECT omslag_verwerkt FROM boeken').get()?.omslag_verwerkt, 1);

    // The restored EPUB would produce a cover if the second request parsed it again.
    writeFileSync(bestand, bytes);
    assert.deepEqual(await plank('mac'), eerste);
  } finally {
    omgeving.stop();
  }
});

test('de plank sorteert op de nieuwste leespositie op alle apparaten, daarna op titel', async () => {
  const omgeving = startOmgeving();
  try {
    const boeken = new Map<string, string>();
    for (const titel of ['A', 'B', 'C', 'D']) {
      const { boek } = await importeer(await maakEpub({ titel }));
      boeken.set(titel, boek.id);
    }
    const apparaat = db().prepare(
      'INSERT INTO apparaten (id, naam, geheim_hash, gekoppeld_op) VALUES (?, ?, ?, ?)',
    );
    for (const id of ['mac', 'iphone']) apparaat.run(id, id, id, '2026-12-01T10:00:00Z');
    const positie = db().prepare(
      'INSERT INTO posities (boek_id, apparaat_id, cfi, fractie, bijgewerkt_op, seq) VALUES (?, ?, ?, ?, ?, ?)',
    );
    positie.run(boeken.get('A')!, 'mac', 'epubcfi(/6/4!/4)', 0.1, '2026-12-01T10:00:00Z', 1);
    positie.run(boeken.get('D')!, 'iphone', 'epubcfi(/6/4!/4)', 0.2, '2026-12-01T10:00:00.500Z', 2);
    const plankOpMac = await plank('mac');
    assert.deepEqual(
      plankOpMac.map(({ titel }) => titel),
      ['D', 'A', 'B', 'C'],
    );
    assert.deepEqual(
      plankOpMac.map(({ fractie }) => fractie),
      [null, 0.1, null, null],
    );
  } finally {
    omgeving.stop();
  }
});

test('de weg terug na een sprong staat vanzelf uit bij een gelezen boek, een eigen keuze wint (LZ-63)', () => {
  assert.equal(meldingNaSprong({ status: 'ongelezen', sprongmelding: 'vanzelf' }), true);
  assert.equal(meldingNaSprong({ status: 'bezig', sprongmelding: 'vanzelf' }), true);
  assert.equal(meldingNaSprong({ status: 'gelezen', sprongmelding: 'vanzelf' }), false);
  // Page data cached offline before LZ-63 has no choice: that follows the status too.
  const oud = (status: 'bezig' | 'gelezen') =>
    ({ status }) as unknown as Parameters<typeof meldingNaSprong>[0];
  assert.equal(meldingNaSprong(oud('bezig')), true);
  assert.equal(meldingNaSprong(oud('gelezen')), false);
  for (const status of ['ongelezen', 'bezig', 'gelezen'] as const) {
    assert.equal(meldingNaSprong({ status, sprongmelding: 'aan' }), true, status);
    assert.equal(meldingNaSprong({ status, sprongmelding: 'uit' }), false, status);
  }
});

test('sprongmelding per boek: opgeslagen op de server, los van de status, vanzelf maakt hem leeg', async () => {
  const omgeving = startOmgeving();
  try {
    const { boek } = await importeer(await maakEpub({}));
    const kolom = () =>
      db().prepare('SELECT sprongmelding, seq FROM boeken WHERE id=?').get(boek.id) as {
        sprongmelding: string | null;
        seq: number;
      };
    assert.equal((await boekgegevens(boek.id)).sprongmelding, 'vanzelf');
    const voor = kolom().seq;
    wijzigTegel(boek.id, { sprongmelding: 'uit' });
    assert.equal((await boekgegevens(boek.id)).sprongmelding, 'uit');
    assert.ok(kolom().seq > voor);
    // The status changing does not undo Jaap's own choice.
    wijzigTegel(boek.id, { status: 'gelezen' });
    wijzigTegel(boek.id, { sprongmelding: 'aan' });
    wijzigTegel(boek.id, { status: 'ongelezen' });
    assert.deepEqual(
      { ...(await boekgegevens(boek.id)) },
      { genre: 'onbekend', status: 'ongelezen', sprongmelding: 'aan' },
    );
    wijzigTegel(boek.id, { sprongmelding: 'vanzelf' });
    assert.equal(kolom().sprongmelding, null);
    assert.equal((await boekgegevens(boek.id)).sprongmelding, 'vanzelf');
    for (const invoer of [
      { sprongmelding: 'misschien' },
      { sprongmelding: null },
      { sprongmelding: true },
      { sprongmelding: 'uit', status: 'gelezen' },
    ])
      assert.throws(
        () => wijzigTegel(boek.id, invoer),
        (e) => e instanceof ApiFout && e.code === 'ongeldig',
        JSON.stringify(invoer),
      );
    assert.equal(kolom().sprongmelding, null);
    // The library does not carry it: only the reader needs it.
    assert.equal('sprongmelding' in (await plank('mac'))[0]!, false);
  } finally {
    omgeving.stop();
  }
});

test('migratie 10 voegt alleen toe: een boek uit versie 9 houdt zijn rij en volgt vanzelf', () => {
  const map = mkdtempSync(join(tmpdir(), 'lezer-migratie-'));
  try {
    const d = new DatabaseSync(join(map, 'lezer.sqlite'));
    for (const sql of MIGRATIES.slice(0, 9)) d.exec(sql);
    d.exec('PRAGMA user_version = 9');
    d.exec(`INSERT INTO boeken (id, sha256, titel, auteur, taal, bytes, secties, inhoud,
      geimporteerd_op, bijgewerkt_op, verwijderd_op, seq, genre, leesstatus)
      VALUES ('b', 's', 'T', '', '', 1, 1, '[]', 't', 't', NULL, 1, 'fictie', 'gelezen')`);
    const voor = d.prepare('SELECT * FROM boeken').get() as Record<string, unknown>;
    migreer(d);
    const versie = d.prepare('PRAGMA user_version').get() as { user_version: number };
    assert.equal(Number(versie.user_version), SCHEMA_VERSIE);
    const na = d.prepare('SELECT * FROM boeken').get() as Record<string, unknown>;
    assert.deepEqual({ ...na }, { ...voor, sprongmelding: null, eigen_inhoud: null });
    assert.throws(() => d.exec("UPDATE boeken SET sprongmelding = 'soms'"), /CHECK/);
    d.close();
  } finally {
    rmSync(map, { recursive: true, force: true });
  }
});
