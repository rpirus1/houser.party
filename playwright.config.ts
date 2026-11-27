import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 4321);
const CURATE_PORT = Number(process.env.E2E_CURATE_PORT ?? 4333);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL, trace: 'on-first-retry' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  // When E2E_BASE_URL is set (e.g. a preview deploy), test that instead of a local server.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        {
          // build:e2e = build with fixture daily games (never used by deploys), so /daily is playable.
          command: `pnpm build:e2e && pnpm preview --port ${PORT}`,
          url: baseURL,
          // Builds the dev-only showcase pages (src/pages/dev/*) so e2e can reach them.
          env: { HOUSER_DEV_PAGES: '1' },
          reuseExistingServer: !process.env.CI,
          timeout: 180_000,
        },
        {
          // `astro dev` on a temp copy of the curation fixtures (W1-12). Never reused, so the
          // directory is always a fresh copy.
          command: 'node tests/e2e/curate-dev-server.mjs',
          env: { E2E_CURATE_PORT: String(CURATE_PORT) },
          url: `http://localhost:${CURATE_PORT}/dev/curate`,
          reuseExistingServer: false,
          timeout: 120_000,
        },
      ],
});
