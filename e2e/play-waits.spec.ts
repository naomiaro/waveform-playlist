/**
 * #1341: a play that waits for the audio context is shown and can be taken
 * back, in both editors. `AudioContext.resume()` is held here until the test
 * lets it go; a browser holds it by itself while it has seen no user gesture,
 * or while another app has the audio device.
 *
 * The React half runs against `/examples/minimal`, the web components against
 * the dawcore-native Vite example (`basic.html`).
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

interface HeldAudio {
  /** How many times the page asked for the audio to run. */
  asked: number;
  release(): void;
}
type HeldWindow = Window & { heldAudio: HeldAudio };

/** `resume()` changes nothing until `release()`. */
async function holdAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const resume = AudioContext.prototype.resume;
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    const held = { asked: 0, release };
    (window as unknown as { heldAudio: typeof held }).heldAudio = held;
    AudioContext.prototype.resume = async function (this: AudioContext) {
      held.asked++;
      await released;
      return resume.call(this);
    };
  });
}

const asked = (page: Page) =>
  page.evaluate(() => (window as unknown as HeldWindow).heldAudio.asked);
const release = (page: Page) =>
  page.evaluate(() => (window as unknown as HeldWindow).heldAudio.release());

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** The controls while a play waits: Pause is offered, Stop is available. */
async function expectWaiting(page: Page): Promise<void> {
  await expect.poll(() => asked(page)).toBeGreaterThan(0);
  await expect(button(page, 'Pause')).toBeEnabled();
  await expect(button(page, 'Play')).toHaveCount(0);
  await expect(button(page, 'Stop')).toBeEnabled();
}

async function expectAtRest(page: Page): Promise<void> {
  await expect(button(page, 'Play')).toBeEnabled();
  await expect(button(page, 'Stop')).toHaveAttribute('aria-disabled', 'true');
}

test.describe('React: a play that waits for the audio context', { tag: '@react' }, () => {
  const position = (page: Page) => page.getByLabel('Audio position');

  test.beforeEach(async ({ page, baseURL }) => {
    await holdAudio(page);
    await page.goto(`${baseURL}/examples/minimal`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
  });

  test('Pause takes it back, with the focus kept on the button', async ({ page }) => {
    await button(page, 'Play').click();
    await expectWaiting(page);
    await expect(button(page, 'Pause')).toBeFocused();
    await button(page, 'Pause').click();
    await expectAtRest(page);
    await expect(button(page, 'Play')).toBeFocused();

    await release(page);
    // Nothing starts late: the page had a second to do it in.
    await page.waitForTimeout(1000);
    await expectAtRest(page);
    await expect(position(page)).toHaveText('00:00:00.000');
  });

  test('left alone it plays once the audio runs', async ({ page }) => {
    await button(page, 'Play').click();
    await expectWaiting(page);
    await expect(position(page)).toHaveText('00:00:00.000');
    await release(page);
    await expect(position(page)).not.toHaveText('00:00:00.000', { timeout: 10000 });
    await expect(button(page, 'Pause')).toBeEnabled();
  });
});

test.describe('dawcore: a play that waits for the audio context', { tag: '@webcomponents' }, () => {
  interface EditorProbe extends HTMLElement {
    canPlay: boolean;
    currentTime: number;
    isPlaying: boolean;
    isStarting: boolean;
  }
  const state = (page: Page) =>
    page.evaluate(() => {
      const editor = document.querySelector('daw-editor') as EditorProbe;
      const { isPlaying, isStarting, currentTime } = editor;
      return { isPlaying, isStarting, currentTime };
    });

  test.beforeEach(async ({ page }) => {
    await holdAudio(page);
    await page.goto(`${BASE}/basic.html`);
    await page.waitForFunction(
      () => (document.querySelector('daw-editor') as EditorProbe | null)?.canPlay === true,
      undefined,
      { timeout: 30000 }
    );
  });

  test('Pause takes it back, with the focus kept on the button', async ({ page }) => {
    await button(page, 'Play').click();
    await expectWaiting(page);
    expect(await state(page)).toEqual({ isPlaying: false, isStarting: true, currentTime: 0 });
    await expect(button(page, 'Pause')).toBeFocused();
    await button(page, 'Pause').click();
    await expectAtRest(page);
    await expect(button(page, 'Play')).toBeFocused();

    await release(page);
    // Nothing starts late: the page had a second to do it in.
    await page.waitForTimeout(1000);
    expect(await state(page)).toEqual({ isPlaying: false, isStarting: false, currentTime: 0 });
  });

  test('left alone it plays once the audio runs', async ({ page }) => {
    await button(page, 'Play').click();
    await expectWaiting(page);
    await release(page);
    await expect.poll(async () => (await state(page)).currentTime).toBeGreaterThan(0);
    expect(await state(page)).toMatchObject({ isPlaying: true, isStarting: false });
  });
});
