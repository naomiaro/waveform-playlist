/**
 * The recording page: Play, Pause and Stop act on the take and on playback
 * together, and nothing moves the playhead during a take (#1294).
 */
import { test, expect, type Page } from '@playwright/test';
import { addTimedMicrophone, stepOf } from './timed-microphone';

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
  await page.evaluate((selector) => {
    const element = document.querySelector(selector)!;
    window.__mic.followPlayhead(() => {
      const [h, m, s] = (element.textContent ?? '').split(':').map(Number);
      return h * 3600 + m * 60 + s;
    });
  }, '[aria-label="Audio position"]');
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
  await page.getByRole('button', { name: 'Start recording' }).click();
  await expect(page.getByRole('button', { name: 'Recording', exact: true })).toBeVisible({
    timeout: 15000,
  });
  await expect.poll(() => position(page), { timeout: 10000 }).toBeGreaterThan(start + 0.8);
  // The Record button is disabled now, and a key belongs to the page.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

const takeIsPaused = async (page: Page) => {
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  const before = await position(page);
  await page.waitForTimeout(700);
  expect(await position(page)).toBe(before);
  return before;
};

const savedTake = async (page: Page) => {
  await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible({
    timeout: 30000,
  });
  return page.evaluate(() => {
    const clips = window.__arrangement.getTracks()[0].clips;
    return clips.map((clip) => ({
      start: clip.start,
      duration: clip.duration,
      drift: window.__mic.drift(clip),
    }));
  });
};

function expectInStep(drift: readonly number[], seconds: number) {
  const step = stepOf(drift);
  expect(step.points).toBeGreaterThan(seconds * 10 - 6);
  expect(step.spread).toBeLessThan(0.1);
  expect(step.largest).toBeLessThan(0.3);
}

test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

test.describe('A take and playback (#1294)', { tag: ['@react', '@recording'] }, () => {
  for (const [name, press] of [
    ['the button', (page: Page) => page.getByRole('button', { name: /^(Play|Pause)$/ }).click()],
    ['Space', (page: Page) => page.keyboard.press('Space')],
  ] as const) {
    test(`Pause and Play with ${name} keep the take in step`, async ({ page, baseURL }) => {
      await openWithTrack(page, baseURL);
      await record(page, 0);

      await press(page);
      const paused = await takeIsPaused(page);
      await press(page);
      await expect.poll(() => position(page)).toBeGreaterThan(paused + 0.8);
      await press(page);
      const end = await takeIsPaused(page);

      await page.getByRole('button', { name: 'Stop', exact: true }).click();
      const clips = await savedTake(page);
      expect(clips).toHaveLength(1);
      expect(Math.abs(clips[0].start + clips[0].duration - end)).toBeLessThan(0.25);
      expectInStep(clips[0].drift, end);
    });
  }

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

    // Also while it is paused.
    await page.keyboard.press('Space');
    const paused = await takeIsPaused(page);
    await pressAt(page, 9);
    await page.keyboard.press('0');
    expect(await position(page)).toBe(paused);
    await page.keyboard.press('Space');
    await expect.poll(() => position(page)).toBeGreaterThan(paused + 0.5);

    // Stop, after a pause: the start of the take, not the last resume.
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    const [clip] = await savedTake(page);
    await expect.poll(() => position(page)).toBeCloseTo(start, 2);
    expect(Math.abs(clip.start - start)).toBeLessThan(0.01);
    expectInStep(clip.drift, clip.duration);
    await expect(rewind).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('Escape ends the take and saves it', async ({ page, baseURL }) => {
    await openWithTrack(page, baseURL);
    await record(page, 0);
    await page.keyboard.press('Escape');
    const clips = await savedTake(page);
    expect(clips).toHaveLength(1);
    expect(clips[0].duration).toBeGreaterThan(0.5);
    expectInStep(clips[0].drift, clips[0].duration);
    await expect.poll(() => position(page)).toBe(0);
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  });
});
