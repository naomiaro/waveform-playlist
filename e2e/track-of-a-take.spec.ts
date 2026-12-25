import { test, expect, type Page } from '@playwright/test';
import { addTimedMicrophone } from './timed-microphone';

/** Holds a key as a finger does: the browser marks the later presses as repeats. */
async function hold(page: Page, key: string, whileHeld: () => Promise<void>): Promise<void> {
  await page.keyboard.down(key);
  for (let i = 0; i < 3; i++) await page.keyboard.down(key);
  await whileHeld();
  for (let i = 0; i < 3; i++) await page.keyboard.down(key);
  await page.keyboard.up(key);
}

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/**
 * The track of a take stays until the take is saved (maintainer, 2026-12-24),
 * in both editors, with a real capture. The cases are in the unit tests:
 * engine's and browser's `trackOfATake` / `removeDuringTake`, dawcore's
 * `daw-editor-track-of-a-take`.
 */

test(
  'React: Remove is unavailable during a take, and the take is saved',
  {
    tag: ['@react', '@recording', '@accessibility'],
  },
  async ({ page, baseURL }) => {
    await page.context().grantPermissions(['microphone'], { origin: new URL(baseURL!).origin });
    await addTimedMicrophone(page);
    await page.goto(`${baseURL}/examples/recording`);
    await expect(page.locator('[data-waveform-state="ready"]')).toHaveCount(1, { timeout: 30000 });
    await page.getByRole('combobox', { name: /Microphone/ }).selectOption('timed');
    const names = page.locator('[data-track-name]');
    for (const count of [1, 2]) {
      await page.getByRole('button', { name: '+ New Track' }).click();
      await expect(names).toHaveCount(count);
    }
    const [first, second] = await names.allTextContents();
    const remove = page.getByRole('button', { name: `Remove track ${first}` });
    await page.getByRole('button', { name: `Mute, ${first}` }).focus();
    await page.keyboard.press('r');
    const time = page.locator('[aria-label="Audio position"]');
    await expect
      .poll(async () => Number((await time.textContent())!.split(':').at(-1)), { timeout: 15000 })
      .toBeGreaterThan(0.5);

    await expect(remove).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('button', { name: `Remove track ${second}` })).not.toHaveAttribute(
      'aria-disabled'
    );
    await remove.focus();
    await page.keyboard.press('Enter');
    await expect(names).toHaveCount(2);
    await expect(remove).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(remove).not.toHaveAttribute('aria-disabled');
    await expect(remove).toBeFocused();
    // A clip has more than one element with its id.
    const clipIds = () =>
      page
        .locator('[data-clip-id]')
        .evaluateAll((els) => new Set(els.map((el) => el.getAttribute('data-clip-id'))).size);
    await expect.poll(clipIds).toBe(1);
    await page.keyboard.press('Enter');
    await expect(names).toHaveText([second]);
  }
);

test(
  'React: a press that began on the unavailable Remove does not remove the track',
  { tag: ['@react', '@recording', '@accessibility'] },
  async ({ page, baseURL }) => {
    await page.context().grantPermissions(['microphone'], { origin: new URL(baseURL!).origin });
    await addTimedMicrophone(page);
    await page.goto(`${baseURL}/examples/recording`);
    await expect(page.locator('[data-waveform-state="ready"]')).toHaveCount(1, { timeout: 30000 });
    await page.getByRole('combobox', { name: /Microphone/ }).selectOption('timed');
    await page.getByRole('button', { name: '+ New Track' }).click();
    const names = page.locator('[data-track-name]');
    await expect(names).toHaveCount(1);
    const name = (await names.textContent())!;
    const remove = page.getByRole('button', { name: `Remove track ${name}` });
    const time = page.locator('[aria-label="Audio position"]');
    const record = async () => {
      await page.getByRole('button', { name: `Mute, ${name}` }).focus();
      await page.keyboard.press('r');
      await expect
        .poll(async () => Number((await time.textContent())!.split(':').at(-1)), { timeout: 15000 })
        .toBeGreaterThan(0.3);
      await expect(remove).toHaveAttribute('aria-disabled', 'true');
    };
    const isAvailable = () => expect(remove).not.toHaveAttribute('aria-disabled');

    // Space ends the take, and is held on until the button is available.
    await record();
    await remove.focus();
    await hold(page, ' ', isAvailable);
    await expect(names).toHaveText([name]);

    // A mouse button pressed on it while the take ends another way.
    await record();
    await remove.hover();
    await page.mouse.down();
    await page.keyboard.press('Escape');
    await isAvailable();
    await page.mouse.up();
    await expect(names).toHaveText([name]);

    // The next press is the button's own.
    await remove.click();
    await expect(names).toHaveCount(0);
  }
);

interface Editor extends HTMLElement {
  tracks: Array<{ trackId: string; name: string }>;
  arrangement: {
    addTrack(track: object, options: object): void;
    getTracks(): Array<{ id: string; name: string; clips: unknown[] }>;
    undo(): void;
  };
  canPlay: boolean;
  isRecording: boolean;
  currentTime: number;
  recordingStream: MediaStream | null;
  startRecording(stream: MediaStream, options: object): Promise<void>;
  stopRecording(): Promise<void>;
  addTrack(config: object): Promise<string>;
  removeTrack(id: string): void;
}

test.describe('<daw-editor>', { tag: ['@webcomponents', '@recording'] }, () => {
  /** A take of half a second on the track `name`, still running. */
  async function record(page: Page, name: string): Promise<void> {
    await page.evaluate(async (wanted) => {
      const editor = document.querySelector('daw-editor') as unknown as Editor;
      const trackId = editor.tracks.find((t) => t.name === wanted)!.trackId;
      await editor.startRecording(editor.recordingStream!, { trackId, overdub: true });
    }, name);
    await page.waitForFunction(() => {
      const editor = document.querySelector('daw-editor') as unknown as Editor;
      return editor.isRecording && editor.currentTime > 0.5;
    });
  }
  /** The name of a new track with no element. */
  const firstTrack = (page: Page) =>
    page.evaluate(async () => {
      const editor = document.querySelector('daw-editor') as unknown as Editor;
      if (editor.tracks.length === 0) await editor.addTrack({ name: 'First' });
      return editor.tracks[0].name;
    });
  test.beforeEach(async ({ page }) => {
    await addTimedMicrophone(page);
    await page.goto(`${DAWCORE_BASE}/record.html`);
    await page.waitForFunction(
      () => (document.querySelector('daw-editor') as unknown as Editor | null)?.canPlay === true
    );
    await page.getByRole('button', { name: 'Enable Mic' }).click();
    await page.waitForFunction(
      () => !!(document.querySelector('daw-editor') as unknown as Editor).recordingStream
    );
    await page.evaluate(() => {
      const seen: unknown[] = [];
      Object.assign(window, { seen });
      const editor = document.querySelector('daw-editor')!;
      for (const type of ['daw-error', 'daw-recording-complete', 'daw-recording-error']) {
        editor.addEventListener(type, (event) => {
          const { operation, error, audioBuffer } = (event as CustomEvent).detail;
          seen.push([type, operation ?? error?.message, (audioBuffer?.duration ?? 0) > 0.3]);
        });
      }
    });
  });
  const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: unknown }).seen);

  test('a <daw-track> the page takes out during a take leaves its track, and the take is saved', async ({
    page,
  }) => {
    await page.evaluate(() => {
      const track = document.createElement('daw-track');
      track.setAttribute('name', 'Declared');
      document.querySelector('daw-editor')!.append(track);
    });
    const remove = page.getByRole('button', { name: 'Remove track Declared' });
    await expect(remove).toBeVisible();
    await record(page, 'Declared');
    await expect(remove).toHaveAttribute('aria-disabled', 'true');
    await page.evaluate(() => document.querySelector('daw-track[name="Declared"]')!.remove());
    await expect.poll(() => seen(page)).toEqual([['daw-error', 'remove-track', false]]);
    await page.evaluate(() =>
      (document.querySelector('daw-editor') as unknown as Editor).stopRecording()
    );
    expect(await seen(page)).toEqual([
      ['daw-error', 'remove-track', false],
      ['daw-recording-complete', undefined, true],
    ]);
    expect(
      await page.evaluate(
        () =>
          (document.querySelector('daw-editor') as unknown as Editor).arrangement
            .getTracks()
            .find((t) => t.name === 'Declared')?.clips.length
      )
    ).toBe(1);
    await expect(remove).not.toHaveAttribute('aria-disabled', 'true');
    await remove.click();
    await expect(remove).toHaveCount(0);
  });

  test('a press that began on the unavailable Remove does not remove the track', async ({
    page,
  }) => {
    await page.evaluate(() => {
      const track = document.createElement('daw-track');
      track.setAttribute('name', 'Declared');
      document.querySelector('daw-editor')!.append(track);
    });
    const remove = page.getByRole('button', { name: 'Remove track Declared' });
    const isAvailable = () => expect(remove).not.toHaveAttribute('aria-disabled', 'true');
    await expect(remove).toBeVisible();
    await record(page, 'Declared');
    await remove.focus();
    await hold(page, ' ', isAvailable);
    await expect(remove).toHaveCount(1);

    await record(page, 'Declared');
    await expect(remove).toHaveAttribute('aria-disabled', 'true');
    await remove.hover();
    await page.mouse.down();
    await page.keyboard.press('Escape');
    await isAvailable();
    await page.mouse.up();
    await expect(remove).toHaveCount(1);

    await remove.click();
    await expect(remove).toHaveCount(0);
  });

  test('a press that began on the unavailable Record starts no second take', async ({ page }) => {
    const button = page.getByRole('button', { name: 'Record', exact: true });
    const isAvailable = () => expect(button).not.toHaveAttribute('aria-disabled', 'true');
    // This page takes the press over with a capture listener on the element.
    await page.evaluate(() => {
      const starts: string[] = [];
      Object.assign(window, { starts });
      document
        .querySelector('daw-editor')!
        .addEventListener('daw-recording-start', (event) =>
          starts.push((event as CustomEvent<{ trackId: string }>).detail.trackId)
        );
    });
    const starts = () =>
      page.evaluate(() => (window as unknown as { starts: string[] }).starts.length);

    await record(page, await firstTrack(page));
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await button.hover();
    await page.mouse.down();
    await page.keyboard.press('Escape');
    await isAvailable();
    await page.mouse.up();
    // A take of its own would start at once: the next one is the test's.
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(await starts()).toBe(1);

    // Shift is tapped while Space, which ended the take, is held.
    await record(page, await firstTrack(page));
    await button.focus();
    await page.keyboard.down(' ');
    await isAvailable();
    await page.keyboard.press('Shift');
    await page.keyboard.down(' ');
    await page.keyboard.up(' ');
    expect(await starts()).toBe(2);

    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(await starts()).toBe(3);
  });

  test('an Undo takes the track of a take: the loss is told at the end, with the audio', async ({
    page,
  }) => {
    await page.evaluate(() => {
      const editor = document.querySelector('daw-editor') as unknown as Editor;
      const mix = { muted: false, soloed: false, volume: 1, pan: 0 };
      editor.arrangement.addTrack(
        { id: 'undone', name: 'Undone', kind: 'audio', clips: [], ...mix },
        { undoable: true }
      );
    });
    await record(page, 'Undone');
    await page.evaluate(async () => {
      const editor = document.querySelector('daw-editor') as unknown as Editor;
      editor.arrangement.undo();
      await editor.stopRecording();
    });
    expect(await seen(page)).toEqual([
      [
        'daw-recording-error',
        'The recording on "Undone" could not be saved: the track is gone.',
        true,
      ],
    ]);
  });
});
