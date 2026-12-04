import { defineConfig, devices } from '@playwright/test';
import path from 'path';
import {
  START_WEB_SERVER,
  SUITE_ROOT,
  WEBSITE_URL,
} from './config/env';

const CI = !!process.env.CI;

export default defineConfig({
  testDir: path.join(SUITE_ROOT, 'tests'),
  outputDir: path.join(SUITE_ROOT, 'test-results'),
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  workers: CI ? 2 : undefined,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [
    [CI ? 'github' : 'list'],
    ['html', { outputFolder: path.join(SUITE_ROOT, 'playwright-report'), open: 'never' }],
  ],

  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  projects: [
    {
      name: 'website',
      testDir: path.join(SUITE_ROOT, 'tests/website'),
      use: { baseURL: WEBSITE_URL },
    },
  ],

  webServer: START_WEB_SERVER
    ? {
        command: 'pnpm run dev',
        cwd: path.resolve(SUITE_ROOT, '../..'),
        url: 'http://localhost:4000',
        reuseExistingServer: !CI,
        ignoreHTTPSErrors: true,
        timeout: 120_000,
      }
    : undefined,
});
