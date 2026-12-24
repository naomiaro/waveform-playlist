/**
 * The dawcore-native effects page redraws a rack on every change, which
 * replaces the button that was pressed. The focus goes on in the new rack.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { holdEnter } from './hold-enter';

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

test.describe(
  'dawcore-native effects page',
  { tag: ['@webcomponents', '@effects', '@accessibility'] },
  () => {
    test('the focus stays in the rack after Bypass and Remove', async ({ page }) => {
      await page.goto(`${DAWCORE_BASE}/effects.html`);
      const add = page.locator('#add-compressor');
      await add.click();
      await add.click();
      const rack = page.locator('#master-rack');
      const bypasses = rack.getByRole('button', { name: 'Bypass' });
      const removes = rack.getByRole('button', { name: 'Remove' });
      await expect(removes).toHaveCount(2);

      await bypasses.nth(1).focus();
      await page.keyboard.press('Enter');
      await expect(bypasses.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect(bypasses.nth(1)).toBeFocused();

      await removes.first().focus();
      await page.keyboard.press('Enter');
      await expect(removes).toHaveCount(1);
      await expect(removes).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(removes).toHaveCount(0);
      await expect(add).toBeFocused();
    });

    test('a held Enter removes one effect, toggles Bypass once and adds one', async ({ page }) => {
      await page.goto(`${DAWCORE_BASE}/effects.html`);
      const add = page.locator('#add-compressor');
      const rack = page.locator('#master-rack');
      const removes = rack.getByRole('button', { name: 'Remove' });
      const bypass = rack.getByRole('button', { name: 'Bypass' }).first();
      for (let i = 0; i < 3; i++) await add.click();
      await expect(removes).toHaveCount(3);

      await bypass.focus();
      await holdEnter(page);
      await expect(bypass).toHaveAttribute('aria-pressed', 'true');

      await removes.first().focus();
      await holdEnter(page);
      await expect(removes).toHaveCount(2);

      await add.focus();
      await holdEnter(page);
      await expect(removes).toHaveCount(3);
    });
  }
);

const REPO_ROOT = path.resolve(__dirname, '..');

/**
 * Opens a page of an example that has no server in this suite: its own HTML,
 * with an import map onto the dawcore-native server. The native adapter stands
 * in for the Tone.js one, and the plugin library is empty: enough for the
 * page's own buttons, with no package this server would have to bundle first.
 */
async function openWamPage(page: Page, file: string) {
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
    '@dawcore/wam': moduleUrl(wamStub),
    '@waveform-playlist/playout': moduleUrl(adapterStub),
  };
  const importMap = `<head><script type="importmap">${JSON.stringify({ imports })}</script>`;
  const html = readFileSync(path.join(REPO_ROOT, 'examples', file), 'utf8');
  const url = `${DAWCORE_BASE}/wam-page-under-test.html`;
  await page.route(url, (route) =>
    route.fulfill({ contentType: 'text/html', body: html.replace('<head>', () => importMap) })
  );
  await page.goto(url);
}

test.describe(
  'dawcore WAM pages',
  { tag: ['@webcomponents', '@effects', '@export', '@accessibility'] },
  () => {
    for (const file of ['dawcore-wam/index.html', 'dawcore-tone/wam.html']) {
      test(`${file}: a held Enter on Export WAV exports once`, async ({ page }) => {
        await openWamPage(page, file);
        // The page's script has run to its end, the export button included.
        await expect(page.locator('#racks').getByText('Master').first()).toBeVisible();
        // An export that is over before the next repeat.
        await page.locator('#editor').evaluate((editor: HTMLElement) => {
          Object.assign(editor, {
            exportAudio: async () => new AudioBuffer({ length: 480, sampleRate: 48000 }),
          });
        });
        const exported = page.locator('#log').getByText(/^exported /);

        const button = page.getByRole('button', { name: 'Export WAV' });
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
