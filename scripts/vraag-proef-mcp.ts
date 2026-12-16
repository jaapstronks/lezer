// The same tool definitions as a task's MCP, with a synthetic holder and no live API: that of a
// question, or with the argument `inhoud` that of a contents task (LZ-72).
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { maakServer } from '../src/lib/mcp.ts';

const server = maakServer(
  { origin: 'http://127.0.0.1:0', token: 'proef', agent: 'vraag' },
  process.argv[2] === 'inhoud'
    ? { houder: 'inhoudtaak', naam: 'inhoud', boek_id: 'proef' }
    : { houder: 'taak', naam: 'vraag', boek_id: 'proef', annotatie_id: 'proef' },
);
await server.connect(new StdioServerTransport());
