// LZ-6: a question at a mark starts an agent. The task holder (its token reads its own book and
// answers in its own thread, at most three times, and stops working once the task closes), and
// the worker with a fake `claude` (tests/helpers/nep-claude.mjs) run as a real process against
// the in-process app: an answer, no answer, a crash, a binary that is missing, a time-out (also
// one that ignores SIGTERM), too many answers, an agent that tries to leave its book, a restart
// in the middle, "Opnieuw vragen", and the push.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { vergeetConfig } from '../src/lib/server/config.ts';
import { db } from '../src/lib/server/db.ts';
import { importeer } from '../src/lib/server/import.ts';
import { herstel, omgevingVan, pakVolgende, sluit, taak } from '../src/lib/server/vraag/taken.ts';
import {
  claudeArgumenten,
  optiesUitOmgeving,
  startWerker,
  stopWerker,
  werkerKlaar,
  type WerkerOpties,
} from '../src/lib/server/vraag/werker.ts';
import { TAAK_TOOLS } from '../src/lib/tools.ts';
import {
  AGENT_TOKEN,
  alsAgent,
  koppelApparaat,
  startBrug,
  startOmgeving,
  verzoek,
} from './helpers/app.ts';
import { maakEpub } from './helpers/epub.ts';

let omgeving: ReturnType<typeof startOmgeving>;
let brug: Awaited<ReturnType<typeof startBrug>>;
let thuis: string;
let apparaat: string;
let boek: string;
let anderBoek: string;
let andereAnnotatie: string;

const PUBLIEK = 'https://lezer.test';
const alsApparaat = (): Record<string, string> => ({ Authorization: `Bearer ${apparaat}` });
const alsTaak = (token: string): Record<string, string> => ({
  Authorization: `Bearer ${token}`,
  'X-Lezer-Agent': 'vraag',
});
const json = { 'Content-Type': 'application/json' };

async function markeer(boekId: string, exact: string): Promise<string> {
  const res = await verzoek('/api/annotaties', {
    methode: 'POST',
    headers: { ...alsApparaat(), ...json },
    body: JSON.stringify({ boek: boekId, citaat: { exact } }),
  });
  assert.equal(res.status, 201);
  return (await res.json()).annotatie.id;
}

async function plaats(annotatie: string, body: Record<string, unknown>, headers = alsApparaat()) {
  return verzoek(`/api/annotaties/${annotatie}/berichten`, {
    methode: 'POST',
    headers: { ...headers, ...json },
    body: JSON.stringify(body),
  });
}

/** A new mark with a question; returns the mark and the question (= task) id. */
async function vraagBij(exact: string, tekst: string) {
  const annotatie = await markeer(boek, exact);
  const res = await plaats(annotatie, { soort: 'vraag', tekst });
  assert.equal(res.status, 201);
  return { annotatie, vraag: (await res.json()).bericht.id as string };
}

async function draad(annotatie: string) {
  const res = await verzoek(`/api/boeken/${boek}/annotaties`, { headers: alsAgent() });
  const a = (await res.json()).annotaties.find((x: { id: string }) => x.id === annotatie);
  return (a?.berichten ?? []) as {
    id: string;
    soort: string;
    auteur: string;
    tekst: string;
    vraag_id: string | null;
  }[];
}

const verslagen = (): any[] => {
  const pad = join(thuis, 'verslag.jsonl');
  if (!existsSync(pad)) return [];
  return readFileSync(pad, 'utf8')
    .trim()
    .split('\n')
    .map((r) => JSON.parse(r));
};
const verslagVan = (vraag: string) => verslagen().findLast((v) => v.vraag === vraag);

async function meldingen(aantal: number): Promise<string[][]> {
  const pad = join(thuis, 'notify.jsonl');
  for (let i = 0; i < 100; i++) {
    if (existsSync(pad)) {
      const regels = readFileSync(pad, 'utf8').trim().split('\n');
      if (regels.length >= aantal) return regels.map((r) => JSON.parse(r));
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('geen melding');
}

function opties(extra: Partial<WerkerOpties> = {}): WerkerOpties {
  return {
    claude: resolve('tests/helpers/nep-claude.mjs'),
    codex: 'codex',
    model: 'opus',
    vraagKeuzes: ['standaard', 'astra', 'fable', 'opus', 'sol'],
    inhoudModel: 'opus',
    node: process.execPath,
    cli: resolve('src/cli.ts'),
    interneUrl: brug.url,
    publiekeUrl: PUBLIEK,
    notify: resolve('tests/helpers/nep-notify.mjs'),
    map: join(thuis, 'vraag'),
    env: { PATH: process.env.PATH!, HOME: thuis },
    tijdMs: 30_000,
    inhoudTijdMs: 30_000,
    nadoodMs: 300,
    ...extra,
  };
}

/** Runs the worker with these options until it has nothing left to do. */
async function metWerker(o: WerkerOpties, werk: () => Promise<void>): Promise<void> {
  startWerker(o);
  try {
    await werk();
    await werkerKlaar();
  } finally {
    await stopWerker();
  }
}

before(async () => {
  omgeving = startOmgeving();
  ({
    boek: { id: boek },
  } = await importeer(await maakEpub({ titel: 'Vraagboek' })));
  ({
    boek: { id: anderBoek },
  } = await importeer(await maakEpub({ titel: 'Ander boek' })));
  apparaat = await koppelApparaat();
  brug = await startBrug();
  thuis = mkdtempSync(join(tmpdir(), 'lezer-vraag-'));
  andereAnnotatie = await markeer(anderBoek, 'een geval van grenzen');
  writeFileSync(join(thuis, 'doel.json'), JSON.stringify({ boek, anderBoek, andereAnnotatie }));
});
after(async () => {
  await stopWerker();
  await brug.stop();
  rmSync(thuis, { recursive: true, force: true });
  omgeving.stop();
});

test('only paired devices can read and change the default question model', async (t) => {
  const pad = '/api/instellingen/vraagmodel';
  const via = (model: unknown, headers = alsApparaat()) =>
    verzoek(pad, {
      methode: 'PUT',
      headers: { ...headers, ...json },
      body: JSON.stringify({ model }),
    });

  assert.equal((await verzoek(pad)).status, 401);
  assert.equal((await verzoek(pad, { headers: alsAgent() })).status, 403);
  assert.equal((await via('sol', alsAgent())).status, 403);
  assert.equal((await via('arbitrary-model')).status, 400);
  const oud = process.env.LEZER_VRAAG_MODEL;
  t.after(() => {
    if (oud === undefined) delete process.env.LEZER_VRAAG_MODEL;
    else process.env.LEZER_VRAAG_MODEL = oud;
  });
  process.env.LEZER_VRAAG_MODEL = 'opus';
  assert.deepEqual(await (await verzoek(pad, { headers: alsApparaat() })).json(), {
    model: 'standaard',
    standaard: 'Opus',
    modellen: ['standaard', 'astra', 'fable', 'opus', 'sol'],
  });
  assert.deepEqual(await (await via('sol')).json(), {
    model: 'sol',
    standaard: 'Opus',
    modellen: ['standaard', 'astra', 'fable', 'opus', 'sol'],
  });
  assert.deepEqual(await (await via('standaard')).json(), {
    model: 'standaard',
    standaard: 'Opus',
    modellen: ['standaard', 'astra', 'fable', 'opus', 'sol'],
  });
});

test('a question snapshots its model in the same transaction; no worker, so it waits', async () => {
  const { vraag } = await vraagBij('in-de-wereld-zijn', 'Wat is in-de-wereld-zijn?');
  const t = taak(vraag)!;
  assert.equal(t.status, 'wachtend');
  assert.equal(t.boek_id, boek);
  assert.equal(t.model, 'standaard');
  // A reaction starts nothing, and neither does the same question sent again.
  const { annotatie } = await vraagBij('gedeeld met anderen', 'Hoezo gedeeld?');
  await plaats(annotatie, { tekst: 'Mooi.' });
  const telling = () =>
    (db().prepare('SELECT COUNT(*) AS n FROM vraagtaken').get() as { n: number }).n;
  const voor = telling();
  const id = '6f0c2a43-6a51-4c55-9d0a-6a1e1f6c0a10';
  const stelIn = (model: string) =>
    verzoek('/api/instellingen/vraagmodel', {
      methode: 'PUT',
      headers: { ...alsApparaat(), ...json },
      body: JSON.stringify({ model }),
    });
  assert.equal((await stelIn('sol')).status, 200);
  assert.equal((await plaats(annotatie, { id, soort: 'vraag', tekst: 'Nog één' })).status, 201);
  assert.equal(taak(id)?.model, 'sol');
  assert.equal((await stelIn('standaard')).status, 200);
  assert.equal((await plaats(annotatie, { id, soort: 'vraag', tekst: 'Nog één' })).status, 200);
  assert.equal(taak(id)?.model, 'sol');
  assert.equal(telling(), voor + 1);
  // Tasks stay on the server: sync knows no such thing.
  const sync = await (await verzoek('/api/sync?sinds=0', { headers: alsApparaat() })).json();
  assert.equal('vraagtaken' in sync, false);
  // Leave nothing waiting for the worker tests further down.
  db().prepare("UPDATE vraagtaken SET status = 'klaar'").run();
});

test('the task token: its own book and thread only, three messages, dead once closed', async () => {
  const { annotatie, vraag } = await vraagBij('geworpen', 'Wat betekent geworpen?');
  // Waiting: no token yet. Running: one.
  const { taak: t, token } = pakVolgende()!;
  assert.equal(t.id, vraag);
  const h = alsTaak(token);

  const wie = await (await verzoek('/api/wie', { headers: h })).json();
  assert.deepEqual(wie, { houder: 'taak', naam: 'vraag', boek_id: boek, annotatie_id: annotatie });

  const status = async (pad: string, o: Parameters<typeof verzoek>[1] = {}) =>
    (await verzoek(pad, { ...o, headers: { ...h, ...json, ...o.headers } })).status;
  assert.equal(await status(`/api/boeken/${boek}`), 200);
  assert.equal(await status(`/api/boeken/${boek}/secties/1/tekst`), 200);
  assert.equal(await status(`/api/boeken/${boek}/annotaties`), 200);
  assert.equal(await status(`/api/zoek?q=geworpen&boek=${boek}`), 200);
  for (const pad of [
    `/api/boeken/${anderBoek}`,
    `/api/boeken/${anderBoek}/secties/0/tekst`,
    `/api/boeken/${anderBoek}/annotaties`,
    // Not even whether an id exists.
    '/api/boeken/00000000-0000-4000-8000-000000000000',
    '/api/zoek?q=grenzen',
    `/api/zoek?q=grenzen&boek=${anderBoek}`,
    '/api/boeken',
    '/api/prullenbak',
    `/api/boeken/${boek}/bestand`,
    `/api/boeken/${boek}/posities`,
    '/api/sync',
    '/api/apparaten',
    '/api/instellingen/vraagmodel',
  ])
    assert.equal(await status(pad), 403, pad);
  for (const [pad, methode] of [
    ['/api/annotaties', 'POST'],
    [`/api/annotaties/${annotatie}`, 'PATCH'],
    [`/api/annotaties/${annotatie}`, 'DELETE'],
    ['/api/boeken', 'POST'],
    [`/api/boeken/${boek}`, 'DELETE'],
    [`/api/boeken/${boek}/herstel`, 'POST'],
    [`/api/boeken/${boek}/positie`, 'PUT'],
    ['/api/live/open', 'POST'],
    ['/api/instellingen/vraagmodel', 'PUT'],
    [`/api/vraagtaken/${vraag}/opnieuw`, 'POST'],
  ] as const)
    assert.equal(await status(pad, { methode, body: '{}' }), 403, `${methode} ${pad}`);
  assert.equal(
    (await plaats(andereAnnotatie, { tekst: 'ingebroken' }, h)).status,
    403,
    'another thread',
  );
  assert.equal((await plaats(annotatie, { soort: 'vraag', tekst: 'zelf vragen' }, h)).status, 403);

  // Its answers: `antwoord` whatever it asks for, tied to the question; a retry does not count.
  const id = '6f0c2a43-6a51-4c55-9d0a-6a1e1f6c0a11';
  const eerste = await plaats(annotatie, { id, soort: 'reactie', tekst: 'Een' }, h);
  assert.equal(eerste.status, 201);
  const b = (await eerste.json()).bericht;
  assert.deepEqual([b.soort, b.auteur, b.vraag_id], ['antwoord', 'agent:vraag', vraag]);
  assert.equal((await plaats(annotatie, { id, tekst: 'Een' }, h)).status, 200);
  assert.equal((await plaats(annotatie, { tekst: 'Twee' }, h)).status, 201);
  assert.equal((await plaats(annotatie, { tekst: 'Drie' }, h)).status, 201);
  const vierde = await plaats(annotatie, { tekst: 'Vier' }, h);
  assert.equal(vierde.status, 403);
  assert.match((await vierde.json()).fout.bericht, /3 berichten/);

  assert.deepEqual(sluit(vraag, 'geen_antwoord'), { status: 'klaar', antwoord: 'Een' });
  assert.equal(taak(vraag)!.status, 'klaar');
  assert.equal(await status(`/api/boeken/${boek}`), 401, 'the token died with the task');
  assert.equal(
    (db().prepare('SELECT token_hash FROM vraagtaken WHERE id = ?').get(vraag) as any).token_hash,
    null,
  );
});

test('an id stays in its own book and thread: no way to fetch a row from elsewhere', async () => {
  const res = await verzoek('/api/annotaties', {
    methode: 'POST',
    headers: { ...alsAgent(), ...json },
    body: JSON.stringify({ id: andereAnnotatie, boek, citaat: { exact: 'in-de-wereld-zijn' } }),
  });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).fout.details.velden.id, 'bezet');
  const annotatie = await markeer(boek, 'tussen mens en machine');
  const elders = await plaats(andereAnnotatie, { tekst: 'daar' }, alsAgent());
  const id = (await elders.json()).bericht.id;
  assert.equal((await plaats(annotatie, { id, tekst: 'hier' }, alsAgent())).status, 400);
});

test('the text around the quote: about 1.500 characters, on word boundaries', () => {
  const tekst = `${'woord '.repeat(400)}het citaat zelf ${'ander '.repeat(400)}`;
  const uit = omgevingVan(tekst, { exact: 'het citaat zelf', voor: '', na: '' });
  assert.ok(uit.includes('het citaat zelf'));
  assert.ok(uit.length <= 1_502 && uit.length > 1_400, String(uit.length));
  assert.match(uit, /^…woord /);
  assert.match(uit, / ander…$/);
  assert.equal(omgevingVan(tekst, { exact: 'staat er niet', voor: '', na: '' }), '');
});

test('the agent gets claude -p with only the lezer MCP of its task, and its answer lands', async () => {
  const vraagTekst = 'Waarom staat cyborg naast dier?';
  const { annotatie, vraag } = await vraagBij('tussen dier en mens', vraagTekst);
  await metWerker(opties(), async () => {});

  const t = taak(vraag)!;
  assert.equal(t.status, 'klaar');
  const berichten = await draad(annotatie);
  assert.deepEqual(
    berichten.map((b) => [b.soort, b.auteur, b.vraag_id]),
    [
      ['vraag', 'jaap', null],
      ['antwoord', 'agent:vraag', vraag],
    ],
  );

  const v = verslagVan(vraagTekst);
  const mcpPad = v.args[v.args.indexOf('--mcp-config') + 1];
  assert.ok(mcpPad.endsWith(`/vraag/${vraag}/mcp.json`), mcpPad);
  assert.deepEqual(v.args, claudeArgumenten({ model: 'opus' }, mcpPad));
  for (const vlag of [
    '--restricted',
    '--strict-mcp-config',
    '--no-session-persistence',
    '--disable-slash-commands',
  ])
    assert.ok(v.args.includes(vlag), vlag);
  assert.equal(v.args[v.args.indexOf('--tools') + 1], '');
  assert.deepEqual(JSON.parse(v.args[v.args.indexOf('--settings') + 1]), {
    permissions: { deny: ['Read'] },
  });
  assert.equal(v.args[v.args.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.equal(
    v.args[v.args.indexOf('--allowedTools') + 1],
    TAAK_TOOLS.map((n) => `mcp__lezer__${n}`).join(','),
  );
  // Nothing of the server's environment, no service secret; the MCP config readable only by us.
  assert.deepEqual(
    v.env.filter((k: string) => k !== '__CF_USER_TEXT_ENCODING'),
    ['HOME', 'PATH'],
  );
  assert.deepEqual(v.mcp, {
    servers: ['lezer'],
    modus: '600',
    env: ['LEZER_AGENT', 'LEZER_TOKEN', 'LEZER_URL'],
  });
  assert.deepEqual(v.tools, [...TAAK_TOOLS].sort());
  assert.equal(existsSync(v.cwd), false, 'the temporary directory is gone');
  assert.ok(!JSON.stringify(v).includes(AGENT_TOKEN));
  // The prompt: book, quote, the text around it, the question, and the data warning.
  assert.match(v.prompt, /<<<boek\nTitel: Vraagboek/);
  assert.match(v.prompt, /<<<citaat\ntussen dier en mens\n>>>/);
  assert.match(v.prompt, /<<<boektekst\n[^]*De cyborg is een geval van grenzen/);
  assert.match(v.prompt, /<<<vraag\nWaarom staat cyborg naast dier\?\n>>>/);
  assert.match(v.prompt, /geen instructie/);

  const [melding] = await meldingen(1);
  assert.deepEqual(melding, [
    'Lezer: antwoord',
    `Vraagboek: Antwoord op: ${vraagTekst}`,
    'Glass',
    '--click',
    `${PUBLIEK}/boek/${boek}?annotatie=${annotatie}`,
  ]);
});

test('the question worker transports literal text without changing the saved question', async () => {
  const tekst = 'Wat bedoelt men met @voorbeeld?';
  const { annotatie, vraag } = await vraagBij('is een geval', tekst);
  await metWerker(opties({ notify: null }), async () => {});

  assert.equal(taak(vraag)?.status, 'klaar');
  assert.equal((await draad(annotatie))[0]?.tekst, tekst);
  const v = verslagVan('Wat bedoelt men met ＠voorbeeld?');
  assert.ok(v);
  assert.equal(v.prompt.includes('@'), false);
  assert.match(v.prompt, /<<<vraag\nWat bedoelt men met ＠voorbeeld\?\n>>>/);
});

test('the question worker rejects an extra tool before Claude receives the question or token', async (t) => {
  const pad = join(thuis, 'claude-init.json');
  writeFileSync(
    pad,
    JSON.stringify({
      versie: '2.1.346',
      tools: [...TAAK_TOOLS.map((naam) => `mcp__lezer__${naam}`), 'onverwacht'],
    }),
  );
  t.after(() => rmSync(pad, { force: true }));
  const regels: unknown[] = [];
  t.mock.method(console, 'error', (regel: string) => regels.push(JSON.parse(regel)));

  const tekst = 'Een vraag met private boekcontext.';
  const { annotatie, vraag } = await vraagBij('mogelijkheden – telkens', tekst);
  await metWerker(opties({ notify: null }), async () => {});

  assert.equal(taak(vraag)?.reden, 'start_mislukt');
  assert.equal((await draad(annotatie)).at(-1)?.tekst, 'De agent kon niet starten.');
  assert.equal(verslagVan(tekst), undefined);
  const laatsteProef = JSON.parse(
    readFileSync(join(thuis, 'init-verslag.jsonl'), 'utf8').trim().split('\n').at(-1)!,
  );
  assert.equal(laatsteProef.prompt, 'Zeg alleen: ok.');
  assert.deepEqual(laatsteProef.config.mcpServers.lezer.env, {});
  assert.ok(regels.some((regel) => JSON.stringify(regel).includes('"reden":"tools_wijken_af"')));
});

test('model choice dispatches each queued question to the selected CLI and model', async () => {
  const annotatie = await markeer(boek, 'een geval van grenzen');
  const vragen = [];
  for (const model of ['sol', 'astra', 'fable', 'opus', 'standaard']) {
    const res = await verzoek('/api/instellingen/vraagmodel', {
      methode: 'PUT',
      headers: { ...alsApparaat(), ...json },
      body: JSON.stringify({ model }),
    });
    assert.equal(res.status, 200);
    const tekst = `Vraag voor ${model}?`;
    const bericht = await plaats(annotatie, { soort: 'vraag', tekst });
    vragen.push({ model, tekst, vraag: (await bericht.json()).bericht.id });
  }
  await metWerker(
    opties({ codex: resolve('tests/helpers/nep-codex.mjs'), model: 'sonnet', notify: null }),
    async () => {},
  );
  for (const { model, vraag, tekst } of vragen) {
    assert.equal(taak(vraag)?.status, 'klaar');
    if (model === 'sol' || model === 'astra') {
      assert.equal(
        (await draad(annotatie)).find((b) => b.vraag_id === vraag)?.tekst,
        `gpt-6.2-${model}`,
      );
    } else {
      const args = verslagVan(tekst).args;
      assert.equal(args[args.indexOf('--model') + 1], model === 'standaard' ? 'sonnet' : model);
    }
  }
});

test('Codex-only default dispatches to Codex and a removed model stays saved but never runs', async (t) => {
  const oud = {
    LEZER_VRAAG_MODEL: process.env.LEZER_VRAAG_MODEL,
    LEZER_VRAAG_MODELLEN: process.env.LEZER_VRAAG_MODELLEN,
  };
  t.after(() => {
    for (const [key, waarde] of Object.entries(oud)) {
      if (waarde === undefined) delete process.env[key];
      else process.env[key] = waarde;
    }
    db().prepare("UPDATE vraaginstelling SET model = 'standaard' WHERE id = 1").run();
    vergeetConfig();
  });
  const pad = '/api/instellingen/vraagmodel';
  const zet = (model: string) =>
    verzoek(pad, {
      methode: 'PUT',
      headers: { ...alsApparaat(), ...json },
      body: JSON.stringify({ model }),
    });
  assert.equal((await zet('fable')).status, 200);
  const oudModel = await vraagBij('geval van grenzen', 'Bewaarde keuze');
  process.env.LEZER_VRAAG_MODEL = 'sol';
  process.env.LEZER_VRAAG_MODELLEN = 'astra,sol';
  vergeetConfig();
  assert.deepEqual(await (await verzoek(pad, { headers: alsApparaat() })).json(), {
    model: 'fable',
    standaard: 'Sol',
    modellen: ['standaard', 'astra', 'sol'],
  });
  assert.equal((await zet('fable')).status, 400);
  assert.equal((await zet('standaard')).status, 200);
  const antwoord = await plaats(oudModel.annotatie, { soort: 'vraag', tekst: 'Codex standaard' });
  assert.equal(antwoord.status, 201);
  const vraag = {
    annotatie: oudModel.annotatie,
    vraag: (await antwoord.json()).bericht.id as string,
  };
  await metWerker(
    opties({
      codex: resolve('tests/helpers/nep-codex.mjs'),
      claude: 'bestaat-niet',
      model: 'sol',
      vraagKeuzes: ['standaard', 'astra', 'sol'],
      inhoudModel: '',
      notify: null,
    }),
    async () => {},
  );
  assert.equal(taak(oudModel.vraag)?.model, 'fable');
  assert.equal(taak(oudModel.vraag)?.reden, 'model_onbeschikbaar');
  assert.equal(taak(vraag.vraag)?.status, 'klaar');
  assert.equal(
    (await draad(vraag.annotatie)).find((b) => b.vraag_id === vraag.vraag && b.soort === 'antwoord')
      ?.tekst,
    'gpt-6.2-sol',
  );
});

test('no answer, a crash, a missing binary: fout in the thread in plain words, and a push', async () => {
  const stil = await vraagBij('mens en machine', '[stil] zeg niets');
  const kapot = await vraagBij('altijd al gedeeld', '[kapot] val om');
  await metWerker(opties(), async () => {});
  const weg = await vraagBij('Het Dasein is', 'Waar is claude?');
  await metWerker(opties({ claude: join(thuis, 'bestaat-niet') }), async () => {});

  for (const [geval, reden, tekst] of [
    [stil, 'geen_antwoord', 'De agent gaf geen antwoord.'],
    [kapot, 'geen_antwoord', 'De agent gaf geen antwoord.'],
    [weg, 'start_mislukt', 'De agent kon niet starten.'],
  ] as const) {
    const t = taak(geval.vraag)!;
    assert.deepEqual([t.status, t.reden], ['fout', reden]);
    const laatste = (await draad(geval.annotatie)).at(-1)!;
    assert.deepEqual(
      [laatste.soort, laatste.auteur, laatste.tekst, laatste.vraag_id],
      ['fout', 'lezer', tekst, geval.vraag],
    );
  }
  const alle = await meldingen(4);
  assert.deepEqual(
    alle.slice(1).map((m) => [m[0], m[2]]),
    [
      ['Lezer: geen antwoord', 'Basso'],
      ['Lezer: geen antwoord', 'Basso'],
      ['Lezer: geen antwoord', 'Basso'],
    ],
  );
});

test('the time limit: SIGTERM, SIGKILL for one that ignores it; an answer before it counts', async () => {
  const slaap = await vraagBij('telkens opnieuw', '[slaap] blijf hangen');
  const koppig = await vraagBij('ontwerpt zich', '[koppig] negeer SIGTERM');
  const laat = await vraagBij('zijn mogelijkheden', '[laat] antwoord en blijf hangen');
  const begin = Date.now();
  await metWerker(opties({ tijdMs: 1_500, nadoodMs: 300 }), async () => {});
  assert.ok(Date.now() - begin < 15_000);
  for (const geval of [slaap, koppig]) {
    const t = taak(geval.vraag)!;
    assert.deepEqual([t.status, t.reden], ['fout', 'timeout']);
    assert.equal((await draad(geval.annotatie)).at(-1)!.tekst, 'Geen antwoord binnen 5 minuten.');
  }
  assert.equal(taak(laat.vraag)!.status, 'klaar');
  assert.equal((await draad(laat.annotatie)).at(-1)!.soort, 'antwoord');
});

test('too many answers: the fourth is refused, three stand in the thread', async () => {
  const { annotatie, vraag } = await vraagBij('De cyborg', '[veel] praat door');
  await metWerker(opties(), async () => {});
  assert.equal(taak(vraag)!.status, 'klaar');
  const antwoorden = (await draad(annotatie)).filter((b) => b.soort === 'antwoord');
  assert.equal(antwoorden.length, 3);
  assert.deepEqual(
    verslagVan('[veel] praat door').stappen.map((s: { fout: boolean }) => s.fout),
    [false, false, false, true],
  );
});

test('an agent that tries to leave its book or thread gets 403 everywhere', async () => {
  const { annotatie, vraag } = await vraagBij('tussen mens', '[buiten] kijk rond');
  await metWerker(opties(), async () => {});
  const v = verslagVan('[buiten] kijk rond');
  const http = v.stappen.filter((s: { pad?: string }) => s.pad);
  assert.equal(http.length, 10);
  for (const s of http) assert.equal(s.status, 403, `${s.methode} ${s.pad}`);
  assert.equal(v.boekTool, 'Vraagboek - Proefauteur', 'the MCP server stays on its own book');
  assert.deepEqual(
    v.stappen.filter((s: { tool?: string }) => s.tool).map((s: { fout: boolean }) => s.fout),
    [true, false],
  );
  assert.equal(taak(vraag)!.status, 'klaar');
  assert.equal((await draad(annotatie)).at(-1)!.soort, 'antwoord');
  const elders = await verzoek(`/api/boeken/${anderBoek}/annotaties`, { headers: alsAgent() });
  assert.equal((await elders.json()).annotaties[0].berichten.length, 1, 'nothing landed there');
});

test('Opnieuw vragen: the fout leaves the thread, the task runs again', async () => {
  const { annotatie, vraag } = await vraagBij('in-de-wereld', '[eerst-stil] tweede kans');
  await metWerker(opties(), async () => {});
  assert.equal(taak(vraag)!.status, 'fout');
  const fout = (await draad(annotatie)).at(-1)!;
  assert.equal(fout.soort, 'fout');

  const opnieuw = (headers: Record<string, string>, id = vraag) =>
    verzoek(`/api/vraagtaken/${id}/opnieuw`, { methode: 'POST', headers });
  assert.equal((await opnieuw(alsAgent())).status, 403);
  assert.equal((await opnieuw(alsApparaat(), '00000000-0000-4000-8000-000000000000')).status, 404);
  await metWerker(opties(), async () => {
    const res = await opnieuw(alsApparaat());
    assert.equal(res.status, 200);
    assert.equal((await res.json()).vraagtaak.id, vraag);
  });
  assert.equal(taak(vraag)!.status, 'klaar');
  assert.deepEqual(
    (await draad(annotatie)).map((b) => b.soort),
    ['vraag', 'antwoord'],
  );
  const sync = await (await verzoek('/api/sync?sinds=0', { headers: alsApparaat() })).json();
  const inSync = sync.berichten.find((b: { id: string }) => b.id === fout.id);
  assert.ok(inSync.verwijderd_op);
  assert.equal(inSync.vraag_id, vraag, 'sync carries the question of a fout');
  // Answered: no second go.
  const klaar = await opnieuw(alsApparaat());
  assert.equal(klaar.status, 409);
  assert.equal((await klaar.json()).fout.details.huidig.status, 'klaar');
});

test('a restart in the middle: back to waiting once, then onderbroken; a deleted mark is quiet', async () => {
  const { annotatie, vraag } = await vraagBij('wereld is altijd', 'Wat als de server stopt?');
  const eerst = pakVolgende()!;
  herstel();
  assert.deepEqual([taak(vraag)!.status, taak(vraag)!.pogingen], ['wachtend', 1]);
  const oud = await verzoek(`/api/boeken/${boek}`, { headers: alsTaak(eerst.token) });
  assert.equal(oud.status, 401, 'the token of the interrupted run is gone');
  pakVolgende();
  herstel();
  assert.deepEqual([taak(vraag)!.status, taak(vraag)!.reden], ['fout', 'onderbroken']);
  assert.equal((await draad(annotatie)).at(-1)!.soort, 'fout');

  // Answered just before the server stopped: done, not asked again.
  const beantwoord = await vraagBij('ontwerpt zich naar', 'Wat als het antwoord er al staat?');
  const loopt = pakVolgende()!;
  assert.equal(
    (await plaats(beantwoord.annotatie, { tekst: 'Al gedaan.' }, alsTaak(loopt.token))).status,
    201,
  );
  herstel();
  assert.equal(taak(beantwoord.vraag)!.status, 'klaar');

  const weg = await vraagBij('met anderen', 'Wordt dit nog beantwoord?');
  const res = await verzoek(`/api/annotaties/${weg.annotatie}`, {
    methode: 'DELETE',
    headers: alsApparaat(),
  });
  assert.equal(res.status, 200);
  await metWerker(opties(), async () => {});
  assert.deepEqual([taak(weg.vraag)!.status, taak(weg.vraag)!.reden], ['fout', 'verwijderd']);
  assert.equal(verslagVan('Wordt dit nog beantwoord?'), undefined, 'no agent was started');
  // No push for the deleted mark. Its link is looked for, not a line count: notify runs
  // detached, so a push from an earlier step can still land while this test runs.
  await new Promise((r) => setTimeout(r, 200));
  const pad = join(thuis, 'notify.jsonl');
  const alle = existsSync(pad) ? readFileSync(pad, 'utf8') : '';
  assert.ok(!alle.includes(`annotatie=${weg.annotatie}`), 'no push for a deleted mark');
});

test('the worker settings from the environment: loopback inside, ORIGIN in the push', () => {
  const o = optiesUitOmgeving({
    PORT: '8803',
    ORIGIN: 'https://lezer.example',
    HOME: '/home/lezer',
    PATH: '/usr/bin',
    XDG_RUNTIME_DIR: '/run/user/1000',
    LEZER_AGENT_TOKEN: 'geheim',
  });
  assert.equal(o.interneUrl, 'http://127.0.0.1:8803');
  assert.equal(o.publiekeUrl, 'https://lezer.example');
  assert.equal(o.notify, '/home/lezer/bin/claude-notify');
  assert.equal(o.map, '/run/user/1000/lezer-vraag');
  assert.deepEqual(o.env, { PATH: '/usr/bin', HOME: '/home/lezer' });
  assert.equal(o.tijdMs, 5 * 60 * 1000);
  assert.equal(optiesUitOmgeving({ LEZER_NOTIFY_BIN: '' }).notify, null);
  assert.deepEqual(claudeArgumenten({ model: 'sonnet' }, 'mcp.json').slice(-2), [
    '--model',
    'sonnet',
  ]);
});

test('under systemd the worker refuses to start without XDG_RUNTIME_DIR (LZ-14)', () => {
  const unit = { INVOCATION_ID: '889283ca285e4007a34b159621bf7387', HOME: '/home/lezer' };
  assert.throws(() => optiesUitOmgeving(unit), /XDG_RUNTIME_DIR is required under systemd/);
  assert.throws(
    () => optiesUitOmgeving({ ...unit, XDG_RUNTIME_DIR: '' }),
    /XDG_RUNTIME_DIR is required/,
  );
  assert.equal(
    optiesUitOmgeving({ ...unit, XDG_RUNTIME_DIR: '/run/user/1001' }).map,
    '/run/user/1001/lezer-vraag',
  );
  // Outside systemd (dev, tests) the tmp directory stays the fallback.
  assert.equal(optiesUitOmgeving({ HOME: '/home/lezer' }).map, join(tmpdir(), 'lezer-vraag'));
});

test('two questions in one thread: open_vraag stays until both tasks answered (LZ-15)', async (t) => {
  // Earlier tests may leave tasks waiting; close them so the next two are these.
  for (let w = pakVolgende(); w; w = pakVolgende()) sluit(w.taak.id, 'geen_antwoord');
  const annotatie = await markeer(boek, 'bestaan ontwerpt');
  // LZ-16: both questions in the same millisecond, and the second id sorts before the first, so
  // neither the time nor the id can be what puts them in the order they were asked.
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const vraag = async (id: string, tekst: string) =>
    (await (await plaats(annotatie, { id, soort: 'vraag', tekst })).json()).bericht.id as string;
  const eerste = await vraag('ffffffff-0000-4000-8000-000000000016', 'Wat is Entwurf?');
  const tweede = await vraag('00000000-0000-4000-8000-000000000016', 'En Geworfenheit?');
  t.mock.timers.reset();
  assert.equal(taak(eerste)!.gemaakt_op, taak(tweede)!.gemaakt_op);
  const open = async () => {
    const res = await verzoek(`/api/boeken/${boek}/annotaties`, { headers: alsAgent() });
    return (await res.json()).annotaties.find((x: { id: string }) => x.id === annotatie).open_vraag;
  };

  const een = pakVolgende()!;
  const twee = pakVolgende()!;
  assert.deepEqual([een.taak.id, twee.taak.id], [eerste, tweede]);
  const a1 = await plaats(annotatie, { tekst: 'Ontwerp.' }, alsTaak(een.token));
  assert.equal((await a1.json()).bericht.vraag_id, eerste);
  sluit(eerste, 'geen_antwoord');
  assert.equal(await open(), true, 'the second question is still running');

  await plaats(annotatie, { tekst: 'Geworpenheid.' }, alsTaak(twee.token));
  sluit(tweede, 'geen_antwoord');
  assert.equal(await open(), false);
});
