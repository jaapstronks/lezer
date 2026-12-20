// The worker of the question flow (docs/reference/agent-tools.md § Vraagflow). It lives in the
// server process, runs one task at a time, oldest first, and starts the selected CLI for it with only
// the lezer MCP: a server that knows the task token and can read this book and answer in this
// thread, nothing else (no built-in tools, no shell, no other MCP servers, no user settings, no
// skills or slash commands).
// The contents task of an imported book (LZ-72) goes the same way, with its own token and tools:
// read this book, set its contents. It has a queue of its own, so a question Jaap asks does not
// wait for an agent that is going through a whole book.
// Hard time limit, then SIGTERM and SIGKILL. The token, the temporary directory and the MCP
// config go away whatever happened; stderr goes cut off to the journal, never into the thread.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { teksten } from '../../../i18n/taal.ts';
import { GRENZEN } from '../../grenzen.ts';
import { annotatieLink } from '../../links.ts';
import { INHOUDTAAK_TOOLS, TAAK_TOOLS } from '../../tools.ts';
import { INHOUDTAAK_NAAM, TAAK_NAAM } from '../auth.ts';
import { isCodexmodel, leesModellen } from '../config.ts';
import { gecontroleerdeClaude } from '../claude-controle.ts';
import { CLAUDE_SETTINGS, claudeInvoer } from '../claude-invoer.ts';
import { maakInhoudprompt } from '../inhoudtaak/prompt.ts';
import {
  herstelInhoud,
  inhoudcontext,
  pakInhoudtaak,
  sluitInhoud,
  type Inhoudtaak,
  type InhoudReden,
} from '../inhoudtaak/taken.ts';
import { claudeBin, draai, inMap, procesOmgeving, runtimeMap, type Afloop } from '../proces.ts';
import { codexArgumenten, codexOmgeving, gecontroleerdeCodex } from './codex.ts';
import { maakPrompt } from './prompt.ts';
import { herstel, pakVolgende, sluit, vraagcontext, type Reden, type Taak } from './taken.ts';
import { hangAanBel } from './wekker.ts';

export interface WerkerOpties {
  /** The `claude` binary (LEZER_CLAUDE_BIN, or `claude` on PATH). */
  claude: string;
  codex: string;
  /** Empty means that questions are disabled. */
  model: string;
  vraagKeuzes: ReturnType<typeof leesModellen>['vraagKeuzes'];
  /** Independent model for automatic contents; empty disables it. */
  inhoudModel: string;
  /** Node and lezer's CLI, for the MCP server the agent starts. */
  node: string;
  cli: string;
  /** Where the agent's MCP server reaches this server: loopback. */
  interneUrl: string;
  /** Where the link in the push goes: the reader's own address (ORIGIN). */
  publiekeUrl: string;
  /** claude-notify, or null for no push. */
  notify: string | null;
  /** Parent of the temporary directory per task. */
  map: string;
  /** PATH and HOME for the agent; nothing else from the server's environment. */
  env: { PATH: string; HOME: string };
  tijdMs: number;
  /** The limit for a contents task (LZ-72). */
  inhoudTijdMs: number;
  nadoodMs: number;
}

/**
 * The worker's settings from the environment of the server process. Under systemd the task
 * directories, with the token and MCP config, need XDG_RUNTIME_DIR (proces.ts runtimeMap).
 */
export function optiesUitOmgeving(
  env: Record<string, string | undefined> = process.env,
): WerkerOpties {
  const map = runtimeMap(env, 'lezer-vraag', 'question worker task directories');
  const kind = procesOmgeving(env);
  const origin = env.ORIGIN ?? '';
  const modellen = leesModellen(env);
  return {
    claude: claudeBin(env),
    codex: env.LEZER_CODEX_BIN || 'codex',
    model: modellen.vraag,
    vraagKeuzes: modellen.vraagKeuzes,
    inhoudModel: modellen.inhoud,
    node: process.execPath,
    cli: resolve(env.LEZER_CLI || 'src/cli.ts'),
    interneUrl: env.LEZER_INTERNE_URL || (env.PORT ? `http://127.0.0.1:${env.PORT}` : origin),
    publiekeUrl: env.LEZER_PUBLIEKE_URL || origin,
    notify:
      env.LEZER_NOTIFY_BIN === ''
        ? null
        : env.LEZER_NOTIFY_BIN || join(kind.HOME, 'bin/claude-notify'),
    map,
    env: kind,
    tijdMs: GRENZEN.taakTijdMs,
    inhoudTijdMs: GRENZEN.inhoudtaakTijdMs,
    nadoodMs: GRENZEN.taakNadoodMs,
  };
}

/** What each kind of task lets its agent do; the server holds its token to the same. */
const SOORTEN = {
  vraag: { naam: TAAK_NAAM, tools: TAAK_TOOLS },
  inhoud: { naam: INHOUDTAAK_NAAM, tools: INHOUDTAAK_TOOLS },
} as const;
type Soort = keyof typeof SOORTEN;

const claudeTools = (soort: Soort) => SOORTEN[soort].tools.map((t) => `mcp__lezer__${t}`);

export function claudeArgumenten(
  o: Pick<WerkerOpties, 'model'>,
  mcpConfig: string,
  soort: Soort = 'vraag',
): string[] {
  return [
    '-p',
    '--restricted',
    '--tools',
    '',
    '--strict-mcp-config',
    '--settings',
    CLAUDE_SETTINGS,
    '--mcp-config',
    mcpConfig,
    '--allowedTools',
    claudeTools(soort).join(','),
    '--permission-mode',
    'dontAsk',
    '--no-session-persistence',
    '--disable-slash-commands',
    '--output-format',
    'json',
    '--model',
    o.model,
  ];
}

function schrijfMcp(map: string, command: string, args: string[], env: Record<string, string>) {
  const pad = join(map, 'mcp.json');
  writeFileSync(pad, JSON.stringify({ mcpServers: { lezer: { command, args, env } } }), {
    mode: 0o600,
  });
  return pad;
}

export function controleerVraagClaude(
  o: WerkerOpties,
  model = o.model,
  soort: Soort = 'vraag',
): Promise<string | null> {
  if (!(soort === 'vraag' ? o.model : o.inhoudModel) || !model || isCodexmodel(model))
    return Promise.resolve(null);
  return gecontroleerdeClaude(o, {
    functie: soort,
    model,
    argumenten: (map) =>
      claudeArgumenten(
        { model },
        schrijfMcp(map, o.node, [resolve('scripts/vraag-proef-mcp.ts'), soort], {}),
        soort,
      ),
    tools: claudeTools(soort),
    servers: ['lezer'],
  });
}

const log = (velden: Record<string, unknown>, bron: Soort = 'vraag') =>
  console.error(JSON.stringify({ level: 'info', bron, ...velden }));

const taakOmgeving = (o: WerkerOpties, soort: Soort, token: string) => ({
  LEZER_URL: o.interneUrl,
  LEZER_TOKEN: token,
  LEZER_AGENT: SOORTEN[soort].naam,
});

/** Claude Code for one task in `map`; null when the check of its tools refused to start it. */
async function draaiClaude(
  o: WerkerOpties,
  t: { soort: Soort; map: string; model: string; token: string; prompt: string; tijdMs: number },
): Promise<Afloop | null> {
  const bin = await controleerVraagClaude(o, t.model, t.soort);
  if (bin === null) return null;
  const mcp = schrijfMcp(t.map, o.node, [o.cli, 'mcp'], taakOmgeving(o, t.soort, t.token));
  return draai({
    bin,
    args: claudeArgumenten({ model: t.model }, mcp, t.soort),
    env: o.env,
    map: t.map,
    invoer: claudeInvoer(t.prompt),
    tijdMs: t.tijdMs,
    nadoodMs: o.nadoodMs,
  });
}

/** Runs the agent of one task to the end; the outcome is what the thread says afterwards. */
async function voerUit(o: WerkerOpties, taak: Taak, token: string): Promise<void> {
  if (!o.model) {
    sluit(taak.id, 'uitgeschakeld');
    return;
  }
  const begin = Date.now();
  const model = taak.model === 'standaard' ? o.model : taak.model;
  const codex = isCodexmodel(model);
  let prompt: string;
  let titel = '';
  try {
    const context = vraagcontext(taak);
    titel = context.boek.titel;
    prompt = maakPrompt(context);
  } catch (fout) {
    // Usually the mark went away in the meantime (sluit then makes it `verwijderd`, quietly);
    // anything else is a failure to start, said in the thread.
    log({ taak: taak.id, context: fout instanceof Error ? fout.message.slice(0, 300) : 'fout' });
    meld(o, taak, titel, sluit(taak.id, 'start_mislukt'));
    return;
  }
  if (!o.vraagKeuzes.includes(taak.model)) {
    meld(o, taak, titel, sluit(taak.id, 'model_onbeschikbaar'));
    return;
  }
  const map = join(o.map, taak.id);
  let reden: Reden = 'geen_antwoord';
  let afloop: Afloop | null = null;
  try {
    afloop = await inMap(map, async () => {
      const { tijdMs, nadoodMs } = o;
      if (codex) {
        const bin = await gecontroleerdeCodex(o, map);
        if (!bin) return null;
        const args = codexArgumenten(`gpt-6.2-${model}`, o);
        const env = codexOmgeving(o.env, map, taakOmgeving(o, 'vraag', token));
        return draai({ bin, args, env, map, invoer: prompt, tijdMs, nadoodMs });
      }
      return draaiClaude(o, { soort: 'vraag', map, model, token, prompt, tijdMs });
    });
    if (afloop?.verlopen) reden = 'timeout';
    if (!afloop || afloop.signaal === 'start') reden = 'start_mislukt';
  } catch {
    reden = 'start_mislukt';
  }
  const uitkomst = sluit(taak.id, reden);
  log({
    taak: taak.id,
    status: uitkomst.status,
    ...(uitkomst.status === 'fout' ? { reden: uitkomst.reden } : {}),
    exit: afloop?.code ?? null,
    signaal: afloop?.signaal ?? null,
    duur_ms: Date.now() - begin,
    ...(uitkomst.status === 'fout' && afloop?.stderr && !codex ? { stderr: afloop.stderr } : {}),
  });
  meld(o, taak, titel, uitkomst);
}

/** The push via claude-notify. A missing or failing notify never touches the task. */
function meld(
  o: WerkerOpties,
  taak: Taak,
  titel: string,
  uitkomst: ReturnType<typeof sluit>,
): void {
  if (!o.notify) return;
  const vraagCopy = teksten[taak.taal].vraagCopy;
  let tekst: string;
  if (uitkomst.status === 'klaar') tekst = uitkomst.antwoord;
  else if (uitkomst.reden === 'verwijderd') return;
  else tekst = vraagCopy.fout[uitkomst.reden];
  const kort = tekst.replace(/\s+/g, ' ').trim();
  const bericht = `${titel}: ${kort.length > 80 ? `${kort.slice(0, 79)}…` : kort}`;
  const link = annotatieLink(o.publiekeUrl, taak.boek_id, taak.annotatie_id);
  try {
    const kind = spawn(
      o.notify,
      [
        uitkomst.status === 'klaar' ? vraagCopy.meldingKlaar : vraagCopy.meldingFout,
        bericht,
        uitkomst.status === 'klaar' ? 'Glass' : 'Basso',
        '--click',
        link,
      ],
      { env: o.env, stdio: 'ignore', detached: true },
    );
    kind.on('error', () => {});
    kind.unref();
  } catch {
    // No notify on this machine: the answer is in the thread all the same.
  }
}

/**
 * The agent of one contents task (LZ-72), always the server's own model. Storing the contents
 * closes the task (inhoudtaak/taken.ts rondAf); whatever else happens leaves the book as it was.
 * Nobody asked for it, so no push: how it went is in the journal.
 */
async function voerInhoudUit(o: WerkerOpties, taak: Inhoudtaak, token: string): Promise<void> {
  if (!o.inhoudModel) {
    sluitInhoud(taak.id, 'uitgeschakeld');
    return;
  }
  const begin = Date.now();
  const map = join(o.map, taak.id);
  let reden: InhoudReden = 'niet_gezet';
  let afloop: Afloop | null = null;
  try {
    const prompt = maakInhoudprompt(inhoudcontext(taak));
    const { inhoudModel: model, inhoudTijdMs: tijdMs } = o;
    afloop = await inMap(map, () =>
      draaiClaude(o, { soort: 'inhoud', map, model, token, prompt, tijdMs }),
    );
    if (afloop?.verlopen) reden = 'timeout';
    if (!afloop || afloop.signaal === 'start') reden = 'start_mislukt';
  } catch {
    reden = 'start_mislukt';
  }
  const uit = sluitInhoud(taak.id, reden);
  log(
    {
      taak: taak.id,
      boek: taak.boek_id,
      aanleiding: taak.aanleiding,
      status: uit.status,
      ...(uit.status === 'fout' ? { reden: uit.reden } : {}),
      exit: afloop?.code ?? null,
      signaal: afloop?.signaal ?? null,
      duur_ms: Date.now() - begin,
      ...(uit.status === 'fout' && afloop?.stderr ? { stderr: afloop.stderr } : {}),
    },
    'inhoud',
  );
}

// ---------------------------------------------------------------------------------------------

let opties: WerkerOpties | null = null;

/** A queue: one task at a time; a bell while the loop is finishing starts the next one. */
function maakRij<T>(
  soort: Soort,
  pak: () => { taak: T; token: string } | null,
  doe: (o: WerkerOpties, taak: T, token: string) => Promise<void>,
) {
  let nogEens = false;
  const werk = async (): Promise<void> => {
    for (;;) {
      const volgende = opties && (soort === 'vraag' ? opties.model : opties.inhoudModel) && pak();
      if (!volgende) return;
      await doe(opties!, volgende.taak, volgende.token);
    }
  };
  const rij = {
    loopt: null as Promise<void> | null,
    wek(): void {
      if (!opties) return;
      if (rij.loopt) {
        nogEens = true;
        return;
      }
      nogEens = false;
      rij.loopt = werk()
        .catch((fout) =>
          console.error(
            JSON.stringify({
              level: 'error',
              bron: soort,
              message: fout instanceof Error ? fout.message.slice(0, 300) : String(fout),
            }),
          ),
        )
        .finally(() => {
          rij.loopt = null;
          if (nogEens) rij.wek();
        });
    },
  };
  return rij;
}

const rijen = [
  maakRij('vraag', pakVolgende, voerUit),
  maakRij('inhoud', pakInhoudtaak, voerInhoudUit),
];

function wek(): void {
  for (const rij of rijen) rij.wek();
}

/**
 * Starts the worker (hooks.server.ts init): tasks that were running when the server stopped go
 * back to waiting once, then the queue is worked off.
 */
export function startWerker(o: WerkerOpties = optiesUitOmgeving()): void {
  opties = o;
  herstel(!!o.model);
  herstelInhoud(!!o.inhoudModel);
  hangAanBel(wek);
  wek();
}

/** Tests only: stops taking new tasks and waits for the running ones. */
export async function stopWerker(): Promise<void> {
  opties = null;
  hangAanBel(null);
  await Promise.all(rijen.map((rij) => rij.loopt));
}

/** Tests only: resolves once the worker has nothing left to do. */
export async function werkerKlaar(): Promise<void> {
  while (rijen.some((rij) => rij.loopt)) await Promise.all(rijen.map((rij) => rij.loopt));
}
