// The flags below are verified with Codex CLI 0.172.0 on Linux. Keep the deployed
// binary pinned: model tool exposure and the feature defaults can change between releases.
import { join, resolve } from 'node:path';
import { TAAK_TOOLS } from '../../tools.ts';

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
  return {
    PATH: env.PATH,
    HOME: map,
    // Use the existing ChatGPT login in place. Copying or symlinking the credentials
    // would break rotation. The user's config and rules are disabled by the arguments.
    CODEX_HOME: join(env.HOME, '.codex'),
    LEZER_URL: mcp.LEZER_URL,
    LEZER_TOKEN: mcp.LEZER_TOKEN,
    LEZER_AGENT: mcp.LEZER_AGENT,
  };
}
