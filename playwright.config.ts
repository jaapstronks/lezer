// Browser tests of the reader (LZ-5) in WebKit, the engine of Safari on the iPhone: the CSP
// with foliate's blob: iframes (Chromium hides the frame-ancestors problem), the
// boobytrap EPUB, marking, and the ui-action-layout gate at 320 px with 200% text.
// Runs against the production build with a throwaway LEZER_DATA: `npm run build && npm run e2e`.
import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { E2E } from './tests-e2e/omgeving.ts';

const ai = process.env.LEZER_E2E_AI;
const beperkt = ai === 'claude' || ai === 'codex';

export default defineConfig({
  testDir: 'tests-e2e',
  testMatch: ai === 'uit' ? 'zonder-ai.test.ts' : beperkt ? 'modelconfig.test.ts' : '*.test.ts',
  testIgnore: ai === 'uit' ? [] : ['zonder-ai.test.ts'],
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  globalSetup: './tests-e2e/opzet.ts',
  use: {
    baseURL: E2E.origin,
    locale: 'nl-NL',
    storageState: E2E.sessie,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'webkit-iphone', use: { ...devices['iPhone 13'] } },
    { name: 'webkit-mac', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: `rm -rf ${E2E.data} ${E2E.thuis} && mkdir -p ${E2E.data} ${E2E.thuis} && node build`,
    url: `${E2E.origin}/health`,
    reuseExistingServer: false,
    env: {
      HOST: '127.0.0.1',
      PORT: String(E2E.poort),
      ORIGIN: E2E.origin,
      LEZER_DATA: E2E.data,
      LEZER_AGENT_TOKEN: E2E.agentToken,
      LEZER_PAIR_TOKEN: E2E.koppelToken,
      // The question worker (LZ-6) starts the fake claude of the unit tests, with a HOME of its
      // own, and sends no push.
      LEZER_CLAUDE_BIN: resolve('tests/helpers/nep-claude.mjs'),
      LEZER_CODEX_BIN: resolve('tests/helpers/nep-codex.mjs'),
      LEZER_VRAAG_MODEL: ai === 'uit' ? '' : ai === 'codex' ? 'sol' : 'opus',
      LEZER_VRAAG_MODELLEN:
        ai === 'codex' ? 'astra,sol' : ai === 'claude' ? 'fable,opus' : 'astra,fable,opus,sol',
      LEZER_OPZOEK_MODEL: ai === 'uit' || ai === 'codex' ? '' : 'sonnet',
      LEZER_OPZOEK_MODELLEN: 'haiku,sonnet',
      LEZER_INHOUD_MODEL: ai === 'uit' || ai === 'codex' ? '' : 'opus',
      LEZER_NOTIFY_BIN: '',
      LEZER_DASH_HOST: 'dash.example:8788',
      HOME: resolve(E2E.thuis),
    },
  },
});
