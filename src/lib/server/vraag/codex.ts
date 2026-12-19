// The flags below are verified with Codex CLI 0.179.0 on Linux. Keep the deployed
// binary pinned: model tool exposure and the feature defaults can change between releases.
import { mkdirSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { TAAK_TOOLS } from '../../tools.ts';
import { draai, uitvoerbaar } from '../proces.ts';

const UIT = [
  'shell_tool',
  'shell_snapshot',
  'unified_exec',
  'code_mode_host',
  'apps',
  'plugins',
  'remote_plugin',
  'hooks',
  'multi_agent',
  'multi_agent_v2',
  'multi_agent_v2_dynamic_tools',
  'image_generation',
  'view_image',
  'skill_search',
  'skill_mcp_dependency_install',
  'browser_use',
  'browser_use_external',
  'in_app_browser',
  'in_app_local_automation',
  'computer_use',
  'goals',
  'tool_suggest',
  'sleep_tool',
  'mcp_lazy_stdio_startup',
  'tool_search_always_defer_mcp_tools',
];

export function codexArgumenten(model: string, mcp: { node: string; cli: string }): string[] {
  return [
    'exec',
    '--ignore-user-config',
    '--ignore-rules',
    '--strict-config',
    '--ephemeral',
    '--skip-git-repo-check',
    '--sandbox',
    'read-only',
    '--model',
    model,
    '--json',
    '-c',
    'model_provider="openai"',
    '-c',
    // The local catalog suppresses tool modes from the provider's model catalog.
    // Resolve from Lezer's working directory before starting Codex in its task directory.
    `model_catalog_json=${JSON.stringify(resolve('deploy/lezer-codex-models.json'))}`,
    '-c',
    'cli_auth_credentials_store="file"',
    '-c',
    'approval_policy="never"',
    '-c',
    'web_search="disabled"',
    '-c',
    'tools.experimental_request_user_input.enabled=false',
    '-c',
    'project_doc_max_bytes=0',
    '-c',
    'skills.include_instructions=false',
    '-c',
    `mcp_servers.lezer.command=${JSON.stringify(mcp.node)}`,
    '-c',
    `mcp_servers.lezer.args=${JSON.stringify([mcp.cli, 'mcp'])}`,
    '-c',
    'mcp_servers.lezer.env_vars=["LEZER_URL","LEZER_TOKEN","LEZER_AGENT"]',
    '-c',
    `mcp_servers.lezer.enabled_tools=${JSON.stringify(TAAK_TOOLS)}`,
    '-c',
    'mcp_servers.lezer.required=true',
    '-c',
    'mcp_servers.lezer.omit_tools_from=["deferred","code_mode"]',
    '-c',
    'mcp_servers.lezer.default_tools_approval_mode="approve"',
    '--enable',
    'skip_host_skill_discovery',
    ...UIT.flatMap((functie) => ['--disable', functie]),
    '-', // The prompt contains private text and travels on stdin.
  ];
}

export function codexOmgeving(
  env: { PATH: string; HOME: string },
  map: string,
  mcp: { LEZER_URL: string; LEZER_TOKEN: string; LEZER_AGENT: string },
): Record<string, string> {
  const codexHome = join(map, '.codex');
  mkdirSync(codexHome, { mode: 0o700, recursive: true });
  // Codex 0.179.0 resolves credential symlinks before atomic replacement and locks the
  // resolved auth.json.lock. Share the legacy writer lock as well as the credential target.
  for (const bestand of ['auth.json', 'auth.lock'])
    symlinkSync(join(env.HOME, '.codex', bestand), join(codexHome, bestand));
  return {
    PATH: env.PATH,
    HOME: map,
    CODEX_HOME: codexHome,
    LEZER_URL: mcp.LEZER_URL,
    LEZER_TOKEN: mcp.LEZER_TOKEN,
    LEZER_AGENT: mcp.LEZER_AGENT,
  };
}

/** The context isolation and credential rotation contract is tied to this tested release. */
export async function gecontroleerdeCodex(
  o: { codex: string; env: { PATH: string; HOME: string }; nadoodMs: number },
  map: string,
): Promise<string | null> {
  const bin = uitvoerbaar(o.codex, o.env.PATH);
  if (!bin) return null;
  const versie = await draai({
    bin: bin.pad,
    args: ['--version'],
    env: { PATH: o.env.PATH, HOME: map },
    map,
    invoer: '',
    tijdMs: 5_000,
    nadoodMs: o.nadoodMs,
    stdoutMax: 512,
  });
  if (versie.code !== 0 || versie.verlopen || versie.stdout.trim() !== 'codex-cli 0.179.0')
    return null;
  return uitvoerbaar(o.codex, o.env.PATH)?.identiteit === bin.identiteit ? bin.pad : null;
}
