// A lookup (LZ-62): `claude -p` explains a word, term or sentence with the text around it. Unlike
// the question worker it gets no tools and no MCP server at all (no --mcp-config, no
// --allowedTools, `--tools ""` and --strict-mcp-config). It runs as the user of the server process in
// an empty directory of its own with only PATH and HOME, at most two at a time, for at most 20 s.
// Nothing is stored: no row, no message, no push. The journal gets one line per lookup with
// duration, model, outcome and lengths, never the selection, the context or the answer.
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { GRENZEN } from '../../grenzen.ts';
import { gecontroleerdeClaude } from '../claude-controle.ts';
import { CLAUDE_SETTINGS, claudeInvoer } from '../claude-invoer.ts';
import { claudeBin, draai, inMap, procesOmgeving, runtimeMap, type Afloop } from '../proces.ts';
import { leesModellen } from '../config.ts';

export interface ZoekerOpties {
  claude: string;
  /** The model `standaard` stands for: LEZER_OPZOEK_MODEL; empty disables lookups. */
  model: string;
  /** Parent of the directory per lookup. */
  map: string;
  env: { PATH: string; HOME: string };
  tijdMs: number;
  nadoodMs: number;
  tegelijk: number;
}

export function zoekerOptiesUitOmgeving(
  env: Record<string, string | undefined> = process.env,
): ZoekerOpties {
  return {
    claude: claudeBin(env),
    model: leesModellen(env).opzoeken,
    map: runtimeMap(env, 'lezer-opzoeken', 'lookup directories'),
    env: procesOmgeving(env),
    tijdMs: GRENZEN.opzoekTijdMs,
    nadoodMs: GRENZEN.opzoekNadoodMs,
    tegelijk: GRENZEN.opzoekTegelijk,
  };
}

/** Exactly what a lookup's `claude` gets: no tool, no MCP server, nothing kept. */
export function zoekerArgumenten(model: string): string[] {
  return [
    '-p',
    '--restricted',
    '--tools',
    '',
    '--strict-mcp-config',
    '--settings',
    CLAUDE_SETTINGS,
    '--no-session-persistence',
    '--disable-slash-commands',
    '--output-format',
    'json',
    '--model',
    model,
  ];
}

export function controleerZoeker(o: ZoekerOpties, model = o.model): Promise<string | null> {
  if (!o.model || !model) return Promise.resolve(null);
  return gecontroleerdeClaude(o, {
    functie: 'opzoeken',
    model,
    argumenten: () => zoekerArgumenten(model),
    tools: [],
    servers: [],
  });
}

export type Opzoekuitkomst =
  | { status: 'ok'; tekst: string }
  | { status: 'vol' }
  | { status: 'fout'; reden: 'timeout' | 'mislukt' };

let ingesteld: ZoekerOpties | null = null;

/** The settings of this server process, read from its environment once. */
export function zoekerOpties(): ZoekerOpties {
  return (ingesteld ??= zoekerOptiesUitOmgeving());
}

/** Tests only: other settings (a fake claude, a short time limit), or null for the environment. */
export function zetZoekerOpties(o: ZoekerOpties | null): void {
  ingesteld = o;
}

let bezig = 0;

// The JSON of `--output-format json` is a few kB; a bigger one is not an answer.
const STDOUT_MAX = 256 * 1024;

/** The answer from claude's JSON result, cleaned for the card: plain text, at most 600 chars. */
export function antwoordUit(afloop: Afloop, prompt = ''): string | null {
  if (afloop.code !== 0 || afloop.verlopen) return null;
  let uit: unknown;
  try {
    uit = JSON.parse(afloop.stdout);
  } catch {
    return null;
  }
  if (!uit || typeof uit !== 'object') return null;
  const r = uit as { is_error?: unknown; result?: unknown };
  if (r.is_error !== false || typeof r.result !== 'string') return null;
  const resultaat = prompt.includes('@') ? r.result.replaceAll('＠', '@') : r.result;
  const tekst = resultaat
    // Markdown is asked against, but a model may still bold the first line.
    .replace(/\*\*|__|`/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
  if (!tekst) return null;
  const max = GRENZEN.opzoekAntwoordTekens;
  return tekst.length > max ? `${tekst.slice(0, max - 1).trimEnd()}…` : tekst;
}

const log = (velden: Record<string, unknown>) =>
  console.error(JSON.stringify({ level: 'info', bron: 'opzoeken', ...velden }));

/**
 * Looks up with `claude`. `vol` at once when `tegelijk` lookups are running already; the place is
 * taken before anything is awaited, so two requests cannot both get the last one.
 */
export async function zoekOp(
  o: ZoekerOpties,
  vraag: { prompt: string; model: string; selectieTekens: number; contextTekens: number },
): Promise<Opzoekuitkomst> {
  if (!o.model || !vraag.model) return { status: 'fout', reden: 'mislukt' };
  const lengtes = {
    model: vraag.model,
    selectie_tekens: vraag.selectieTekens,
    context_tekens: vraag.contextTekens,
  };
  if (bezig >= o.tegelijk) {
    log({ ...lengtes, uitkomst: 'vol' });
    return { status: 'vol' };
  }
  bezig++;
  const begin = Date.now();
  let afloop: Afloop | null = null;
  let uitkomst: Opzoekuitkomst;
  try {
    const bin = await controleerZoeker(o, vraag.model);
    if (bin) {
      afloop = await inMap(join(o.map, randomUUID()), (map) =>
        draai({
          bin,
          args: zoekerArgumenten(vraag.model),
          env: { PATH: o.env.PATH, HOME: o.env.HOME },
          map,
          invoer: claudeInvoer(vraag.prompt),
          tijdMs: o.tijdMs,
          nadoodMs: o.nadoodMs,
          stdoutMax: STDOUT_MAX,
        }),
      );
    }
    const tekst = afloop && antwoordUit(afloop, vraag.prompt);
    uitkomst = afloop?.verlopen
      ? { status: 'fout', reden: 'timeout' }
      : tekst === null
        ? { status: 'fout', reden: 'mislukt' }
        : { status: 'ok', tekst };
  } catch {
    uitkomst = { status: 'fout', reden: 'mislukt' };
  } finally {
    bezig--;
  }
  log({
    ...lengtes,
    uitkomst: uitkomst.status === 'fout' ? uitkomst.reden : uitkomst.status,
    duur_ms: Date.now() - begin,
    exit: afloop?.code ?? null,
    signaal: afloop?.signaal ?? null,
    antwoord_tekens: uitkomst.status === 'ok' ? uitkomst.tekst.length : 0,
  });
  return uitkomst;
}
