import { defineConfig } from '@playwright/test';

// End-to-end tests: a real Chromium drives the built web app, which talks to a real
// API process. The API uses PGlite in memory, so no Postgres is needed and every run
// starts with an empty database. Both servers are started fresh on every run, so
// ports 3000 and 4173 must be free. Run with: pnpm e2e
export default defineConfig({
  testDir: 'e2e',
  timeout: 300_000,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  // On CI, keep a trace of any failed test (uploaded as an artifact) to debug flaky runs.
  // PW_CHANNEL=msedge runs on the installed Edge when Playwright's Chromium isn't downloaded.
  use: {
    baseURL: 'http://localhost:4173',
    // The service worker answers requests before page.route sees them. Only e2e/offline.spec.ts
    // turns it on (D-280).
    serviceWorkers: 'block',
    trace: process.env.CI ? 'retain-on-failure' : 'off',
    ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
  },
  webServer: [
    {
      command: 'pnpm --filter @movetrace/api exec tsx src/server.ts',
      url: 'http://localhost:3000/health',
      env: {
        DATABASE_URL: 'pglite://memory',
        PORT: '3000',
        COOKIE_SECURE: 'false',
        CHECK_LEAKED_PASSWORDS: 'false',
      },
      timeout: 120_000,
    },
    {
      command:
        'pnpm --filter @movetrace/web build && pnpm --filter @movetrace/web preview --port 4173 --strictPort',
      url: 'http://localhost:4173',
      timeout: 240_000,
    },
  ],
});
