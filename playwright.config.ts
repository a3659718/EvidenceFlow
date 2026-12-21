import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PORT ?? 3000);
const baseURL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  /**
   * Two workers, not one per core.
   *
   * Every test shares one server backed by a single PGlite connection that
   * serializes queries (docs/KNOWN_ISSUES.md K11), so extra workers do not add
   * throughput — they queue, and assertions start failing on the wait rather
   * than on the behaviour. Two keeps the desktop and mobile projects moving
   * without oversubscribing the database.
   */
  workers: process.env.CI ? 1 : 2,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  /**
   * Most assertions here wait on a server render that is itself waiting for the
   * serialized database, so the default five seconds is tight under load.
   */
  expect: { timeout: 10_000 },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'] },
      testIgnore: /.*desktop-only.*/,
    },
  ],
  /**
   * E2E runs against a production build, not `next dev`.
   *
   * Two reasons: it exercises the artifact we actually ship, and the Turbopack
   * dev client depends on an HMR WebSocket that the bundled Chromium headless
   * shell fails to upgrade on Windows — without it the page never hydrates, so
   * every interaction test would fail for reasons unrelated to the app.
   * See docs/KNOWN_ISSUES.md K5.
   */
  webServer: {
    command: 'npm run build && npm run start',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    /**
     * The suite creates projects and cases, so it gets its own data directory
     * and never writes to the one a developer is using. `npm run test:e2e`
     * clears it first, which is what makes the seeded example project a
     * reliable fixture.
     */
    env: {
      EF_DATA_DRIVER: 'local',
      EF_LOCAL_DATA_DIR: '.evidenceflow/e2e',
      EF_LOCAL_USER_EMAIL: 'e2e@evidenceflow.test',
      EF_LOCAL_SEED: 'true',
    },
  },
});
