// Server configuration from the environment, checked once at startup (hooks.server.ts init).
// A server without both tokens, with two equal ones or with short ones does not start
// (docs/reference/api.md § Auth).
import { createHash } from 'node:crypto';
import { isAbsolute, resolve } from 'node:path';
import type { AiBeschikbaarheid } from '../ai.ts';
import { GRENZEN } from '../grenzen.ts';
import { OPZOEKMODELLEN, type Opzoekmodel } from '../opzoekmodel.ts';
import { VRAAGMODELLEN, type Vraagmodel } from '../vraagmodel.ts';

export interface Config {
  /** Absolute path of LEZER_DATA: lezer.sqlite and boeken/. */
  data: string;
  /** sha256 digests, never the tokens themselves. */
  agentDigest: Buffer;
  koppelDigest: Buffer;
  modellen: Modelconfig;
}

export interface Modelconfig {
  vraag: string;
  opzoeken: string;
  inhoud: string;
  vraagKeuzes: Vraagmodel[];
  opzoekKeuzes: Opzoekmodel[];
}

/** An empty value disables the function, even when a model preference is stored in SQLite. */
export function leesModellen(env: Record<string, string | undefined> = process.env): Modelconfig {
  const model = (sleutel: string, codex = false): string => {
    const waarde = env[sleutel]?.trim() ?? '';
    if (
      waarde &&
      !/^(?:opus|sonnet|haiku|fable|claude-[a-zA-Z0-9][a-zA-Z0-9._-]*)$/.test(waarde) &&
      !(codex && isCodexmodel(waarde))
    )
      throw new Error(
        `${sleutel} must name an explicit ${codex ? 'Claude or supported Codex' : 'Claude'} model`,
      );
    return waarde;
  };
  const keuzes = <M extends string>(
    sleutel: string,
    standaard: string,
    opties: readonly M[],
  ): M[] => {
    const namen =
      env[sleutel]
        ?.split(',')
        .map((naam) => naam.trim())
        .filter(Boolean) ?? [];
    if (namen.some((naam) => naam === 'standaard' || !opties.some((optie) => optie === naam)))
      throw new Error(`${sleutel} must list supported model choices`);
    return standaard
      ? opties.filter((optie) => optie === 'standaard' || namen.includes(optie))
      : [];
  };
  const vraag = model('LEZER_VRAAG_MODEL', true);
  const opzoeken = model('LEZER_OPZOEK_MODEL');
  return {
    vraag,
    opzoeken,
    inhoud: model('LEZER_INHOUD_MODEL'),
    vraagKeuzes: keuzes('LEZER_VRAAG_MODELLEN', vraag, VRAAGMODELLEN),
    opzoekKeuzes: keuzes('LEZER_OPZOEK_MODELLEN', opzoeken, OPZOEKMODELLEN),
  };
}

export function isCodexmodel(model: string): boolean {
  return model === 'astra' || model === 'sol';
}

export function modelnaam(model: string): string {
  return ['astra', 'sol', 'opus', 'fable', 'sonnet', 'haiku'].includes(model)
    ? model[0]!.toUpperCase() + model.slice(1)
    : model;
}

/** Only flags go to the reader; provider configuration stays on the server. */
export function beschikbaarheid(): AiBeschikbaarheid {
  const { vraag, opzoeken, inhoud } = config().modellen;
  return { vraag: !!vraag, opzoeken: !!opzoeken, inhoud: !!inhoud };
}

export const digest = (waarde: string): Buffer => createHash('sha256').update(waarde).digest();

export function leesConfig(env: Record<string, string | undefined> = process.env): Config {
  const agent = env.LEZER_AGENT_TOKEN ?? '';
  const koppel = env.LEZER_PAIR_TOKEN ?? '';
  if (!agent || !koppel) throw new Error('LEZER_AGENT_TOKEN and LEZER_PAIR_TOKEN are required');
  if (agent.length < GRENZEN.tokenTekens || koppel.length < GRENZEN.tokenTekens)
    throw new Error(
      `LEZER_AGENT_TOKEN and LEZER_PAIR_TOKEN must be at least ${GRENZEN.tokenTekens} characters`,
    );
  if (agent === koppel) throw new Error('LEZER_AGENT_TOKEN and LEZER_PAIR_TOKEN must differ');
  const ruw = env.LEZER_DATA || '.data';
  return {
    data: isAbsolute(ruw) ? ruw : resolve(ruw),
    agentDigest: digest(agent),
    koppelDigest: digest(koppel),
    modellen: leesModellen(env),
  };
}

let huidig: Config | undefined;

export function config(): Config {
  huidig ??= leesConfig();
  return huidig;
}

/** Tests only: forget the cached configuration so the next call reads the environment again. */
export function vergeetConfig(): void {
  huidig = undefined;
}
