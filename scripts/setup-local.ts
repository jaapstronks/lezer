// Run from the checkout. The generated tokens belong to this installation only.
import { randomBytes } from 'node:crypto';
import { appendFileSync, chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { GRENZEN } from '../src/lib/grenzen.ts';

const pad = '.env';
const bestaand = existsSync(pad);
const bron = readFileSync(bestaand ? pad : '.env.example', 'utf8');
const env = parseEnv(bron);
const tokens = ['LEZER_AGENT_TOKEN', 'LEZER_PAIR_TOKEN'] as const;
const aanvullingen: string[] = [];
for (const naam of tokens) {
  if (env[naam]) continue;
  let token: string;
  do {
    token = randomBytes(32).toString('base64url');
  } while (tokens.some((andere) => env[andere] === token));
  env[naam] = token;
  aanvullingen.push(`${naam}=${token}`);
}

if (tokens.some((naam) => env[naam]!.length < GRENZEN.tokenTekens)) {
  throw new Error('Existing tokens are too short. Check .env before starting Lezer.');
}
if (env.LEZER_AGENT_TOKEN === env.LEZER_PAIR_TOKEN) {
  throw new Error('Existing tokens must differ. Check .env before starting Lezer.');
}

if (!bestaand) {
  let inhoud = bron;
  for (const naam of tokens) inhoud = inhoud.replace(`${naam}=\n`, `${naam}=${env[naam]}\n`);
  writeFileSync(pad, inhoud, { flag: 'wx', mode: 0o600 });
} else if (aanvullingen.length) {
  // Node reads the last assignment. Appending also handles empty quoted values and preserves
  // every existing setting, including comments and multiline values.
  chmodSync(pad, 0o600);
  appendFileSync(pad, `\n${aanvullingen.join('\n')}\n`);
}
console.log('Local configuration ready. Open .env to find LEZER_PAIR_TOKEN for the browser.');
