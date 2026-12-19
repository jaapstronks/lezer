import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.test.ts',
  outputDir: '../test-results/demo',
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:5193/lezer/',
    locale: 'en-US',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'webkit-iphone', use: { ...devices['iPhone 13'] } },
    { name: 'webkit-mac', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: 'npm run demo:preview -- --base /lezer/',
    cwd: '..',
    url: 'http://127.0.0.1:5193/lezer/',
    reuseExistingServer: false,
  },
});
