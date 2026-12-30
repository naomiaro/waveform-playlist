/**
 * A held Enter presses a button once, on the web component pages, where a
 * repeat would do harm: Play/Pause, an export, an added or removed track, a
 * toggle.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { holdEnter } from './hold-enter';
import { addTimedMicrophone } from './timed-microphone';

interface EditorProbe {
  recordingStream: MediaStream | null;
  selectedTrackId: string | null;
  addTrack(config: object): Promise<string>;
}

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
    export const isNativeGlobalContext = () => true;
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

  for (const file of ['dawcore-native/programmatic.html', 'dawcore-tone/programmatic.html']) {
    test(`${file}: each other button that adds or removes does it once`, async ({ page }) => {
      await openExamplePage(page, file);
      const log = page.locator('#log');
      await expect(log.getByText('editor.ready()')).toHaveCount(1);
      const buttons: [string, RegExp][] = [
        ['add-track-src', /addTrack\(\{src\}\) → /],
        ['add-track-multiclip', /addTrack\(multi-clip\) → /],
        // Room for the clip that comes next.
        ['add-track-empty', /addTrack\(\{\}\) → /],
        ['add-clip', /addClip → /],
        ['remove-clip-first', /removeClip\(/],
        ['dom-append-track', /appended <daw-track /],
        ['dom-append-clip', /appended <daw-audio-clip> /],
      ];
      for (const [id, line] of buttons) {
        await page.locator('#' + id).focus();
        await holdEnter(page);
        await expect(log.getByText(line)).not.toHaveCount(0);
      }
      // The add that takes longest to report has reported: count them all.
      for (const [, line] of buttons) await expect(log.getByText(line)).toHaveCount(1);
    });
  }

  for (const file of [
    'dawcore-wam/faust-precompiled.html',
    'dawcore-tone/faust-precompiled.html',
  ]) {
    test(`${file}: adds one effect`, { tag: '@effects' }, async ({ page }) => {
      await openExamplePage(page, file);
      await page.locator('daw-editor').evaluate((editor: HTMLElement) => {
        Object.assign(editor, { addWamPlugin: async () => 'stub' });
      });
      const log = page.locator('#log');
      await page.locator('#add-wam').focus();
      await holdEnter(page);
      await expect(log.getByText('added WAM tremolo (stub)')).toHaveCount(1);
      // The compiled worklet is not served here: one press, one refusal.
      await page.locator('#add-worklet').focus();
      await holdEnter(page);
      await expect(log.getByText('AudioWorklet route failed')).toHaveCount(1);
    });
  }

  for (const [file, selector] of [
    ['beats-grid.html', '#metro-toggle'],
    ['metronome.html', '#count-in-btn'],
    ['automation.html', '#metronome-btn'],
  ]) {
    test(`${file}: flips its own toggle once`, async ({ page }) => {
      await page.goto(`${DAWCORE_BASE}/${file}`);
      const button = page.locator(selector);
      // Each page draws the state in its own way: a class, or the border's colour.
      const look = () =>
        button.evaluate((element) => element.className + ' ' + element.style.borderColor);
      const before = await look();
      await button.focus();
      await holdEnter(page);
      expect(await look()).not.toBe(before);
    });
  }

  test("controls-slot.html: opens the page's own menu once", async ({ page }) => {
    await page.goto(`${DAWCORE_BASE}/controls-slot.html`);
    const fx = page.locator('#fx-lead');
    await expect(fx).toBeHidden();
    await page.getByRole('button', { name: 'FX' }).focus();
    await holdEnter(page);
    await expect(fx).toBeVisible();
  });

  test('controls-slot.html: takes the strip out once', async ({ page }) => {
    await page.goto(`${DAWCORE_BASE}/controls-slot.html`);
    const strip = page.locator('[slot="controls"]:has(.fx)');
    await expect(strip).toHaveCount(1);
    await page.locator('#toggle-lead').focus();
    await holdEnter(page);
    await expect(strip).toHaveCount(0);
  });

  test('dawcore-tone/midi-load.html: loads the file once', async ({ page }) => {
    await openExamplePage(page, 'dawcore-tone/midi-load.html');
    await page.locator('daw-editor').evaluate((editor: HTMLElement) => {
      const calls = { count: 0 };
      Object.assign(window, { calls });
      Object.assign(editor, {
        loadMidi: async () => {
          calls.count++;
          return { trackIds: [], bpm: 120, timeSignature: [4, 4], name: '', duration: 0 };
        },
      });
    });
    await page.locator('#load-url').focus();
    await holdEnter(page);
    expect(
      await page.evaluate(() => (window as unknown as { calls: { count: number } }).calls.count)
    ).toBe(1);
  });

  test(
    'across the end of a take presses nothing a second time',
    { tag: '@recording' },
    async ({ page }) => {
      await addTimedMicrophone(page);
      await page.goto(`${DAWCORE_BASE}/record.html`);
      await page.getByRole('button', { name: 'Enable Mic' }).click();
      const record = page.getByRole('button', { name: 'Record', exact: true });
      await expect(record).not.toHaveAttribute('aria-disabled', 'true');
      await page.waitForFunction(
        () => !!(document.querySelector('daw-editor') as unknown as EditorProbe).recordingStream
      );
      await page.evaluate(async () => {
        const editor = document.querySelector('daw-editor') as unknown as EditorProbe;
        editor.selectedTrackId = await editor.addTrack({ name: 'Voice' });
      });
      const mute = page.getByRole('button', { name: 'Mute, Voice' });
      const remove = page.getByRole('button', { name: 'Remove track Voice' });
      // Escape ends the take while Enter is held.
      const endTake = async () => {
        await expect(record).toHaveAttribute('aria-pressed', 'true');
        await page.keyboard.press('Escape');
        await expect(record).not.toHaveAttribute('aria-disabled', 'true');
      };

      // Enter began while the button was unavailable.
      for (const button of [mute, remove]) {
        await record.click();
        await expect(button).toHaveAttribute('aria-disabled', 'true');
        await button.focus();
        await holdEnter(page, endTake);
        await expect(button).not.toHaveAttribute('aria-disabled', 'true');
        await expect(mute).toHaveAttribute('aria-pressed', 'false');
        await expect(remove).toHaveCount(1);
      }

      // Enter began it: the button is available, unavailable and available again.
      await record.focus();
      await holdEnter(page, endTake);
      await expect(record).toBeFocused();
      await expect(record).toHaveAttribute('aria-pressed', 'false');
      await expect(record).not.toHaveAttribute('aria-disabled', 'true');
    }
  );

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
