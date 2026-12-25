/**
 * A held Enter presses a button once, on the web component pages, where a
 * repeat would do harm: Play/Pause, an export, an added or removed track, a
 * toggle.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { holdEnter } from './hold-enter';

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const REPO_ROOT = path.resolve(__dirname, '..');

/**
 * Opens a page of an example that has no server in this suite: its own HTML,
 * with an import map onto the dawcore-native server. The native adapter stands
 * in for the Tone.js one, and the plugin library is empty: enough for the
 * page's own buttons, with no package this server would have to bundle first.
 */
async function openExamplePage(page: Page, file: string) {
  const adapterStub = `import { NativePlayoutAdapter } from '@dawcore/transport';
    export const configureGlobalContext = () => {};
    export const createToneAdapter = () =>
      new NativePlayoutAdapter(new AudioContext({ sampleRate: 48000 }));`;
  const wamStub = `export const fetchWamLibrary = async () => [];
    export const fetchWamDescriptor = async () => ({});`;
  const moduleUrl = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
  const imports = {
    '@dawcore/components': '/@id/@dawcore/components',
    '@dawcore/transport': '/@id/@dawcore/transport',
    '@waveform-playlist/core': '/@id/@waveform-playlist/core',
    '@dawcore/wam': moduleUrl(wamStub),
    '@waveform-playlist/playout': moduleUrl(adapterStub),
    '/faust-precompiled/demo.js': `/@fs${REPO_ROOT}/examples/faust-precompiled/demo.js`,
  };
  const importMap = `<head><script type="importmap">${JSON.stringify({ imports })}</script>`;
  const html = readFileSync(path.join(REPO_ROOT, 'examples', file), 'utf8');
  const url = `${DAWCORE_BASE}/example-page-under-test.html`;
  await page.route(url, (route) =>
    route.fulfill({ contentType: 'text/html', body: html.replace('<head>', () => importMap) })
  );
  // Until `load`, which comes after the page's own modules have run.
  await page.goto(url);
}

test.describe(
  'an export on the effects pages',
  { tag: ['@webcomponents', '@effects', '@export', '@accessibility'] },
  () => {
    const pages = [
      { file: 'dawcore-wam/index.html', name: 'Export WAV' },
      { file: 'dawcore-tone/wam.html', name: 'Export WAV' },
      { file: 'dawcore-wam/faust-precompiled.html', name: 'Export (offline render)' },
    ];
    for (const { file, name } of pages) {
      test(`${file}: a held Enter exports once`, async ({ page }) => {
        await openExamplePage(page, file);
        // An export that is over before the next repeat.
        await page.locator('daw-editor').evaluate((editor: HTMLElement) => {
          Object.assign(editor, {
            exportAudio: async () => new AudioBuffer({ length: 480, sampleRate: 48000 }),
          });
        });
        const exported = page.locator('#log').getByText(/^exported /);

        const button = page.getByRole('button', { name });
        await button.focus();
        await holdEnter(page);
        await expect(exported).toHaveCount(1);
        await expect(button).toBeFocused();

        // A press of its own exports again.
        await page.keyboard.press('Enter');
        await expect(exported).toHaveCount(2);
      });
    }
  }
);

test.describe('a held Enter', { tag: ['@webcomponents', '@accessibility'] }, () => {
  for (const file of ['dawcore-native/programmatic.html', 'dawcore-tone/programmatic.html']) {
    test(`${file}: adds one track, and removes one`, async ({ page }) => {
      await openExamplePage(page, file);
      const tracks = () =>
        page
          .locator('daw-editor')
          .evaluate((editor) => (editor as unknown as { tracks: unknown[] }).tracks.length);
      const add = page.locator('#add-track-empty');
      for (let i = 0; i < 4; i++) await add.click();
      await expect(page.locator('#log').getByText(/addTrack\(\{\}\) → /)).toHaveCount(4);
      const before = await tracks();

      await add.focus();
      await holdEnter(page);
      await expect.poll(tracks).toBe(before + 1);

      await page.locator('#remove-track-last').focus();
      await holdEnter(page);
      await expect.poll(tracks).toBe(before);
    });
  }

  test('on <daw-mute-button> and <daw-solo-button> flips each once', async ({ page }) => {
    await page.goto(`${DAWCORE_BASE}/mixer.html`);
    for (const tag of ['daw-mute-button', 'daw-solo-button']) {
      const button = page.locator(tag).first().getByRole('button');
      await expect(button).not.toHaveAttribute('aria-disabled', 'true');
      await expect(button).toHaveAttribute('aria-pressed', 'false');
      await button.focus();
      await holdEnter(page);
      await expect(button).toHaveAttribute('aria-pressed', 'true');
    }
  });

  test('on <daw-play-pause-button> starts playback, and does not pause it again', async ({
    page,
  }) => {
    await page.goto(`${DAWCORE_BASE}/basic.html`);
    const button = page.locator('daw-play-pause-button').getByRole('button');
    await expect(button).toHaveText('Play');
    await expect(button).not.toHaveAttribute('aria-disabled', 'true');
    await button.focus();
    // Four keydowns: a toggle that follows each ends where it began.
    await holdEnter(page);
    await expect(button).toHaveText('Pause');
    await expect(button).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(button).toHaveText('Play');
  });
});
