import { chromium, type FullConfig } from '@playwright/test';
import { selectAreas } from './areas';

/**
 * Warm the dev server before any test runs.
 *
 * The Docusaurus dev server compiles each route lazily, on its first
 * request. With parallel workers, the first tests to reach a route used to
 * pay that compile inside their own `beforeEach` — and regularly ran out of
 * their 30 s readiness timeout, failing a different handful of tests on
 * every run (most often the first few in `effects.spec.ts`).
 *
 * Visiting every route once here moves the compile out of the tests. A
 * route that fails to warm only logs: the tests themselves are still the
 * judge of whether a page works.
 *
 * The routes are those of the areas this run selects (`E2E_AREA`,
 * `e2e/areas.ts`): all of them for a full run, none for a run of the
 * `webcomponents` area alone, whose tests load the Vite example.
 */
const WARMUP_TIMEOUT_MS = 180_000;

export default async function globalSetup(config: FullConfig): Promise<void> {
  const baseURL = config.projects[0]?.use.baseURL;
  const { routes } = selectAreas(process.env.E2E_AREA);
  if (!baseURL || routes.length === 0) {
    return;
  }
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const route of routes) {
      try {
        await page.goto(baseURL + route, { timeout: WARMUP_TIMEOUT_MS });
        // The page's own <h1> proves the route's bundle compiled and rendered.
        await page.waitForSelector('h1', { timeout: WARMUP_TIMEOUT_MS });
      } catch (err) {
        console.warn('[e2e warmup] ' + route + ' did not warm up: ' + String(err).split('\n')[0]);
      }
    }
  } finally {
    await browser.close();
  }
}
