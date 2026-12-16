// Check Claude Code's effective tool list with a synthetic prompt before sending book text.
import { randomUUID } from 'node:crypto';
import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import { draai, inMap } from './proces.ts';

interface ClaudeOpties {
  claude: string;
  map: string;
  env: { PATH: string; HOME: string };
  nadoodMs: number;
}

interface Proef {
  functie: 'opzoeken' | 'vraag' | 'inhoud';
  model: string;
  argumenten: (map: string) => string[];
  tools: readonly string[];
  servers: readonly string[];
}

interface Uitvoerbaar {
  pad: string;
  identiteit: string;
}

const controles = new WeakMap<
  ClaudeOpties,
  Map<string, { versie: string; toegestaan: Promise<boolean> }>
>();

function uitvoerbaar(o: ClaudeOpties): Uitvoerbaar | null {
  const kandidaten = isAbsolute(o.claude)
    ? [o.claude]
    : o.env.PATH.split(delimiter)
        .filter(isAbsolute)
        .map((map) => join(map, o.claude));
  for (const kandidaat of kandidaten) {
    try {
      // Pin the target of an updater's symlink for the version check, probe and actual run.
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

export function streamArgumenten(args: string[]): string[] {
  const i = args.indexOf('--output-format');
  return [...args.slice(0, i), '--output-format', 'stream-json', '--verbose', ...args.slice(i + 2)];
}

export function leesInit(stdout: string): Record<string, unknown> | null {
  for (const regel of stdout.split('\n')) {
    if (!regel.trim()) continue;
    try {
      const bericht = JSON.parse(regel);
      if (bericht?.type === 'system' && bericht.subtype === 'init') return bericht;
    } catch {
      return null;
    }
  }
  return null;
}

function zelfdeNamen(waarden: unknown[], verwacht: readonly string[]): boolean {
  return waarden.length === verwacht.length && verwacht.every((naam) => waarden.includes(naam));
}

function initFout(init: Record<string, unknown> | null, versie: string, p: Proef): string | null {
  if (!init) return 'init_ontbreekt';
  if (init.claude_code_version !== versie) return 'init_versie_wijkt_af';
  if (!Array.isArray(init.tools) || !zelfdeNamen(init.tools, p.tools)) return 'tools_wijken_af';
  if (
    !Array.isArray(init.mcp_servers) ||
    !zelfdeNamen(
      init.mcp_servers.map((server) => server?.status === 'connected' && server.name),
      p.servers,
    )
  )
    return 'mcp_servers_wijken_af';
  return null;
}

function geweigerd(p: Proef, reden: string, versie?: string): null {
  console.error(
    JSON.stringify({
      level: 'error',
      bron: 'claude-controle',
      functie: p.functie,
      model: p.model,
      versie,
      uitkomst: 'geweigerd',
      reden,
    }),
  );
  return null;
}

/** A startup warm-up and every actual start share the init result for this binary and model. */
export async function gecontroleerdeClaude(o: ClaudeOpties, p: Proef): Promise<string | null> {
  const bin = uitvoerbaar(o);
  if (!bin) return geweigerd(p, 'claude_ontbreekt');
  try {
    const einde = await inMap(join(o.map, `versie-${randomUUID()}`), (map) =>
      draai({
        bin: bin.pad,
        args: ['--version'],
        env: o.env,
        map,
        invoer: '',
        tijdMs: 5_000,
        nadoodMs: o.nadoodMs,
        stdoutMax: 1_024,
      }),
    );
    const versie = /^(\d+\.\d+\.\d+(?:[-+][\w.-]+)?) \(Claude Code\)$/.exec(
      einde.stdout.trim(),
    )?.[1];
    if (einde.code !== 0 || einde.verlopen || !versie) return geweigerd(p, 'versie_onleesbaar');

    const perModel = controles.get(o) ?? new Map();
    controles.set(o, perModel);
    const sleutel = JSON.stringify([p.functie, p.model]);
    const vingerafdruk = JSON.stringify([bin.identiteit, versie]);
    let controle = perModel.get(sleutel);
    if (controle?.versie !== vingerafdruk) {
      controle = { versie: vingerafdruk, toegestaan: proef(o, p, bin.pad, versie) };
      perModel.set(sleutel, controle);
    }
    if (!(await controle.toegestaan)) return null;
    if (uitvoerbaar(o)?.identiteit !== bin.identiteit)
      return geweigerd(p, 'claude_gewijzigd', versie);
    return bin.pad;
  } catch {
    return geweigerd(p, 'controle_mislukt');
  }
}

async function proef(o: ClaudeOpties, p: Proef, bin: string, versie: string): Promise<boolean> {
  try {
    const einde = await inMap(join(o.map, `proef-${randomUUID()}`), (map) =>
      draai({
        bin,
        args: streamArgumenten(p.argumenten(map)),
        env: o.env,
        map,
        invoer: 'Zeg alleen: ok.',
        tijdMs: 20_000,
        nadoodMs: o.nadoodMs,
        stdoutMax: 256 * 1024,
      }),
    );
    // The model request may fail after init. Only the init reports the local tool configuration.
    const fout = initFout(leesInit(einde.stdout), versie, p);
    if (!fout) return true;
    geweigerd(p, fout, versie);
  } catch {
    geweigerd(p, 'init_proef_mislukt', versie);
  }
  return false;
}
