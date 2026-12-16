// The checks of LZ-62 against the real `claude`, locally or on the server, with exactly the
// arguments, environment and directory of a lookup (src/lib/server/opzoeken/zoeker.ts):
//
//   node --experimental-strip-types scripts/opzoeken-proef.ts init [model]
//     The init message (stream-json) of a lookup's claude: its tools and MCP servers must both be
//     empty. Only --output-format changes (json → stream-json, plus --verbose, which stream-json
//     needs); every other argument is zoekerArgumenten(model). Exit 1 when anything is offered.
//
//   node --experimental-strip-types scripts/opzoeken-proef.ts meet [model...]
//     The five terms of the brief through the real prompt, once per model (default haiku and
//     sonnet), with duration and answer as a Markdown table.
//
// The example sentences are written for this script, not taken from a book.
import { join } from 'node:path';
import { leesInit, streamArgumenten } from '../src/lib/server/claude-controle.ts';
import { maakOpzoekprompt } from '../src/lib/server/opzoeken/prompt.ts';
import {
  antwoordUit,
  zoekerArgumenten,
  zoekerOptiesUitOmgeving,
} from '../src/lib/server/opzoeken/zoeker.ts';
import { draai, inMap } from '../src/lib/server/proces.ts';

const o = zoekerOptiesUitOmgeving();
const env = { PATH: o.env.PATH, HOME: o.env.HOME };

async function claude(args: string[], prompt: string, tijdMs = 60_000) {
  return inMap(join(o.map, `proef-${process.pid}-${Date.now()}`), (map) =>
    draai({
      bin: o.claude,
      args,
      env,
      map,
      invoer: prompt,
      tijdMs,
      nadoodMs: o.nadoodMs,
      stdoutMax: 4 * 1024 * 1024,
    }),
  );
}

const PROEVEN = [
  {
    soort: 'Nederlands woord',
    voor: 'Toen de boot de haven uit voer, hing er een zekere',
    selectie: 'weemoed',
    na: 'over de kade, alsof iedereen iets kwijtraakte dat hij nooit had gehad.',
    boek: { titel: 'Proefzinnen', auteur: '', taal: 'nl' },
  },
  {
    soort: 'Engels woord',
    voor: 'The automaton smiled at the guests, and the effect was',
    selectie: 'uncanny',
    na: ': familiar and strange at once, like a face remembered from a dream.',
    boek: { titel: 'Test sentences', auteur: '', taal: 'en' },
  },
  {
    soort: 'Duits woord',
    voor: 'Tegenover de techniek stelt Heidegger een houding die hij',
    selectie: 'Gelassenheit',
    na: 'noemt: de dingen gebruiken zonder je erdoor te laten opeisen.',
    boek: { titel: 'Proefzinnen', auteur: '', taal: 'nl' },
  },
  {
    soort: 'Latijn',
    voor: 'Spinoza noemt het streven van elk ding om in zijn bestaan te volharden zijn',
    selectie: 'conatus',
    na: ', en dat streven is volgens hem het wezen van dat ding zelf.',
    boek: { titel: 'Proefzinnen', auteur: '', taal: 'nl' },
  },
  {
    soort: 'Filosofische vakterm',
    voor: 'In Hegel’s logic every concept passes through its own negation, and this',
    selectie: 'sublation',
    na: 'both cancels and preserves what came before, lifting it to a higher unity.',
    boek: { titel: 'Test sentences', auteur: '', taal: 'en' },
  },
];

async function init(model: string): Promise<number> {
  const args = streamArgumenten(zoekerArgumenten(model));
  const afloop = await claude(args, 'Zeg alleen: ok.');
  const bericht = leesInit(afloop.stdout);
  if (!bericht || !Array.isArray(bericht.tools) || !Array.isArray(bericht.mcp_servers)) {
    console.error(`geen init-bericht (exit ${afloop.code}): ${afloop.stderr}`);
    return 1;
  }
  const tools = bericht.tools;
  const mcp = bericht.mcp_servers;
  console.log(`claude ${args.map((a) => (a === '' ? '""' : a)).join(' ')}`);
  console.log(`omgeving: ${Object.keys(env).join(', ')}`);
  console.log(
    JSON.stringify(
      {
        claude_code_version: bericht.claude_code_version,
        model: bericht.model,
        permissionMode: bericht.permissionMode,
        tools,
        mcp_servers: mcp,
        slash_commands: bericht.slash_commands,
        skills: bericht.skills,
        plugins: bericht.plugins,
        agents: bericht.agents,
      },
      null,
      2,
    ),
  );
  if (tools.length || mcp.length) {
    console.error(`NIET LEEG: ${tools.length} tools, ${mcp.length} MCP-servers`);
    return 1;
  }
  console.log(`ok: 0 tools, 0 MCP-servers (exit ${afloop.code})`);
  return 0;
}

async function meet(modellen: string[]): Promise<number> {
  console.log('| model | soort | selectie | duur | antwoord |');
  console.log('| --- | --- | --- | --- | --- |');
  for (const model of modellen)
    for (const p of PROEVEN) {
      const begin = Date.now();
      const afloop = await claude(
        zoekerArgumenten(model),
        maakOpzoekprompt({
          boek: p.boek,
          sectie: null,
          selectie: p.selectie,
          voor: p.voor,
          na: p.na,
        }),
        o.tijdMs,
      );
      const duur = ((Date.now() - begin) / 1000).toFixed(1).replace('.', ',');
      const tekst = antwoordUit(afloop) ?? `(geen antwoord: exit ${afloop.code})`;
      console.log(
        `| ${model} | ${p.soort} | ${p.selectie} | ${duur} s | ${tekst.replaceAll('\n', '<br>').replaceAll('|', '\\|')} |`,
      );
    }
  return 0;
}

const [opdracht, ...rest] = process.argv.slice(2);
if (opdracht === 'init') process.exitCode = await init(rest[0] ?? o.model);
else if (opdracht === 'meet')
  process.exitCode = await meet(rest.length ? rest : ['haiku', 'sonnet']);
else {
  console.error('gebruik: opzoeken-proef.ts init [model] | meet [model...]');
  process.exitCode = 2;
}
