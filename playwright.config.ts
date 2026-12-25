import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';
import { selectAreas, type ServerName } from './e2e/areas';

/**
 * Playwright configuration for waveform-playlist E2E tests
 *
 * Tests run against the Docusaurus dev server (localhost:3000) and the
 * dawcore-native Vite example (localhost:5273); both are started here, or
 * reused when already listening.
 *
 * Environment variables:
 * - BASE_PATH: URL path prefix (default: '/waveform-playlist')
 * - PORT: Dev server port (default: 3000)
 * - E2E_AREA: run part of the suite, e.g. `E2E_AREA=midi pnpm test` or
 *   `E2E_AREA=midi,effects`. The names are the area tags of `e2e/areas.ts`
 *   (the GitHub area labels). Only the tests that carry the tag run, only the
 *   dev servers the area needs are started, and only its routes are warmed.
 *   Unset: the whole suite. An unknown name stops the run.
 */

const port = process.env.PORT || '3000';
const basePath = process.env.BASE_PATH || '/waveform-playlist';
const baseURL = `http://localhost:${port}${basePath}`;
// The dawcore-native Vite example server (see webServer below). Exported to
// the spec through the environment so both agree on one URL.
const dawcoreNativePort = process.env.DAWCORE_NATIVE_PORT || '5273';
const dawcoreNativeURL = process.env.DAWCORE_NATIVE_URL || `http://localhost:${dawcoreNativePort}`;
process.env.DAWCORE_NATIVE_URL = dawcoreNativeURL;

// Throws on an unknown area name, before anything is started.
const selection = selectAreas(process.env.E2E_AREA);

/*
 * The dev servers the specs need (reused when already running). Started here,
 * neither opens a tab in the user's browser: Docusaurus takes `--no-open`, and
 * Vite, whose config has `open`, reads `BROWSER`.
 */
type WebServer = Exclude<NonNullable<PlaywrightTestConfig['webServer']>, unknown[]>;
const webServers: Record<ServerName, WebServer> = {
  website: {
    command: 'cd website && pnpm start --no-open',
    url: baseURL,
    reuseExistingServer: true, // Always reuse if server is running
    timeout: 180 * 1000,
    stdout: 'pipe',
  },
  'dawcore-native': {
    // The `@webcomponents` tests run against the dawcore-native Vite example, not
    // the Docusaurus site. A dedicated strict port (not Vite's default
    // 5173) so an unrelated dev server is never mistaken for it and Vite
    // cannot silently fall back to another port.
    command:
      'pnpm exec vite --config examples/dawcore-native/vite.config.ts --port ' +
      dawcoreNativePort +
      ' --strictPort',
    env: { BROWSER: 'none' },
    url: dawcoreNativeURL,
    reuseExistingServer: true,
    timeout: 120 * 1000,
    stdout: 'pipe',
  },
};

export default defineConfig({
  testDir: './e2e',

  /* Compile the selected areas' routes once before the tests race each other for them */
  globalSetup: './e2e/global-setup.ts',

  /* Run tests in parallel */
  fullyParallel: true,

  /* Fail the build on CI if you accidentally left test.only in the source code */
  forbidOnly: !!process.env.CI,

  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,

  /* Limit parallel workers on CI */
  workers: process.env.CI ? 1 : undefined,

  /* Reporter to use */
  reporter: [['html', { open: 'never' }], ['list']],

  /* Shared settings for all projects */
  use: {
    /* Base URL for navigation */
    baseURL,

    /* Collect trace when retrying the failed test */
    trace: 'on-first-retry',

    /* Take screenshot on failure */
    screenshot: 'only-on-failure',
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      // The area filter. A `-g` on the command line is combined with it
      // (Playwright 1.65), it does not replace it.
      grep: selection.grep,
    },
  ],

  /* Start the dev servers the selected areas need */
  webServer: selection.servers.map((server) => webServers[server]),
});
