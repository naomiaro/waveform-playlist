/**
 * dawcore spectrogram render-mode e2e.
 *
 * These tests run against the dawcore-native Vite example, not the
 * Docusaurus site. `playwright.config.ts` starts that server itself (on
 * port 5273 by default) and passes its URL in `DAWCORE_NATIVE_URL`; set that
 * variable, or `DAWCORE_NATIVE_PORT`, to point at a different one.
 */
import { test, expect, type Page } from '@playwright/test';

// Area tags (e2e/areas.ts), named here where the line would not fit.
const WEBCOMPONENTS_SPECTROGRAM = { tag: ['@webcomponents', '@spectrogram'] };

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/** The spectrogram tracks of the page: Kick, Claps and Synth. */
const SPECTROGRAM_TRACKS = 3;

interface ReadyEvent {
  trackId: string;
  generation: number;
}

/** Every `daw-spectrogram-ready` since the page opened. */
const readyEvents = (page: Page): Promise<ReadyEvent[]> =>
  page.evaluate(() => (window as unknown as { __ready: ReadyEvent[] }).__ready);

async function waitForEveryTrack(page: Page): Promise<void> {
  await expect
    .poll(async () => new Set((await readyEvents(page)).map((event) => event.trackId)).size, {
      timeout: 20000,
    })
    .toBe(SPECTROGRAM_TRACKS);
}

test.describe('dawcore spectrogram render-mode', WEBCOMPONENTS_SPECTROGRAM, () => {
  test.beforeEach(async ({ page }) => {
    // Before the page's own scripts: a listener added after the load can miss
    // the events it waits for.
    await page.addInitScript(() => {
      const ready: ReadyEvent[] = [];
      (window as unknown as { __ready: ReadyEvent[] }).__ready = ready;
      window.addEventListener('daw-spectrogram-ready', (event) => {
        const { trackId, generation } = (event as CustomEvent<ReadyEvent>).detail;
        ready.push({ trackId, generation });
      });
    });
    await page.goto(`${BASE}/spectrogram.html`);
  });

  test('renders <daw-spectrogram> for spectrogram tracks and <daw-waveform> for waveform tracks', async ({
    page,
  }) => {
    await waitForEveryTrack(page);

    await expect(page.locator('daw-spectrogram')).toHaveCount(4); // Kick + Claps + Synth(stereo) = 4
    await expect(page.locator('daw-waveform').first()).toBeAttached();
  });

  test('color map change fires a fresh daw-spectrogram-ready event', async ({ page }) => {
    await waitForEveryTrack(page);
    const before = Math.max(...(await readyEvents(page)).map((event) => event.generation));

    await page.selectOption('#colormap', 'viridis');

    // A draw that the change started has a later generation.
    await expect
      .poll(async () => (await readyEvents(page)).some((event) => event.generation > before), {
        timeout: 20000,
      })
      .toBe(true);
  });
});
