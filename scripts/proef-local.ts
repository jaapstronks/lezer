// Run only in a disposable, freshly installed checkout. This exercises the README commands
// themselves, with real random local credentials and no AI account.
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { setTimeout as wacht } from 'node:timers/promises';
import { parseEnv } from 'node:util';
import { expect, webkit } from '@playwright/test';
import { boekFrame, selecteer } from '../tests-e2e/hulp.ts';

assert(!existsSync('.env') && !existsSync('.data'), 'Use a fresh disposable checkout.');
const env = Object.fromEntries(
  Object.entries(process.env).filter(([naam]) => !/^(LEZER_|PORT$|HOST$|ORIGIN$)/.test(naam)),
);
const logs: string[] = [];
function node(...args: string[]) {
  const res = spawnSync(process.execPath, args, { env, encoding: 'utf8' });
  logs.push(res.stdout ?? '', res.stderr ?? '');
  assert(res.status === 0, `Command failed: node ${args[0]}`);
}
node('scripts/setup-local.ts');
const configuratie = readFileSync('.env', 'utf8');
const instellingen = parseEnv(configuratie);
const agent = instellingen.LEZER_AGENT_TOKEN!;
const koppel = instellingen.LEZER_PAIR_TOKEN!;
assert(
  agent.length >= 32 && koppel.length >= 32 && agent !== koppel,
  'Tokens must be valid and distinct',
);
assert((statSync('.env').mode & 0o077) === 0, 'Configuration must be private');
node('scripts/maak-fixture.ts', '.scratch/proefboek.epub');
assert(existsSync('.scratch/proefboek.epub'), 'Fixture was not created');
const origin = instellingen.ORIGIN!;
let server: ChildProcess | undefined;
async function start() {
  const bezet = await fetch(origin + '/health').catch(() => undefined);
  assert(!bezet, 'Local trial port is already in use');
  const proces = spawn(
    process.execPath,
    ['--env-file-if-exists=.env', 'node_modules/vite/bin/vite.js', 'dev', '--host', '127.0.0.1'],
    { env, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  server = proces;
  proces.stdout!.on('data', (data) => logs.push(String(data)));
  proces.stderr!.on('data', (data) => logs.push(String(data)));
  for (let poging = 0; poging < 120; poging++) {
    assert(proces.exitCode === null, 'Server exited before becoming healthy');
    const res = await fetch(origin + '/health').catch(() => undefined);
    if (res?.ok) return;
    await wacht(500);
  }
  throw new Error('Server did not become healthy');
}
async function stop() {
  const proces = server;
  server = undefined;
  if (!proces || proces.exitCode !== null || proces.signalCode !== null) return;
  const klaar = once(proces, 'exit');
  proces.kill();
  await klaar;
}

const browser = await webkit.launch();
try {
  await start();
  const page = await browser.newPage({ locale: 'en-GB' });
  const gekoppeld = page.waitForResponse((res) => res.url() === origin + '/api/wie');
  await page.goto(origin);
  await gekoppeld;
  await page.getByLabel('Device name').fill('Local trial');
  await page.getByLabel('Pairing token').fill(koppel);
  await page.getByRole('button', { name: 'Pair', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  const ai = await page.request.get(origin + '/api/ai');
  assert(ai.ok(), 'Could not read AI availability');
  assert.deepEqual(await ai.json(), { vraag: false, opzoeken: false, inhoud: false });
  await page.getByLabel('Add book').setInputFiles('.scratch/proefboek.epub');
  const boek = page.getByRole('link', { name: /Proefboek/ });
  await expect(boek).toBeVisible();
  const pad = (await boek.getAttribute('href'))!;
  await boek.click();
  const zin = 'Het Dasein is in-de-wereld-zijn';
  await selecteer(await boekFrame(page, zin), zin);
  await expect(page.locator('.markeerbalk .acties .knop')).toHaveText(['Highlight', 'Note']);
  await page.getByRole('button', { name: 'Note', exact: true }).click();
  const noot = 'A note from the local trial.';
  await page.locator('textarea[id^="noot-"]').fill(noot);
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(page.getByText(noot, { exact: true })).toBeVisible();
  const api = `${origin}/api/boeken/${pad.split('/').at(-1)}/annotaties`;
  const zoekMarkering = async () => {
    const res = await page.request.get(api);
    if (!res.ok()) return undefined;
    const data = await res.json();
    return data.annotaties?.find((a: { noot?: string }) => a.noot === noot)?.id as
      string | undefined;
  };
  await expect.poll(zoekMarkering).toBeDefined();
  const markering = await zoekMarkering();
  await stop();
  node('scripts/setup-local.ts');
  assert(readFileSync('.env', 'utf8') === configuratie, 'Second setup changed the configuration');
  await start();
  await page.goto(origin);
  await expect(boek).toBeVisible();
  await boek.click();
  await boekFrame(page, zin);
  await expect.poll(zoekMarkering).toBe(markering);
  await page.goto(`${origin}${pad}?annotatie=${markering}`);
  await expect(page.getByText(noot, { exact: true })).toBeVisible();
} catch (fout) {
  // Playwright may include filled form values in an error. Never report raw credentials.
  throw new Error(String(fout).replaceAll(agent, '[redacted]').replaceAll(koppel, '[redacted]'));
} finally {
  await browser.close();
  await stop();
  assert(
    !logs.join('').includes(agent) && !logs.join('').includes(koppel),
    'A token appeared in command output',
  );
}
console.log(
  'Local trial passed: pairing, import, highlight, restart, unchanged configuration, no AI.',
);
