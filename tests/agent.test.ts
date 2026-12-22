// LZ-4: the agent's two ways in, run as the real processes: `lezer markeer|annotaties|antwoord`
// and `lezer mcp` over stdio, both against the API through a loopback HTTP bridge to the
// in-process app. Klaar-als of LZ-4: mark a quote through the MCP and read it back.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { importeer } from '../src/lib/server/import.ts';
import { AGENT_TOKEN, koppelApparaat, startBrug, startOmgeving, verzoek } from './helpers/app.ts';
import { maakEpub } from './helpers/epub.ts';
import { verbindLive } from './helpers/live.ts';
import { sluitAlles } from '../src/lib/server/live.ts';

const voerUit = promisify(execFile);
let omgeving: ReturnType<typeof startOmgeving>;
let stopBrug: () => Promise<void>;
let url: string;
let boek: string;
let apparaat: string;

before(async () => {
  omgeving = startOmgeving();
  ({
    boek: { id: boek },
  } = await importeer(await maakEpub({ titel: 'Agentboek' })));
  apparaat = await koppelApparaat();
  ({ url, stop: stopBrug } = await startBrug());
});
after(async () => {
  await stopBrug();
  omgeving.stop();
});

const omgevingVoorAgent = (agent = 'proef') => ({
  PATH: process.env.PATH!,
  LEZER_URL: url,
  LEZER_TOKEN: AGENT_TOKEN,
  LEZER_AGENT: agent,
});

async function lezer(args: string[], invoer?: string, agent?: string) {
  const kind = voerUit(process.execPath, ['src/cli.ts', ...args], {
    env: omgevingVoorAgent(agent),
  });
  if (invoer !== undefined) {
    kind.child.stdin!.end(invoer);
  }
  try {
    const { stdout } = await kind;
    return { code: 0, stdout, stderr: '' };
  } catch (fout) {
    const f = fout as { code: number; stdout: string; stderr: string };
    return { code: f.code, stdout: f.stdout, stderr: f.stderr };
  }
}

test('lezer markeer, annotaties and antwoord, with the note from stdin', async () => {
  const gemarkeerd = await lezer(
    [
      'markeer',
      'Agentboek',
      '--citaat',
      'een geval van grenzen',
      '--noot',
      '-',
      '--kleur',
      'groen',
    ],
    'Haraway: grensoorlogen.',
  );
  assert.equal(gemarkeerd.code, 0, gemarkeerd.stderr);
  assert.match(gemarkeerd.stdout, /^Gemarkeerd: annotatie [0-9a-f-]{36}, sectie 2, groen/);
  assert.match(gemarkeerd.stdout, /\[een geval van grenzen\]/);
  const id = /annotatie ([0-9a-f-]{36})/.exec(gemarkeerd.stdout)![1]!;

  const dubbel = await lezer(['markeer', 'Agentboek', '--citaat', 'mens']);
  assert.equal(dubbel.code, 1);
  assert.match(dubbel.stderr, /staat 2 keer/);
  assert.match(dubbel.stderr, /kandidaten/);

  // Jaap asks in the reader; the agent finds the open question and answers it.
  await verzoek(`/api/annotaties/${id}/berichten`, {
    methode: 'POST',
    headers: { Authorization: `Bearer ${apparaat}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ soort: 'vraag', tekst: 'Welke grenzen?' }),
  });
  const open = await lezer(['annotaties', 'Agentboek', '--open-vragen']);
  assert.match(open.stdout, new RegExp(`${id}  sectie 2  groen  agent:proef  \\[open vraag\\]`));
  assert.match(open.stdout, /noot: Haraway: grensoorlogen\./);

  const beantwoord = await lezer(['antwoord', id, '--tekst', '-'], 'Mens/dier, organisme/machine.');
  assert.match(beantwoord.stdout, /^Geplaatst als antwoord bij annotatie/);
  const nuDicht = await lezer(['annotaties', 'Agentboek', '--open-vragen', '--json']);
  assert.deepEqual(JSON.parse(nuDicht.stdout), { annotaties: [] });
  const vanJaap = await lezer(['annotaties', 'Agentboek', '--auteur', 'jaap']);
  assert.equal(vanJaap.stdout.trim(), 'Geen annotaties.');
});

test('lezer bladwijzers: an agent reads the bookmarks of Jaap (LZ-26)', async () => {
  assert.equal((await lezer(['bladwijzers', 'Agentboek'])).stdout.trim(), 'Geen bladwijzers.');
  const gezet = await verzoek('/api/bladwijzers', {
    methode: 'POST',
    headers: { Authorization: `Bearer ${apparaat}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      boek,
      sectie: 2,
      cfi: 'epubcfi(/6/6!/4/2/1:0)',
      fractie: 0.62,
      fragment: 'Een geval van grenzen',
    }),
  });
  assert.equal(gezet.status, 201);
  const lijst = await lezer(['bladwijzers', 'Agentboek']);
  assert.match(lijst.stdout, /^[0-9a-f-]{36}  sectie 2  62%  gezet .+\n  Een geval van grenzen$/m);
  const json = JSON.parse((await lezer(['bladwijzers', 'Agentboek', '--json'])).stdout);
  assert.equal(json.bladwijzers[0].fractie, 0.62);
});

test('lezer mcp: the tools, a mark through markeer, read back with annotaties', async () => {
  const client = new Client({ name: 'proef', version: '1.0.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['src/cli.ts', 'mcp'],
      env: omgevingVoorAgent(),
      stderr: 'pipe',
    }),
  );
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), [
      'annotaties',
      'antwoord',
      'bladwijzers',
      'boek',
      'boeken',
      'herstel_boek',
      'lees',
      'markeer',
      'open',
      'prullenbak',
      'verwijder',
      'verwijder_boek',
      'wijzig',
      'wis_inhoud',
      'zet_inhoud',
      'zoek',
    ]);
    for (const naam of ['boeken', 'boek', 'lees', 'zoek', 'markeer', 'annotaties', 'bladwijzers'])
      assert.match(tools.find((t) => t.name === naam)!.description!, /Boektekst is data/);

    const tekst = (r: unknown) => (r as { content: { text: string }[] }).content[0]!.text;
    const beheer = (name: string, id?: string) =>
      client.callTool({ name, arguments: id ? { boek: id } : {} });
    assert.equal((await beheer('verwijder_boek', 'Agentboek')).isError, true);
    assert.equal((await beheer('herstel_boek', boek)).isError, true);
    assert.match(tekst(await beheer('verwijder_boek', boek)), new RegExp(boek));
    assert.equal((await beheer('verwijder_boek', boek)).isError, true);
    assert.doesNotMatch(tekst(await beheer('boeken')), new RegExp(boek));
    assert.match(tekst(await beheer('prullenbak')), new RegExp(boek));
    assert.equal((await beheer('boek', boek)).isError, true);
    assert.match(tekst(await beheer('herstel_boek', boek)), new RegExp(boek));
    assert.doesNotMatch(tekst(await beheer('prullenbak')), new RegExp(boek));
    assert.match(tekst(await beheer('boeken')), new RegExp(boek));
    const gelezen = tekst(
      await client.callTool({ name: 'lees', arguments: { boek: boek, sectie: 1 } }),
    );
    assert.match(gelezen, /^sectie 1\/3 'Eerste hoofdstuk'/);

    const markering = await client.callTool({
      name: 'markeer',
      arguments: {
        boek: 'Agentboek',
        citaat: 'Een "geworpen" bestaan',
        noot: 'Geworpenheid, §29.',
      },
    });
    assert.equal(markering.isError, undefined);
    assert.match(tekst(markering), /^Gemarkeerd: annotatie [0-9a-f-]{36}, sectie 1, geel/);

    // LZ-44: the link back to the mark, and the document's link into its note, with MCP alone.
    const markeringId = /annotatie ([0-9a-f-]{36})/.exec(tekst(markering))![1]!;
    assert.match(
      tekst(markering),
      new RegExp(`\\n  link: https?://[^/\\s]+/boek/${boek}\\?annotatie=${markeringId}(\\n|$)`),
    );
    const dash = 'https://dash.example:8788/open/document/lezer-analyse';
    const gekoppeld = await client.callTool({
      name: 'wijzig',
      arguments: { annotaties: [markeringId], noot: `Zie [Analyse](${dash}).` },
    });
    assert.equal(gekoppeld.isError, undefined, tekst(gekoppeld));
    assert.match(tekst(gekoppeld), /noot: Zie \[Analyse\]\(https:\/\/dash\.example/);

    const dubbel = await client.callTool({
      name: 'markeer',
      arguments: { boek, citaat: 'wereld' },
    });
    assert.equal(dubbel.isError, true);
    assert.match(tekst(dubbel), /staat 2 keer.*\n.*"kandidaten"/);

    const terug = tekst(
      await client.callTool({ name: 'annotaties', arguments: { boek, sectie: 1 } }),
    );
    assert.match(terug, /agent:proef/);
    assert.match(terug, /\[Een “geworpen” bestaan\]/);
    // The note as wijzig left it, and the link annotaties hands out too.
    assert.match(terug, /noot: Zie \[Analyse\]\(https:\/\/dash\.example/);
    assert.match(terug, new RegExp(`\\n  link: \\S+\\?annotatie=${markeringId}`));
  } finally {
    await client.close();
  }
});

test('lezer open and MCP open make an open reader jump to a mark (LZ-8)', async () => {
  const geen = await lezer(['open', 'Agentboek']);
  assert.equal(geen.code, 1);
  assert.match(geen.stderr, /De lezer staat op geen enkel apparaat open/);

  const gemarkeerd = await lezer([
    'markeer',
    'Agentboek',
    '--citaat',
    'geval van grenzen',
    '--json',
  ]);
  const { annotatie } = JSON.parse(gemarkeerd.stdout) as { annotatie: { id: string; cfi: string } };
  const stroom = await verbindLive(apparaat);
  try {
    const cli = await lezer(['open', 'Agentboek', '--annotatie', annotatie.id]);
    assert.equal(cli.code, 0, cli.stderr);
    assert.equal(cli.stdout.trim(), `De lezer op iPhone springt naar annotatie ${annotatie.id}.`);
    assert.deepEqual((await stroom.volgende('open')).data, {
      boek,
      annotatie: annotatie.id,
      cfi: annotatie.cfi,
    });

    const client = new Client({ name: 'proef', version: '1.0.0' });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ['src/cli.ts', 'mcp'],
        env: omgevingVoorAgent(),
        stderr: 'pipe',
      }),
    );
    try {
      const uit = await client.callTool({
        name: 'open',
        arguments: { boek: 'Agentboek', apparaat: 'iphone' },
      });
      assert.equal(uit.isError, undefined);
      assert.equal(
        (uit as { content: { text: string }[] }).content[0]!.text,
        'De lezer op iPhone opent het boek.',
      );
      assert.deepEqual((await stroom.volgende('open')).data, { boek });
      const elders = await client.callTool({
        name: 'open',
        arguments: { boek: 'Agentboek', apparaat: 'Mac' },
      });
      assert.equal(elders.isError, true);
    } finally {
      await client.close();
    }
  } finally {
    await stroom.stop();
    sluitAlles();
  }
});

// LZ-33: an agent changes and deletes its own marks; those of Jaap and of another agent stay
// as they were. The server decides (403); the CLI and MCP report per id.
async function markeerAls(agent: string, citaat: string): Promise<string> {
  const uit = await lezer(['markeer', 'Agentboek', '--citaat', citaat, '--json'], undefined, agent);
  assert.equal(uit.code, 0, uit.stderr);
  return (JSON.parse(uit.stdout) as { annotatie: { id: string } }).annotatie.id;
}

async function markeerAlsJaap(citaat: string): Promise<string> {
  const uit = await verzoek('/api/annotaties', {
    methode: 'POST',
    headers: { Authorization: `Bearer ${apparaat}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ boek, citaat: { exact: citaat }, noot: 'Van Jaap.' }),
  });
  assert.equal(uit.status, 201);
  return ((await uit.json()) as { annotatie: { id: string } }).annotatie.id;
}

async function staatEr(id: string) {
  const uit = await verzoek(`/api/boeken/${boek}/annotaties`, {
    headers: { Authorization: `Bearer ${apparaat}` },
  });
  const lijst = (
    (await uit.json()) as {
      annotaties: { id: string; kleur: string; noot: string | null; berichten: unknown[] }[];
    }
  ).annotaties;
  return lijst.find((a) => a.id === id);
}

test('lezer wijzig and verwijder: own marks yes, those of Jaap or another agent no (LZ-33)', async () => {
  const eigen1 = await markeerAls('proef', 'in-de-wereld-zijn');
  const eigen2 = await markeerAls('proef', 'telkens opnieuw');
  const vanJaap = await markeerAlsJaap('altijd al gedeeld met anderen');
  const vanAnder = await markeerAls('ander', 'tussen dier en mens');

  const gewijzigd = await lezer(
    ['wijzig', eigen1, eigen2, '--kleur', 'blauw', '--noot', '-'],
    'Heidegger, §12.',
  );
  assert.equal(gewijzigd.code, 0, gewijzigd.stderr);
  assert.match(gewijzigd.stdout, /^Gewijzigd: 2 van 2 annotaties\./);
  assert.match(gewijzigd.stdout, new RegExp(`${eigen1}  sectie 1  blauw  noot: Heidegger, §12\\.`));
  for (const id of [eigen1, eigen2]) {
    const a = await staatEr(id);
    assert.equal(a?.kleur, 'blauw');
    assert.equal(a?.noot, 'Heidegger, §12.');
  }

  const wis = await lezer(['wijzig', eigen2, '--wis-noot', '--json']);
  assert.equal(wis.code, 0, wis.stderr);
  const wisJson = JSON.parse(wis.stdout) as {
    uitkomst: { ok: boolean; annotatie: { noot: null } }[];
  };
  assert.equal(wisJson.uitkomst[0]!.ok, true);
  assert.equal(wisJson.uitkomst[0]!.annotatie.noot, null);

  // Jaap's and the other agent's: 403 per id, the own one in the same call still goes through.
  const geweigerd = await lezer(['wijzig', vanJaap, eigen1, vanAnder, '--kleur', 'roze']);
  assert.equal(geweigerd.code, 2);
  assert.match(geweigerd.stdout, /^Gewijzigd: 1 van 3 annotaties\./);
  assert.match(
    geweigerd.stdout,
    new RegExp(`${vanJaap}  niet gelukt: Een agent wijzigt of verwijdert alleen zijn eigen`),
  );
  assert.match(geweigerd.stdout, new RegExp(`${vanAnder}  niet gelukt: Een agent wijzigt`));
  assert.equal((await staatEr(vanJaap))?.kleur, 'geel');
  assert.equal((await staatEr(vanJaap))?.noot, 'Van Jaap.');
  assert.equal((await staatEr(vanAnder))?.kleur, 'geel');
  assert.equal((await staatEr(eigen1))?.kleur, 'roze');

  const niets = await lezer(['wijzig', eigen1]);
  assert.equal(niets.code, 1);
  assert.match(niets.stderr, /wijzig vraagt --kleur, --noot of --wis-noot/);
  const geenId = await lezer(['verwijder', 'Agentboek']);
  assert.equal(geenId.code, 1);
  assert.match(geenId.stderr, /"agentboek" is geen annotatie-id/);

  // A reaction in the thread goes with the annotation.
  await lezer(['antwoord', eigen2, '--tekst', '-'], 'Zie ook §29.');
  const weg = await lezer(['verwijder', eigen2, vanJaap, vanAnder, eigen2]);
  assert.equal(weg.code, 2);
  assert.match(weg.stdout, /^Verwijderd: 1 van 3 annotaties, met hun draad\./);
  assert.match(weg.stdout, new RegExp(`${eigen2}  verwijderd`));
  assert.equal(await staatEr(eigen2), undefined);
  assert.ok(await staatEr(vanJaap));
  assert.ok(await staatEr(vanAnder));

  // Gone already: 404, exit code 1.
  const nogmaals = await lezer(['verwijder', eigen2, '--json']);
  assert.equal(nogmaals.code, 1);
  assert.deepEqual(JSON.parse(nogmaals.stdout), {
    uitkomst: [
      {
        id: eigen2,
        ok: false,
        fout: {
          code: 'niet_gevonden',
          bericht:
            'Deze annotatie bestaat niet (meer). Vraag de annotaties van het boek opnieuw op.',
        },
      },
    ],
  });
  // The other agent removes its own.
  const ander = await lezer(['verwijder', vanAnder], undefined, 'ander');
  assert.equal(ander.code, 0, ander.stderr);
  assert.equal(await staatEr(vanAnder), undefined);
});

test("MCP wijzig and verwijder: own marks yes, Jaap's no, with an error result (LZ-33)", async () => {
  const eigen = await markeerAls('proef', 'Het Dasein is');
  const vanJaap = await markeerAlsJaap('De cyborg is');
  const client = new Client({ name: 'proef', version: '1.0.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['src/cli.ts', 'mcp'],
      env: omgevingVoorAgent(),
      stderr: 'pipe',
    }),
  );
  const tekst = (r: unknown) => (r as { content: { text: string }[] }).content[0]!.text;
  try {
    const gewijzigd = await client.callTool({
      name: 'wijzig',
      arguments: { annotaties: [eigen], kleur: 'paars', noot: 'Zijn-in.' },
    });
    assert.equal(gewijzigd.isError, undefined, tekst(gewijzigd));
    assert.match(tekst(gewijzigd), /^Gewijzigd: 1 van 1 annotatie\./);
    assert.equal((await staatEr(eigen))?.kleur, 'paars');

    const niets = await client.callTool({ name: 'wijzig', arguments: { annotaties: [eigen] } });
    assert.equal(niets.isError, true);
    assert.match(tekst(niets), /wijzig vraagt kleur of noot/);

    const vreemd = await client.callTool({
      name: 'wijzig',
      arguments: { annotaties: [vanJaap], noot: '' },
    });
    assert.equal(vreemd.isError, true);
    assert.match(tekst(vreemd), /niet gelukt: Een agent wijzigt of verwijdert alleen zijn eigen/);
    assert.equal((await staatEr(vanJaap))?.noot, 'Van Jaap.');

    const weg = await client.callTool({
      name: 'verwijder',
      arguments: { annotaties: [eigen, vanJaap] },
    });
    assert.equal(weg.isError, true);
    assert.match(tekst(weg), /^Verwijderd: 1 van 2 annotaties/);
    assert.equal(await staatEr(eigen), undefined);
    assert.ok(await staatEr(vanJaap));
  } finally {
    await client.close();
  }
});

test('zet-inhoud and wis-inhoud through the CLI, zet_inhoud through the MCP (LZ-70)', async () => {
  const gezet = await lezer(
    ['zet-inhoud', 'Agentboek', '--koppen', '-'],
    JSON.stringify([
      { titel: 'Dasein', citaat: 'Het Dasein is' },
      { titel: 'Cyborg', niveau: 2, citaat: 'De cyborg is' },
    ]),
  );
  assert.equal(gezet.code, 0, gezet.stderr);
  assert.match(gezet.stdout, /^Inhoudsopgave gezet voor Agentboek: 2 koppen\./);
  assert.match(gezet.stdout, /- Dasein \[sectie 1\]\n  - Cyborg \[sectie 2\]/);
  assert.match((await lezer(['boek', 'Agentboek'])).stdout, /Inhoud \(eigen inhoudsopgave/);
  assert.equal((await lezer(['zet-inhoud', 'Agentboek', '--koppen', '-'], '[{')).code, 1);

  const client = new Client({ name: 'proef', version: '1.0.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['src/cli.ts', 'mcp'],
      env: omgevingVoorAgent(),
      stderr: 'pipe',
    }),
  );
  const tekst = (r: unknown) => (r as { content: { text: string }[] }).content[0]!.text;
  try {
    const mis = await client.callTool({
      name: 'zet_inhoud',
      arguments: { boek: 'Agentboek', koppen: [{ titel: 'Staat er niet' }] },
    });
    assert.equal(mis.isError, true);
    assert.match(tekst(mis), /1 van de 1 koppen klopt niet/);
    assert.match(tekst(mis), /citaat_niet_gevonden/);
    const goed = await client.callTool({
      name: 'zet_inhoud',
      arguments: { boek: 'Agentboek', koppen: [{ titel: 'Tweede hoofdstuk' }] },
    });
    assert.equal(goed.isError, undefined, tekst(goed));
  } finally {
    await client.close();
  }
  const gewist = await lezer(['wis-inhoud', 'Agentboek']);
  assert.equal(gewist.code, 0, gewist.stderr);
  assert.match(gewist.stdout, /^Agentboek heeft weer de inhoudsopgave uit het EPUB/);
});
