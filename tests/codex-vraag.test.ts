import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { test } from 'node:test';
import { codexArgumenten, codexOmgeving } from '../src/lib/server/vraag/codex.ts';
import { TAAK_TOOLS } from '../src/lib/tools.ts';

test('Codex uses only the task MCP and reads the private prompt on stdin', () => {
  const args = codexArgumenten('gpt-6.2-sol', { node: '/bin/node', cli: '/a b/cli.ts' });
  assert.equal(args[0], 'exec');
  assert.equal(args.at(-1), '-');
  assert.equal(args[args.indexOf('--model') + 1], 'gpt-6.2-sol');
  assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only');
  for (const flag of ['--ignore-user-config', '--ignore-rules', '--ephemeral', '--json'])
    assert.ok(args.includes(flag), flag);
  for (const functie of ['shell_tool', 'code_mode_host', 'apps', 'plugins', 'hooks'])
    assert.ok(
      args.some((arg, i) => arg === '--disable' && args[i + 1] === functie),
      functie,
    );
  assert.deepEqual(
    args.filter((arg) => arg.startsWith('mcp_servers.')),
    [
      'mcp_servers.lezer.command="/bin/node"',
      'mcp_servers.lezer.args=["/a b/cli.ts","mcp"]',
      'mcp_servers.lezer.env_vars=["LEZER_URL","LEZER_TOKEN","LEZER_AGENT"]',
      `mcp_servers.lezer.enabled_tools=${JSON.stringify(TAAK_TOOLS)}`,
      'mcp_servers.lezer.required=true',
      'mcp_servers.lezer.omit_tools_from=["deferred","code_mode"]',
      'mcp_servers.lezer.default_tools_approval_mode="approve"',
    ],
  );
});

test('Codex loads the bundled model metadata with shell and collaborative tool modes off', () => {
  const args = codexArgumenten('gpt-6.2-sol', { node: '/bin/node', cli: '/app/cli.ts' });
  const catalogus = args.find((arg) => arg.startsWith('model_catalog_json='));
  assert.ok(catalogus);
  const pad: string = JSON.parse(catalogus.slice('model_catalog_json='.length));
  assert.ok(isAbsolute(pad));
  const { models } = JSON.parse(readFileSync(pad, 'utf8'));
  assert.deepEqual(models.map((model: { slug: string }) => model.slug).sort(), [
    'gpt-6.2-astra',
    'gpt-6.2-sol',
  ]);
  for (const model of models) {
    assert.equal(model.shell_type, 'disabled');
    assert.equal(model.node_repl_disabled, true);
    assert.deepEqual(model.experimental_supported_tools, []);
    assert.equal(model.tool_mode, undefined);
    assert.equal(model.multi_agent_version, undefined);
    assert.equal(model.default_reasoning_level, 'low');
    assert.deepEqual(
      model.supported_reasoning_levels.map((level: { effort: string }) => level.effort),
      ['low', 'medium', 'high', 'xhigh', 'max'],
    );
  }
});

test('Codex gets the existing login location and only the task credentials', () => {
  const env = {
    PATH: '/bin',
    HOME: '/home/lezer',
    OPENAI_API_KEY: 'niet doorgeven',
    LEZER_PAIR_TOKEN: 'niet doorgeven',
  };
  const mcp = { LEZER_URL: 'http://127.0.0.1:8803', LEZER_TOKEN: 'taak', LEZER_AGENT: 'vraag' };
  assert.deepEqual(codexOmgeving(env, '/run/lezer/taak', mcp), {
    PATH: '/bin',
    HOME: '/run/lezer/taak',
    CODEX_HOME: '/home/lezer/.codex',
    ...mcp,
  });
});
