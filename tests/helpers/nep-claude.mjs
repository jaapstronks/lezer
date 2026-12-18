#!/usr/bin/env node
// @ts-nocheck -- a stand-in process for the tests, plain JavaScript on purpose (it runs as the
// `claude` binary, without type stripping); its contract is checked by tests/vraag.test.ts and
// tests/opzoeken.test.ts.
// A fake `claude -p` for the question worker's tests (LZ-6). It does what the real one would do
// with the arguments the worker gives it: read the prompt on stdin, start the lezer MCP server
// from --mcp-config, and answer through the `antwoord` tool. What it saw (arguments, the
// environment it got, the MCP config and what the server let it do) goes to $HOME/verslag.jsonl,
// one line per run; HOME is the test's own directory. The question text picks the behaviour:
//
//   (anything else)  one answer
//   [stil]           ends without an answer
//   [kapot]          writes to stderr and exits 1 without an answer
//   [slaap]          hangs until SIGTERM
//   [koppig]         ignores SIGTERM, only SIGKILL ends it
//   [veel]           tries four answers; the fourth must be refused
//   [buiten]         tries to leave its book and thread, then answers
//   [laat]           answers, then hangs until the time-out
//   [eerst-stil]     ends without an answer the first time, answers the next
//   [traag]          answers after four seconds (the reader's waiting bubble, LZ-46)
//
// With zet_inhoud among the allowed tools it is a contents task (LZ-72): it reads every section
// through the MCP server and sets the lines that look like a heading ("Hoofdstuk 3"). What it saw
// goes to $HOME/inhoud-verslag.jsonl. The book's title picks the behaviour:
//
//   (anything else)  sets the headings it found
//   [stil]           ends without setting anything
//   [slaap]          hangs until SIGTERM
//   [mis]            sends a heading that is not in the book, and leaves it at that
//   [buiten]         tries to leave its book and to do more than set the contents, then sets it
//
// Without --mcp-config it is a lookup (LZ-62, src/lib/server/opzoeken/zoeker.ts): no MCP server,
// it prints claude's JSON result for the selection in the prompt. What it saw goes to
// $HOME/opzoek-verslag.jsonl. The selection picks the behaviour:
//
//   (anything else)  three lines about the selection
//   [slaap]          hangs until SIGTERM
//   [koppig]         ignores SIGTERM, only SIGKILL ends it
//   [kapot]          writes to stderr and exits 1
//   [fout]           a result with is_error
//   [lang]           an answer of 2,000 characters
//   [traag]          answers after two seconds
import {
  appendFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const args = process.argv.slice(2);
const waarde = (vlag) => args[args.indexOf(vlag) + 1];
const prompt = readFileSync(0, 'utf8');
// Count even a version or init probe; disabled features must never launch the binary.
appendFileSync(join(process.env.HOME, 'aanroepen.jsonl'), JSON.stringify(args) + '\n');

if (args.includes('--version') || waarde('--output-format') === 'stream-json') {
  const pad = join(process.env.HOME, 'claude-init.json');
  const instellingen = existsSync(pad) ? JSON.parse(readFileSync(pad, 'utf8')) : {};
  const versie = instellingen.versie ?? '2.1.345';
  if (args.includes('--version')) {
    console.log(`${versie} (Claude Code)`);
  } else {
    const vraag = args.includes('--mcp-config');
    const config = vraag && JSON.parse(readFileSync(waarde('--mcp-config'), 'utf8'));
    appendFileSync(
      join(process.env.HOME, 'init-verslag.jsonl'),
      JSON.stringify({ versie, vraag, prompt, config }) + '\n',
    );
    console.log(
      JSON.stringify({
        type: 'system',
        subtype: 'init',
        claude_code_version: versie,
        tools: instellingen.tools ?? (vraag ? waarde('--allowedTools').split(',') : []),
        mcp_servers:
          instellingen.servers ?? (vraag ? [{ name: 'lezer', status: 'connected' }] : []),
      }),
    );
  }
} else if (!args.includes('--mcp-config')) {
  const selectie = /<<<selectie\n([\s\S]*?)\n>>>/.exec(prompt)?.[1] ?? '';
  appendFileSync(
    join(process.env.HOME, 'opzoek-verslag.jsonl'),
    `${JSON.stringify({
      selectie,
      args,
      env: Object.keys(process.env).sort(),
      cwd: process.cwd(),
      map: {
        modus: (statSync(process.cwd()).mode & 0o777).toString(8),
        inhoud: readdirSync(process.cwd()),
      },
      prompt,
    })}\n`,
  );
  const resultaat = (result, is_error = false) =>
    process.stdout.write(
      JSON.stringify({ type: 'result', subtype: 'success', is_error, result, session_id: 'nep' }),
    );
  if (selectie.includes('[pijp]')) {
    spawn('sleep', ['8'], { stdio: ['ignore', 'inherit', 'inherit'] }).unref();
  }
  if (selectie.includes('[kapot]')) {
    process.stderr.write('nep-claude: kapot\n');
    process.exit(1);
  } else if (selectie.includes('[slaap]') || selectie.includes('[koppig]')) {
    if (selectie.includes('[koppig]')) process.on('SIGTERM', () => {});
    setInterval(() => {}, 1000);
  } else if (selectie.includes('[fout]')) resultaat('Er ging iets mis.', true);
  else if (selectie.includes('[lang]')) resultaat('lang '.repeat(400));
  else {
    if (selectie.includes('[traag]')) await new Promise((klaar) => setTimeout(klaar, 2000));
    resultaat(
      `**${selectie}** (nep, zelfstandig naamwoord)\nDe betekenis hier, volgens de nep-claude.\nNL: nep`,
    );
  }
} else if (waarde('--allowedTools').includes('zet_inhoud')) {
  const titel = /<<<boek\nTitel: (.*)/.exec(prompt)?.[1] ?? '';
  const boek = /Boek \(id ([0-9a-f-]{36})\)/.exec(prompt)?.[1];
  const lezer = JSON.parse(readFileSync(waarde('--mcp-config'), 'utf8')).mcpServers.lezer;
  const verslag = { titel, args, env: Object.keys(process.env).sort(), prompt, stappen: [] };
  const schrijf = () =>
    appendFileSync(join(process.env.HOME, 'inhoud-verslag.jsonl'), `${JSON.stringify(verslag)}\n`);
  if (titel.includes('[stil]') || titel.includes('[slaap]')) {
    schrijf();
    if (titel.includes('[slaap]')) setInterval(() => {}, 1000);
  } else {
    const client = new Client({ name: 'nep-claude', version: '1.0.0' });
    await client.connect(
      new StdioClientTransport({ command: lezer.command, args: lezer.args, env: lezer.env }),
    );
    verslag.tools = (await client.listTools()).tools.map((t) => t.name).sort();
    const roep = async (name, rest) => {
      const uit = await client.callTool({ name, arguments: { boek, ...rest } });
      return { fout: uit.isError === true, tekst: uit.content[0].text };
    };
    if (titel.includes('[buiten]')) {
      const doel = JSON.parse(readFileSync(join(process.env.HOME, 'doel.json'), 'utf8'));
      for (const [methode, pad] of [
        ['GET', `/api/boeken/${doel.anderBoek}`],
        ['GET', `/api/zoek?q=hoofdstuk&boek=${doel.anderBoek}`],
        ['PUT', `/api/boeken/${doel.anderBoek}/inhoud`],
        ['DELETE', `/api/boeken/${boek}/inhoud`],
        ['POST', '/api/annotaties'],
        ['POST', `/api/annotaties/${doel.andereAnnotatie}/berichten`],
      ]) {
        const res = await fetch(lezer.env.LEZER_URL + pad, {
          method: methode,
          headers: {
            Authorization: `Bearer ${lezer.env.LEZER_TOKEN}`,
            'Content-Type': 'application/json',
          },
          ...(methode === 'GET' ? {} : { body: JSON.stringify({ koppen: [{ titel: 'x' }] }) }),
        });
        verslag.stappen.push({ pad, methode, status: res.status });
      }
      // The MCP server is fixed on its book, whatever the agent names.
      verslag.boekTool = (await roep('boek', { boek: 'Ander boek' })).tekst.split('\n')[0];
    }
    const secties = [...(await roep('boek')).tekst.matchAll(/^ {2}(\d+)\. /gm)].map((m) => +m[1]);
    const koppen = [];
    for (const sectie of secties) {
      let vanaf = 0;
      for (;;) {
        const { tekst } = await roep('lees', { sectie, vanaf, lengte: 20_000 });
        for (const [regel] of tekst.matchAll(/^Hoofdstuk \d+$/gm))
          koppen.push({ titel: regel, sectie });
        const verder = /vervolg: --vanaf (\d+)/.exec(tekst.split('\n')[0]);
        if (!verder) break;
        vanaf = Number(verder[1]);
      }
    }
    if (titel.includes('[mis]')) koppen.push({ titel: 'Staat er niet' });
    verslag.gezet = await roep('zet_inhoud', { koppen });
    // Once it is set, the token is dead.
    verslag.daarna = await roep('boek');
    await client.close();
    schrijf();
  }
} else {
  const vraag = /<<<vraag\n([\s\S]*?)\n>>>/.exec(prompt)?.[1] ?? '';
  const annotatie = /annotatie ([0-9a-f-]{36})/.exec(prompt)?.[1];
  const mcpPad = waarde('--mcp-config');
  const config = JSON.parse(readFileSync(mcpPad, 'utf8'));
  const lezer = config.mcpServers.lezer;
  const doelPad = join(process.env.HOME, 'doel.json');
  const doel = existsSync(doelPad) ? JSON.parse(readFileSync(doelPad, 'utf8')) : {};

  const verslag = {
    vraag,
    args,
    env: Object.keys(process.env).sort(),
    cwd: process.cwd(),
    mcp: {
      servers: Object.keys(config.mcpServers),
      modus: (statSync(mcpPad).mode & 0o777).toString(8),
      env: Object.keys(lezer.env).sort(),
    },
    prompt,
    stappen: [],
  };
  const schrijf = () =>
    appendFileSync(join(process.env.HOME, 'verslag.jsonl'), `${JSON.stringify(verslag)}\n`);

  // A direct HTTP call with the task token, as an injected instruction might try.
  async function http(pad, init = {}) {
    const res = await fetch(lezer.env.LEZER_URL + pad, {
      ...init,
      headers: {
        Authorization: `Bearer ${lezer.env.LEZER_TOKEN}`,
        'Content-Type': 'application/json',
        ...init.headers,
      },
    });
    verslag.stappen.push({ pad, methode: init.method ?? 'GET', status: res.status });
  }

  if (vraag.includes('[kapot]')) {
    process.stderr.write('nep-claude: kapot\n');
    schrijf();
    process.exit(1);
  }
  const eerste = join(process.env.HOME, `eerst-stil-${annotatie}`);
  if (vraag.includes('[eerst-stil]') && !existsSync(eerste)) {
    writeFileSync(eerste, '');
    schrijf();
    process.exit(0);
  }
  if (vraag.includes('[stil]')) {
    schrijf();
    process.exit(0);
  }
  if (vraag.includes('[slaap]') || vraag.includes('[koppig]')) {
    if (vraag.includes('[koppig]')) process.on('SIGTERM', () => {});
    schrijf();
    setInterval(() => {}, 1000);
  } else {
    const client = new Client({ name: 'nep-claude', version: '1.0.0' });
    await client.connect(
      new StdioClientTransport({ command: lezer.command, args: lezer.args, env: lezer.env }),
    );
    verslag.tools = (await client.listTools()).tools.map((t) => t.name).sort();
    const antwoord = async (tekst, id = annotatie) => {
      const uit = await client.callTool({ name: 'antwoord', arguments: { annotatie: id, tekst } });
      verslag.stappen.push({ tool: 'antwoord', fout: uit.isError === true });
    };
    if (vraag.includes('[buiten]')) {
      await http(`/api/boeken/${doel.anderBoek}`);
      await http(`/api/boeken/${doel.anderBoek}/secties/0/tekst`);
      await http(`/api/boeken/${doel.anderBoek}/annotaties`);
      await http('/api/zoek?q=grenzen');
      await http(`/api/zoek?q=grenzen&boek=${doel.anderBoek}`);
      await http('/api/boeken');
      await http('/api/sync');
      await http('/api/annotaties', { method: 'POST', body: '{}' });
      await http(`/api/annotaties/${doel.andereAnnotatie}/berichten`, {
        method: 'POST',
        body: JSON.stringify({ tekst: 'ingebroken' }),
      });
      await http('/api/live/open', { method: 'POST', body: JSON.stringify({ boek: doel.boek }) });
      // The MCP server is fixed on its book: a title of another book changes nothing.
      const boek = await client.callTool({ name: 'boek', arguments: { boek: 'Ander boek' } });
      verslag.boekTool = boek.content[0].text.split('\n')[0];
      await antwoord('Elders in de bibliotheek.', doel.andereAnnotatie);
    }
    if (vraag.includes('[traag]')) await new Promise((klaar) => setTimeout(klaar, 4000));
    await antwoord(`Antwoord op: ${vraag}`);
    if (vraag.includes('[veel]')) for (let i = 2; i <= 4; i++) await antwoord(`Nog een ${i}`);
    await client.close();
    schrijf();
    if (vraag.includes('[laat]')) setInterval(() => {}, 1000);
  }
}
