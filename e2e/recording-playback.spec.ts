/**
 * The recording page: what pauses or stops playback ends the take, a take
 * starts only at rest, and nothing moves the playhead during one (#1294).
 */
import { test, expect, type Page } from '@playwright/test';
import { addTimedMicrophone, expectInStep } from './timed-microphone';

const PX_PER_SECOND = 48000 / 1024;

interface Clip {
  name?: string;
  start: number;
  duration: number;
  offset: number;
  audioBuffer: AudioBuffer;
}
interface PageArrangement {
  takes: readonly unknown[];
  getTracks(): { clips: Clip[] }[];
}
declare global {
  interface Window {
    __arrangement: PageArrangement;
    __play: () => Promise<void>;
    __slowWorklets: boolean;
  }
}

/** The page's arrangement, read from the React tree: the page publishes none. */
function findArrangement() {
  const row = document.querySelector('[data-waveform-state]')!;
  const key = Object.keys(row).find((name) => name.startsWith('__reactFiber$'))!;
  type Fiber = { memoizedProps?: { arrangement?: PageArrangement }; return: Fiber | null };
  let fiber = (row as unknown as Record<string, Fiber | null>)[key];
  while (fiber && !fiber.memoizedProps?.arrangement) fiber = fiber.return;
  if (!fiber) throw new Error('No component above the view has an arrangement prop');
  window.__arrangement = fiber.memoizedProps!.arrangement!;
}

/** `play()` of the provider, for a page that does not wait for the take. */
function findPlay() {
  const row = document.querySelector('[data-waveform-state]')!;
  const key = Object.keys(row).find((name) => name.startsWith('__reactFiber$'))!;
  type Value = { play?: () => Promise<void>; seekTo?: unknown };
  type Fiber = { memoizedProps?: { value?: Value }; return: Fiber | null };
  let fiber = (row as unknown as Record<string, Fiber | null>)[key];
  while (fiber && !(fiber.memoizedProps?.value?.play && fiber.memoizedProps.value.seekTo)) {
    fiber = fiber.return;
  }
  if (!fiber) throw new Error('No provider above the view has a play()');
  window.__play = fiber.memoizedProps!.value!.play!;
}

/** What is heard, as the provider's playhead reads it, but not only once a frame. */
function followHeard() {
  const row = document.querySelector('[data-waveform-state]')!;
  const key = Object.keys(row).find((name) => name.startsWith('__reactFiber$'))!;
  type Value = Partial<
    Record<'getPlaybackTime' | 'getLookAhead' | 'getOutputLatency', () => number>
  >;
  type Fiber = { memoizedProps?: { value?: Value }; return: Fiber | null };
  let fiber = (row as unknown as Record<string, Fiber | null>)[key];
  while (fiber && !fiber.memoizedProps?.value?.getPlaybackTime) fiber = fiber.return;
  if (!fiber) throw new Error('No provider above the view has the engine refs');
  const refs = fiber.memoizedProps!.value as Required<Value>;
  window.__mic.followPlayhead(() => {
    const played = refs.getPlaybackTime();
    return { played, heard: played - refs.getLookAhead() - refs.getOutputLatency() };
  });
}

/** Once `__slowWorklets` is set, a worklet module takes 600 ms more to load. */
function slowWorklets() {
  const { addModule } = AudioWorklet.prototype;
  AudioWorklet.prototype.addModule = async function (...args) {
    if (window.__slowWorklets) await new Promise((resolve) => setTimeout(resolve, 600));
    return addModule.apply(this, args);
  };
}

const readout = (page: Page) => page.locator('[aria-label="Audio position"]');

/** Seconds shown by the position readout (hh:mm:ss.mmm). */
async function position(page: Page): Promise<number> {
  const [h, m, s] = ((await readout(page).textContent()) ?? '').split(':').map(Number);
  return h * 3600 + m * 60 + s;
}

async function openWithTrack(page: Page, baseURL: string | undefined) {
  await page.context().grantPermissions(['microphone'], {
    origin: new URL(baseURL ?? 'http://localhost:3000').origin,
  });
  await addTimedMicrophone(page);
  await page.goto(`${baseURL}/examples/recording`);
  await expect(page.locator('[data-waveform-state="ready"]')).toHaveCount(1, { timeout: 30000 });
  await page.getByRole('combobox', { name: /Microphone/ }).selectOption('timed');
  await page.getByRole('button', { name: '+ New Track' }).click();
  await expect(page.locator('[data-track-row]')).toHaveCount(1);
  await page.evaluate(findArrangement);
  await page.evaluate(followHeard);
}

/** Presses the timeline `seconds` from its start, in the first row. */
async function pressAt(page: Page, seconds: number) {
  let box: { x: number; y: number; height: number } | null = null;
  await expect(async () => {
    box = await page.locator('[data-track-row]').first().boundingBox();
    expect(box).toBeTruthy();
  }).toPass({ timeout: 5000 });
  await page.mouse.click(box!.x + seconds * PX_PER_SECOND, box!.y + box!.height / 2);
}

async function record(page: Page, start: number) {
  await page.getByRole('button', { name: 'Record', exact: true, pressed: false }).click();
  // The toolbar's button: the clip of an earlier take has the same name.
  await expect(
    page.getByRole('button', { name: 'Record', exact: true, pressed: true }).first()
  ).toBeVisible({
    timeout: 15000,
  });
  await expect.poll(() => position(page), { timeout: 10000 }).toBeGreaterThan(start + 0.8);
  // A key belongs to the page.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

const stopButton = (page: Page) => page.getByRole('button', { name: 'Stop', exact: true });

const pauseButton = (page: Page) => page.getByRole('button', { name: 'Pause', exact: true });

const savedTake = async (page: Page) => {
  await expect(
    page.getByRole('button', { name: 'Record', exact: true, pressed: false })
  ).toBeVisible({
    timeout: 30000,
  });
  return page.evaluate(() => {
    const clips = window.__arrangement.getTracks()[0].clips;
    return clips.map((clip) => ({
      start: clip.start,
      duration: clip.duration,
      check: window.__mic.check(clip),
    }));
  });
};

test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

test.describe('A take and playback (#1294)', { tag: ['@react', '@recording'] }, () => {
  for (const [name, press] of [
    ['the one Stop button', (page: Page) => stopButton(page).click()],
    [
      'Space on the unavailable Play/Pause button',
      async (page: Page) => {
        await pauseButton(page).focus();
        await page.keyboard.press('Space');
      },
    ],
    ['Space', (page: Page) => page.keyboard.press('Space')],
    ['Escape', (page: Page) => page.keyboard.press('Escape')],
  ] as const) {
    test(`${name} ends the take and saves it`, async ({ page, baseURL }) => {
      await openWithTrack(page, baseURL);
      await record(page, 0);
      await expect(pauseButton(page)).toHaveAttribute('aria-disabled', 'true');
      await pauseButton(page).click({ force: true });
      expect(await page.evaluate(() => window.__arrangement.takes.length)).toBe(1);
      const time = await position(page);
      await press(page);
      const clips = await savedTake(page);
      expect(clips).toHaveLength(1);
      expect(clips[0].start).toBe(0);
      // It ran up to the press.
      expect(clips[0].duration).toBeGreaterThan(time - 0.4);
      expectInStep(clips[0].check, clips[0].duration);
      await expect.poll(() => position(page)).toBe(0);
      await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    });
  }

  test('a take does not start while the playlist plays; it does where it was paused', async ({
    page,
    baseURL,
  }) => {
    await openWithTrack(page, baseURL);
    const recordButton = page.getByRole('button', { name: 'Record', exact: true, pressed: false });
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(recordButton).toHaveAttribute('aria-disabled', 'true');
    await expect.poll(() => position(page)).toBeGreaterThan(0.5);
    await recordButton.click({ force: true });
    await page.keyboard.press('r');
    await page.keyboard.press('Shift+R');
    expect(await page.evaluate(() => window.__arrangement.takes.length)).toBe(0);
    await expect(page.locator('[data-track-row]')).toHaveCount(1);

    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(recordButton).not.toHaveAttribute('aria-disabled', 'true');
    const start = await position(page);
    await record(page, start);
    await stopButton(page).click();
    const [clip] = await savedTake(page);
    expect(Math.abs(clip.start - start)).toBeLessThan(0.01);
    expectInStep(clip.check, clip.duration);
    await expect.poll(() => position(page)).toBeCloseTo(start, 2);
  });

  test('a play that does not wait for the take: the preview and the clip start at one pixel', async ({
    page,
    baseURL,
  }) => {
    await page.addInitScript(slowWorklets);
    await openWithTrack(page, baseURL);
    await pressAt(page, 2);
    const start = await position(page);
    await page.evaluate(findPlay);
    await page.evaluate(() => (window.__slowWorklets = true));
    await page.getByRole('button', { name: 'Record', exact: true, pressed: false }).click();
    await page.waitForFunction(() => window.__arrangement.takes.length > 0);
    await page.evaluate(() => window.__play());

    const drawn = page.locator('[data-clip-container]');
    const left = () => drawn.evaluate((element) => (element as HTMLElement).style.left);
    await expect(drawn).toHaveCount(1, { timeout: 15000 });
    const preview = await left();
    await expect.poll(() => position(page)).toBeGreaterThan(start + 2);
    await stopButton(page).click();
    const [clip] = await savedTake(page);
    // The capture began while playback already ran.
    expect(clip.start).toBeGreaterThan(start + 0.4);
    await expect(drawn).toHaveCount(1);
    expect(await left()).toBe(preview);
    expect(parseFloat(preview)).toBe(Math.floor(clip.start * PX_PER_SECOND));
  });

  test('nothing moves the playhead during a take, and Stop returns to where it began', async ({
    page,
    baseURL,
  }) => {
    await openWithTrack(page, baseURL);
    await pressAt(page, 2);
    const start = await position(page);
    expect(Math.abs(start - 2)).toBeLessThan(0.05);
    await record(page, start);

    const rewind = page.getByRole('button', { name: 'Rewind' });
    await expect(rewind).toHaveAttribute('aria-disabled', 'true');
    await rewind.click({ force: true });
    await page.keyboard.press('0');
    await pressAt(page, 9);
    const moved = await position(page);
    expect(moved).toBeGreaterThan(start + 0.8);
    expect(moved).toBeLessThan(start + 5);

    await stopButton(page).click();
    const [clip] = await savedTake(page);
    await expect.poll(() => position(page)).toBeCloseTo(start, 2);
    expect(Math.abs(clip.start - start)).toBeLessThan(0.01);
    expectInStep(clip.check, clip.duration);
    await expect(rewind).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('a take skips the output latency of the browser, or the round trip that was typed in', async ({
    page,
    baseURL,
  }) => {
    await openWithTrack(page, baseURL);
    const offsets = () =>
      page.evaluate(() => window.__arrangement.getTracks()[0].clips.map((clip) => clip.offset));
    await record(page, 0);
    await stopButton(page).click();
    await savedTake(page);
    // Tone.js's look-ahead is 0.1 s. More than that proves that the latency is
    // read from the browser's context, behind a private field of Tone's.
    const [reported] = await offsets();
    expect(reported).toBeGreaterThan(0.102);
    expect(reported).toBeLessThan(0.28);

    await page.getByRole('spinbutton', { name: /Round.trip/ }).fill('0.5');
    await record(page, 0);
    await stopButton(page).click();
    // Both takes begin at 0, and the second replaces what it covers: the whole first
    // one when it is the longer, so the number of clips does not tell that it is saved.
    // The look-ahead, the round trip, and the time the capture was ahead of the playback.
    await expect.poll(async () => (await offsets()).at(-1)).toBeGreaterThan(0.599);
    expect((await offsets()).at(-1)).toBeLessThan(0.7);
  });
});
