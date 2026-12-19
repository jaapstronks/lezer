import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { beschikbaarheid, leesModellen, vergeetConfig } from '../src/lib/server/config.ts';
import { db } from '../src/lib/server/db.ts';
import { importeer } from '../src/lib/server/import.ts';
import { verwijderBoek } from '../src/lib/server/boeken.ts';
import {
  controleerZoeker,
  zetZoekerOpties,
  zoekerOptiesUitOmgeving,
} from '../src/lib/server/opzoeken/zoeker.ts';
import {
  controleerVraagClaude,
  optiesUitOmgeving,
  startWerker,
  stopWerker,
  werkerKlaar,
} from '../src/lib/server/vraag/werker.ts';
import { pakVolgende, taak } from '../src/lib/server/vraag/taken.ts';
import { pakInhoudtaak } from '../src/lib/server/inhoudtaak/taken.ts';
import { geheugenOpslag, naarSpiegel } from '../src/lib/offline/spiegel.ts';
import { speelAf, type Doe } from '../src/lib/offline/wachtrij.ts';
import { koppelApparaat, startBrug, startOmgeving, verzoek } from './helpers/app.ts';
import { maakEpub } from './helpers/epub.ts';

test('model configuration is explicit, whitespace means off and invalid values are not disclosed', () => {
  assert.deepEqual(leesModellen({}), {
    vraag: '',
    opzoeken: '',
    inhoud: '',
    vraagKeuzes: [],
    opzoekKeuzes: [],
  });
  assert.deepEqual(
    leesModellen({
      LEZER_VRAAG_MODEL: '  ',
      LEZER_OPZOEK_MODEL: ' sonnet ',
      LEZER_INHOUD_MODEL: 'claude-haiku-4-5',
    }),
    {
      vraag: '',
      opzoeken: 'sonnet',
      inhoud: 'claude-haiku-4-5',
      vraagKeuzes: [],
      opzoekKeuzes: ['standaard'],
    },
  );
  assert.throws(
    () => leesModellen({ LEZER_VRAAG_MODEL: 'sensitive-invalid-value' }),
    (e: Error) =>
      e.message === 'LEZER_VRAAG_MODEL must name an explicit Claude or supported Codex model',
  );
});

test('configured model lists are explicit and a Codex default needs no Claude default', () => {
  const claude = leesModellen({
    LEZER_VRAAG_MODEL: 'opus',
    LEZER_VRAAG_MODELLEN: 'fable,opus',
    LEZER_OPZOEK_MODEL: 'sonnet',
    LEZER_OPZOEK_MODELLEN: 'haiku,sonnet',
    LEZER_INHOUD_MODEL: 'opus',
  });
  assert.deepEqual(claude.vraagKeuzes, ['standaard', 'fable', 'opus']);
  assert.deepEqual(claude.opzoekKeuzes, ['standaard', 'haiku', 'sonnet']);
  const codex = leesModellen({ LEZER_VRAAG_MODEL: 'sol', LEZER_VRAAG_MODELLEN: 'astra, sol' });
  assert.equal(codex.vraag, 'sol');
  assert.deepEqual(codex.vraagKeuzes, ['standaard', 'astra', 'sol']);
  assert.deepEqual(codex.opzoekKeuzes, []);
  assert.equal(codex.inhoud, '');
  const beide = leesModellen({
    LEZER_VRAAG_MODEL: 'astra',
    LEZER_VRAAG_MODELLEN: 'sol,fable,opus,astra',
  });
  assert.deepEqual(beide.vraagKeuzes, ['standaard', 'astra', 'fable', 'opus', 'sol']);
  assert.deepEqual(leesModellen({ LEZER_VRAAG_MODEL: 'opus' }).vraagKeuzes, ['standaard']);
  for (const env of [
    { LEZER_OPZOEK_MODEL: 'sol' },
    { LEZER_INHOUD_MODEL: 'astra' },
    { LEZER_VRAAG_MODELLEN: 'unverified' },
    { LEZER_OPZOEK_MODELLEN: 'astra' },
    { LEZER_VRAAG_MODELLEN: 'standaard' },
  ])
    assert.throws(() => leesModellen(env));
});

const slecht = (titel: string) =>
  maakEpub({
    titel,
    hoofdstukken: [
      {
        titel: 'Title Page',
        body: '<p>Hoofdstuk 1</p><p>' + 'Een zelfgeschreven zin. '.repeat(1100) + '</p>',
      },
    ],
  });

for (const [naam, modellen] of [
  ['uit', {}],
  ['vraag', { vraag: 'opus' }],
  ['opzoeken', { opzoeken: 'haiku' }],
  ['inhoud', { inhoud: 'sonnet' }],
  ['alles', { vraag: 'opus', opzoeken: 'haiku', inhoud: 'sonnet' }],
] as const) {
  test(`AI ${naam}: only configured functions launch a model, including startup probes`, async () => {
    const omgeving = startOmgeving(modellen);
    const thuis = mkdtempSync(join(tmpdir(), 'lezer-ai-'));
    const brug = await startBrug();
    const env = {
      ...process.env,
      HOME: thuis,
      LEZER_CLAUDE_BIN: resolve('tests/helpers/nep-claude.mjs'),
      LEZER_CODEX_BIN: resolve('tests/helpers/nep-codex.mjs'),
      LEZER_INTERNE_URL: brug.url,
      LEZER_NOTIFY_BIN: '',
    };
    const werker = optiesUitOmgeving(env);
    const zoeker = zoekerOptiesUitOmgeving(env);
    zetZoekerOpties(zoeker);
    const aan = beschikbaarheid();
    try {
      const apparaat = await koppelApparaat();
      const doe: Doe = async ({ methode, pad, json }) => {
        const res = await verzoek(pad, {
          methode,
          headers: { Authorization: `Bearer ${apparaat}`, 'Content-Type': 'application/json' },
          ...(json === undefined ? {} : { body: JSON.stringify(json) }),
        });
        return { status: res.status, data: await res.json() };
      };
      assert.deepEqual((await doe({ methode: 'GET', pad: '/api/ai' })).data, aan);
      await Promise.all([
        controleerVraagClaude(werker),
        controleerVraagClaude(werker, werker.inhoudModel, 'inhoud'),
        controleerZoeker(zoeker),
      ]);
      startWerker(werker);
      const bytes = await slecht('Proefboek');
      const boek = (await importeer(bytes)).boek.id;
      const maak = await doe({
        methode: 'POST',
        pad: '/api/annotaties',
        json: { boek, citaat: { exact: 'Hoofdstuk 1' }, noot: 'Bestaande noot' },
      });
      assert.equal(maak.status, 201);
      const annotatie = (maak.data as { annotatie: { id: string } }).annotatie.id;

      // A stale offline client sends a question, then another ordinary note.
      const opslag = geheugenOpslag();
      await opslag.bewaar({
        annotaties: [naarSpiegel((maak.data as { annotatie: unknown }).annotatie).annotatie],
      });
      const id = crypto.randomUUID();
      const klok = new Date().toISOString();
      await opslag.zetInRij({
        soort: 'bericht',
        id,
        annotatie_id: annotatie,
        vraag: true,
        tekst: 'Wat betekent dit?',
        bijgewerkt_op: klok,
      });
      await opslag.zetInRij({
        soort: 'bericht',
        id: crypto.randomUUID(),
        annotatie_id: annotatie,
        tekst: 'Eigen gedachte',
        bijgewerkt_op: klok,
      });
      const stand = await speelAf(opslag, doe);
      assert.equal(stand.afgespeeld, 2);
      assert.equal((await opslag.rij()).length, 0);
      assert.equal(
        (await opslag.spiegelVan(boek)).berichten.find((b) => b.id === id)?.soort,
        aan.vraag ? 'vraag' : 'reactie',
      );
      assert.equal(!!taak(id), aan.vraag);

      const lookup = await doe({
        methode: 'POST',
        pad: '/api/opzoeken',
        json: { boek, sectie: 1, selectie: 'Hoofdstuk' },
      });
      assert.equal(lookup.status, aan.opzoeken ? 200 : 403);
      for (const [pad, actief] of [
        ['vraagmodel', aan.vraag],
        ['opzoekmodel', aan.opzoeken],
      ] as const) {
        const url = '/api/instellingen/' + pad;
        assert.equal((await doe({ methode: 'GET', pad: url })).status, actief ? 200 : 403);
        assert.equal(
          (await doe({ methode: 'PUT', pad: url, json: { model: 'standaard' } })).status,
          actief ? 200 : 403,
        );
      }

      await werkerKlaar();
      assert.equal(taak(id)?.status, aan.vraag ? 'klaar' : undefined);
      assert.equal(existsSync(join(thuis, 'verslag.jsonl')), aan.vraag);
      assert.equal(existsSync(join(thuis, 'opzoek-verslag.jsonl')), aan.opzoeken);
      assert.equal(existsSync(join(thuis, 'inhoud-verslag.jsonl')), aan.inhoud);
      const count = () =>
        (db().prepare('SELECT count(*) AS n FROM inhoudtaken').get() as { n: number }).n;
      assert.equal(count(), aan.inhoud ? 1 : 0);
      if (!aan.inhoud) {
        verwijderBoek(boek);
        assert.equal((await importeer(bytes)).boek.id, boek);
        assert.equal(count(), 0);
      }
      if (naam === 'uit') assert.equal(existsSync(join(thuis, 'aanroepen.jsonl')), false);
      else {
        const aanroepen = readFileSync(join(thuis, 'aanroepen.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .map((regel) => JSON.parse(regel) as string[]);
        const taakAanroepen = aanroepen.filter((args) => args.includes('-p'));
        for (const args of taakAanroepen) {
          const tools = args[args.indexOf('--allowedTools') + 1] ?? '';
          if (args.includes('--mcp-config'))
            assert.ok(tools.includes('zet_inhoud') ? aan.inhoud : aan.vraag);
          else assert.ok(aan.opzoeken);
        }
      }
    } finally {
      await stopWerker();
      zetZoekerOpties(null);
      await brug.stop();
      omgeving.stop();
      rmSync(thuis, { recursive: true, force: true });
    }
  });
}

test('disabling on restart closes old running and waiting tasks; enabling does not resume them', async () => {
  const omgeving = startOmgeving();
  const thuis = mkdtempSync(join(tmpdir(), 'lezer-ai-restart-'));
  const brug = await startBrug();
  const env = {
    ...process.env,
    HOME: thuis,
    LEZER_CLAUDE_BIN: resolve('tests/helpers/nep-claude.mjs'),
    LEZER_INTERNE_URL: brug.url,
    LEZER_NOTIFY_BIN: '',
    LEZER_CODEX_BIN: resolve('tests/helpers/nep-codex.mjs'),
    LEZER_VRAAG_MODEL: 'opus',
    LEZER_OPZOEK_MODEL: 'sonnet',
    LEZER_INHOUD_MODEL: 'opus',
  };
  try {
    const apparaat = await koppelApparaat();
    const post = (pad: string, json: unknown) =>
      verzoek(pad, {
        methode: 'POST',
        headers: { Authorization: `Bearer ${apparaat}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(json),
      });
    const boek = (await importeer(await slecht('Oud boek'))).boek.id;
    await importeer(await slecht('Ander oud boek'));
    const mark = (
      await (
        await post('/api/annotaties', { boek, citaat: { exact: 'Hoofdstuk 1' }, noot: 'Oude noot' })
      ).json()
    ).annotatie.id;
    const vraag1 = (
      await (
        await post(`/api/annotaties/${mark}/berichten`, { soort: 'vraag', tekst: 'Eerste vraag' })
      ).json()
    ).bericht.id;
    const vraag2 = (
      await (
        await post(`/api/annotaties/${mark}/berichten`, { soort: 'vraag', tekst: 'Tweede vraag' })
      ).json()
    ).bericht.id;
    const vraag3 = (
      await (
        await post(`/api/annotaties/${mark}/berichten`, { soort: 'vraag', tekst: 'Derde vraag' })
      ).json()
    ).bericht.id;
    const lopend = pakVolgende()!;
    assert.equal(lopend.taak.id, vraag1);
    // An answer already written by a running agent survives shutdown and closes its task.
    const antwoord = await verzoek(`/api/annotaties/${mark}/berichten`, {
      methode: 'POST',
      headers: { Authorization: `Bearer ${lopend.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ soort: 'antwoord', tekst: 'Eerder antwoord' }),
    });
    assert.equal(antwoord.status, 201);
    assert.equal(pakVolgende()?.taak.id, vraag2);
    assert.ok(pakInhoudtaak());
    db().prepare("UPDATE vraaginstelling SET model = 'sol' WHERE id = 1").run();
    db().prepare("UPDATE opzoekinstelling SET model = 'haiku' WHERE id = 1").run();
    // Simulate a restart with persisted model preferences and tasks in both queues.
    for (const key of ['LEZER_VRAAG_MODEL', 'LEZER_OPZOEK_MODEL', 'LEZER_INHOUD_MODEL'])
      process.env[key] = '';
    vergeetConfig();
    startWerker({ ...optiesUitOmgeving(env), model: '', inhoudModel: '' });
    await werkerKlaar();
    await stopWerker();
    assert.equal(taak(vraag1)?.status, 'klaar');
    assert.equal(taak(vraag2)?.reden, 'uitgeschakeld');
    assert.equal(taak(vraag3)?.reden, 'uitgeschakeld');
    for (const id of [vraag1, vraag2, vraag3]) {
      assert.equal((await post(`/api/vraagtaken/${id}/opnieuw`, {})).status, 403);
    }
    assert.equal(
      (
        db()
          .prepare(
            "SELECT count(*) AS n FROM inhoudtaken WHERE status = 'fout' AND reden = 'uitgeschakeld' AND token_hash IS NULL",
          )
          .get() as { n: number }
      ).n,
      2,
    );
    process.env.LEZER_VRAAG_MODEL = env.LEZER_VRAAG_MODEL;
    process.env.LEZER_OPZOEK_MODEL = env.LEZER_OPZOEK_MODEL;
    process.env.LEZER_INHOUD_MODEL = env.LEZER_INHOUD_MODEL;
    vergeetConfig();
    startWerker(optiesUitOmgeving(env));
    await werkerKlaar();
    assert.equal(existsSync(join(thuis, 'aanroepen.jsonl')), false);
    const draad = await verzoek(`/api/boeken/${boek}/annotaties`, {
      headers: { Authorization: `Bearer ${apparaat}` },
    });
    const a = (await draad.json()).annotaties.find((a: { id: string }) => a.id === mark);
    assert.equal(a.noot, 'Oude noot');
    assert.equal(a.berichten.filter((b: { soort: string }) => b.soort === 'vraag').length, 3);
    assert.equal(a.berichten.filter((b: { soort: string }) => b.soort === 'fout').length, 2);
    assert.equal(
      a.berichten.find((b: { soort: string }) => b.soort === 'antwoord').tekst,
      'Eerder antwoord',
    );
  } finally {
    await stopWerker();
    await brug.stop();
    omgeving.stop();
    rmSync(thuis, { recursive: true, force: true });
  }
});
