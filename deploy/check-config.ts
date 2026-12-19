// Validate the installation's EnvironmentFile without executing it or logging its values.
import {
  accessSync,
  appendFileSync,
  chmodSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { leesConfig } from '../src/lib/server/config.ts';

const [file, checkout] = process.argv.slice(2);

function origin(value: string | undefined) {
  let url: URL;
  try {
    url = new URL(value ?? '');
  } catch {
    throw new Error('ORIGIN must be an absolute URL, such as https://lezer.example');
  }
  if (
    value !== url.origin ||
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1'))
  ) {
    throw new Error(
      'ORIGIN must be an HTTPS origin without a path (or HTTP on 127.0.0.1 for local testing)',
    );
  }
  return value;
}

// Keep generated assignments compatible with both Node and systemd EnvironmentFile syntax.
function assignment(name: string, value: string) {
  if (/[\r\n"\\]/.test(value)) throw new Error(`${name} contains unsupported path characters`);
  return `${name}="${value}"`;
}

function outsideCheckout(path: string, checkout: string) {
  const rel = relative(checkout, path);
  if (!rel || (!rel.startsWith('../') && rel !== '..')) {
    throw new Error('LEZER_DATA must be outside the checkout');
  }
}

try {
  if (!file || !checkout) throw new Error('Expected the environment file and checkout path');
  const node = assignment('NODE_BIN', process.execPath);
  if (!existsSync(file)) {
    const data = join(process.env.HOME!, '.local/share/lezer');
    const initial = [
      '# Lezer systemd environment. Set both tokens before installing.',
      'HOST=127.0.0.1',
      'PORT=8803',
      `ORIGIN=${origin(process.env.ORIGIN)}`,
      assignment('LEZER_DATA', data),
      'LEZER_AGENT_TOKEN=',
      'LEZER_PAIR_TOKEN=',
      'BODY_SIZE_LIMIT=101M',
      node,
      '',
    ];
    writeFileSync(file, initial.join('\n'), { flag: 'wx', mode: 0o600 });
    console.error('Created the environment file.');
  }
  chmodSync(file, 0o600);
  const original = readFileSync(file, 'utf8');
  const env = parseEnv(original);
  const missing = ['LEZER_AGENT_TOKEN', 'LEZER_PAIR_TOKEN'].filter((name) => !env[name]?.trim());
  if (missing.length) {
    console.error(`install.sh: missing ${missing.join(' and ')} in ${file}`);
    throw new Error(
      'Set each missing token (generate a different one with openssl rand -base64 32) and rerun deploy/install.sh.',
    );
  }
  leesConfig(env); // Same token and model constraints as server startup.
  origin(env.ORIGIN);
  if (env.HOST && env.HOST !== '127.0.0.1') throw new Error('HOST must be 127.0.0.1');
  const port = Number(env.PORT);
  if (!env.PORT || !/^\d+$/.test(env.PORT) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer from 1 to 65535');
  }
  if (!env.LEZER_DATA || !isAbsolute(env.LEZER_DATA))
    throw new Error('LEZER_DATA must be an absolute directory path');
  const data = resolve(env.LEZER_DATA);
  outsideCheckout(data, checkout);
  mkdirSync(data, { recursive: true, mode: 0o700 });
  outsideCheckout(realpathSync(data), checkout);
  const stat = statSync(data);
  if (!stat.isDirectory() || (stat.mode & 0o077) !== 0) {
    throw new Error('LEZER_DATA must be a private directory (mode 700)');
  }
  accessSync(data, constants.R_OK | constants.W_OK | constants.X_OK);

  // Preserve all other configuration, including credentials and model choices.
  const extra = [];
  if (env.NODE_BIN !== process.execPath) extra.push(node);
  if (!env.BODY_SIZE_LIMIT) extra.push('BODY_SIZE_LIMIT=101M');
  if (extra.length) appendFileSync(file, `\n${extra.join('\n')}\n`);
  console.log(port);
} catch (error) {
  // OS errors can include a private path; never print the file contents or an invalid value.
  console.error(
    `install.sh: ${error instanceof Error ? error.message : 'Configuration check failed'}`,
  );
  process.exitCode = 1;
}
