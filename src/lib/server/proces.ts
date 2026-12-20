// Starting a CLI (claude, codex) as a child of the server process, shared by the question worker
// (vraag/werker.ts, LZ-6) and lookups (opzoeken/zoeker.ts, LZ-62), so both choose the binary,
// keep the environment small, use a private directory and stop their child the same way: the
// prompt on stdin, a hard time limit, then SIGTERM and after a grace period SIGKILL.
import { spawn } from 'node:child_process';
import { accessSync, constants, mkdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';

type Omgeving = Record<string, string | undefined>;

/** The `claude` binary: LEZER_CLAUDE_BIN, or `claude` on PATH. */
export const claudeBin = (env: Omgeving): string => env.LEZER_CLAUDE_BIN || 'claude';

/** PATH and HOME for a child; nothing else of the server's environment (no service secret). */
export function procesOmgeving(env: Omgeving): { PATH: string; HOME: string } {
  return { PATH: env.PATH ?? '/usr/bin:/bin', HOME: env.HOME || homedir() };
}

/**
 * The parent of the private directories of one kind of child. Under systemd (INVOCATION_ID is
 * set for every unit) XDG_RUNTIME_DIR is required: without it they would land in the shared /tmp
 * on Linux. The user unit gets it from the user manager, so its absence means a broken setup and
 * the server refuses to start (hooks.server.ts init). A dev run or a test falls back to tmp.
 */
export function runtimeMap(env: Omgeving, naam: string, wat: string): string {
  if (env.INVOCATION_ID && !env.XDG_RUNTIME_DIR)
    throw new Error(`XDG_RUNTIME_DIR is required under systemd (${wat})`);
  return join(env.XDG_RUNTIME_DIR || tmpdir(), naam);
}

/** Runs `werk` in a fresh directory of mode 0700 that is gone afterwards, whatever happened. */
export async function inMap<T>(map: string, werk: (map: string) => Promise<T>): Promise<T> {
  try {
    rmSync(map, { recursive: true, force: true });
    mkdirSync(map, { recursive: true, mode: 0o700 });
    return await werk(map);
  } finally {
    rmSync(map, { recursive: true, force: true });
  }
}

export interface Afloop {
  code: number | null;
  /** The signal that ended the child, or `start` for a binary that could not start. */
  signaal: string | null;
  stderr: string;
  stdout: string;
  /** The time limit passed and the child got SIGTERM. */
  verlopen: boolean;
}

export interface Draai {
  bin: string;
  args: string[];
  env: Record<string, string>;
  /** Working directory. */
  map: string;
  /** Goes on stdin: a prompt holds private text and never travels as an argument. */
  invoer: string;
  tijdMs: number;
  nadoodMs: number;
  /** Characters of stdout to keep; the rest is read and dropped. 0: none. */
  stdoutMax?: number;
}

const STDERR_MAX = 2_000;
const PIJP_WACHT_MS = 250;

/**
 * Starts `bin` in `map` with `invoer` on stdin and waits for it to end. After tijdMs it gets
 * SIGTERM, nadoodMs later SIGKILL. A binary that cannot start gives signaal `start`.
 */
export function draai(d: Draai): Promise<Afloop> {
  const stdoutMax = d.stdoutMax ?? 0;
  return new Promise((klaar) => {
    let stderr = '';
    let stdout = '';
    let gedaan = false;
    let verlopen = false;
    const kind = spawn(d.bin, d.args, {
      cwd: d.map,
      env: d.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let doden: ReturnType<typeof setTimeout> | undefined;
    let pijpen: ReturnType<typeof setTimeout> | undefined;
    const tijd = setTimeout(() => {
      verlopen = true;
      kind.kill('SIGTERM');
      doden = setTimeout(() => kind.kill('SIGKILL'), d.nadoodMs);
    }, d.tijdMs);
    const einde = (code: number | null, signaal: string | null) => {
      if (gedaan) return;
      gedaan = true;
      clearTimeout(tijd);
      clearTimeout(doden);
      clearTimeout(pijpen);
      klaar({ code, signaal, stderr, stdout, verlopen });
    };
    kind.on('error', () => einde(null, 'start'));
    kind.once('exit', (code, signaal) => {
      clearTimeout(tijd);
      clearTimeout(doden);
      // A descendant can inherit the pipes. Give buffered output time to drain after exit.
      pijpen = setTimeout(() => {
        kind.stdout.destroy();
        kind.stderr.destroy();
        einde(code, signaal);
      }, PIJP_WACHT_MS);
    });
    kind.on('close', (code, signaal) => einde(code, signaal));
    // Read stdout either way, so the pipe never fills up.
    kind.stdout.setEncoding('utf8').on('data', (deel: string) => {
      if (stdout.length < stdoutMax) stdout += deel.slice(0, stdoutMax - stdout.length);
    });
    kind.stderr.setEncoding('utf8').on('data', (deel: string) => {
      if (stderr.length < STDERR_MAX) stderr += deel.slice(0, STDERR_MAX - stderr.length);
    });
    kind.stdin.on('error', () => {});
    kind.stdin.end(d.invoer);
  });
}

/** Resolve the executable and identify the checked file, even when PATH contains an updater symlink. */
export function uitvoerbaar(bin: string, path: string): { pad: string; identiteit: string } | null {
  const kandidaten = isAbsolute(bin)
    ? [bin]
    : path
        .split(delimiter)
        .filter(isAbsolute)
        .map((map) => join(map, bin));
  for (const kandidaat of kandidaten) {
    try {
      const pad = realpathSync(kandidaat);
      accessSync(pad, constants.X_OK);
      const bestand = statSync(pad, { bigint: true });
      if (bestand.isFile()) {
        const { dev, ino, size, ctimeNs, mtimeNs } = bestand;
        return { pad, identiteit: [pad, dev, ino, size, ctimeNs, mtimeNs].join('\0') };
      }
    } catch {
      // Continue exec's PATH search.
    }
  }
  return null;
}
