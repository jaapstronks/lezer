// The MCP tools of lezer (docs/reference/agent-tools.md § MCP-tools), shared by the MCP server
// (src/lib/mcp.ts) and the question worker (src/lib/server/vraag/werker.ts), which allows
// exactly the task tools to its agent and nothing else.
export const ALLE_TOOLS = [
  'boeken',
  'prullenbak',
  'verwijder_boek',
  'herstel_boek',
  'boek',
  'lees',
  'zoek',
  'markeer',
  'wijzig',
  'verwijder',
  'annotaties',
  'bladwijzers',
  'antwoord',
  'open',
  'zet_inhoud',
  'wis_inhoud',
];

/** What the agent of one question may do: read its book, answer in its thread. */
export const TAAK_TOOLS = ['boek', 'lees', 'zoek', 'annotaties', 'antwoord'];

/** What the agent of a contents task may do (LZ-72): read its book, set its contents. */
export const INHOUDTAAK_TOOLS = ['boek', 'lees', 'zoek', 'zet_inhoud'];
