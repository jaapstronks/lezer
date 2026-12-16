// Server configuration from the environment, checked once at startup (hooks.server.ts init).
// A server without both tokens, with two equal ones or with short ones does not start
// (docs/reference/api.md § Auth).
import { createHash } from 'node:crypto';
import { isAbsolute, resolve } from 'node:path';
import { GRENZEN } from '../grenzen.ts';

export interface Config {
  /** Absolute path of LEZER_DATA: lezer.sqlite and boeken/. */
  data: string;
  /** sha256 digests, never the tokens themselves. */
  agentDigest: Buffer;
  koppelDigest: Buffer;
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
