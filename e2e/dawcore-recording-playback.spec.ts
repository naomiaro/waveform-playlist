/**
 * <daw-editor>: Play, Pause and Stop act on the take and on playback together,
 * and nothing moves the playhead during a take (#1294). The React page's
 * counterpart is recording-playback.spec.ts.
 *
 * Runs against the dawcore-native Vite example (see dawcore-spectrogram.spec.ts).
 */
import { test, expect, type Page } from '@playwright/test';
import { addTimedMicrophone, stepOf } from './timed-microphone';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const PX_PER_SECOND = 48000 / 1024;

interface Clip {
  start: number;
  duration: number;
  offset: number;
  audioBuffer: AudioBuffer;
}
interface EditorProbe extends HTMLElement {
  currentTime: number;
  isPlaying: boolean;
  isRecording: boolean;
  isRecordingPaused: boolean;
  canPlay: boolean;
  recordingStream: MediaStream | null;
  arrangement: { getTracks(): { clips: Clip[] }[] };
  seekTo(time: number): void;
}

const read = (page: Page) =>
  page.evaluate(() => {
    const editor = document.querySelector('daw-editor') as unknown as EditorProbe;
    return {
      time: editor.currentTime,
      playing: editor.isPlaying,
      recording: editor.isRecording,
      paused: editor.isRecordingPaused,
    };
  });

async function openWithMicrophone(page: Page) {
  await addTimedMicrophone(page);
  await page.goto(`${BASE}/record.html`);
  await page.waitForFunction(
    () => (document.querySelector('daw-editor') as unknown as EditorProbe | null)?.canPlay === true
  );
  await page.getByRole('button', { name: 'Enable Mic' }).click();
  await page.waitForFunction(
    () => !!(document.querySelector('daw-editor') as unknown as EditorProbe).recordingStream
  );
  await page.evaluate(() => {
    const editor = document.querySelector('daw-editor') as unknown as EditorProbe;
    window.__mic.followPlayhead(() => editor.currentTime);
  });
}

async function record(page: Page, start = 0) {
  await page.locator('daw-record-button button').click();
  await expect
    .poll(async () => (await read(page)).time, { timeout: 15000 })
    .toBeGreaterThan(start + 0.8);
  const state = await read(page);
  expect(state).toMatchObject({ playing: true, recording: true, paused: false });
  // A key belongs to the page.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

const takeIsPaused = async (page: Page) => {
  await expect
    .poll(() => read(page))
    .toMatchObject({ playing: false, recording: true, paused: true });
  const { time } = await read(page);
  await page.waitForTimeout(700);
  expect((await read(page)).time).toBe(time);
  return time;
};

const savedTake = async (page: Page) => {
  await expect.poll(async () => (await read(page)).recording, { timeout: 15000 }).toBe(false);
  return page.evaluate(() => {
    const editor = document.querySelector('daw-editor') as unknown as EditorProbe;
    return editor.arrangement.getTracks()[0].clips.map((clip) => ({
      start: clip.start,
      duration: clip.duration,
      drift: window.__mic.drift(clip),
    }));
  });
};

/** Presses the timeline `seconds` from its start, in the first row. */
async function pressAt(page: Page, seconds: number) {
  const box = await page.evaluate(() => {
    const { x, y } = document
      .querySelector('daw-editor')!
      .shadowRoot!.querySelector('.timeline')!
      .getBoundingClientRect();
    return { x, y };
  });
  await page.mouse.click(box.x + seconds * PX_PER_SECOND, box.y + 80);
}

function expectInStep(drift: readonly number[], seconds: number) {
  const step = stepOf(drift);
  expect(step.points).toBeGreaterThan(seconds * 10 - 6);
  expect(step.spread).toBeLessThan(0.1);
  expect(step.largest).toBeLessThan(0.3);
}

test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

test.describe(
  '<daw-editor>: a take and playback (#1294)',
  { tag: ['@webcomponents', '@recording'] },
  () => {
    for (const [name, press] of [
      ['the button', (page: Page) => page.locator('daw-play-pause-button button').click()],
      ['Space', (page: Page) => page.keyboard.press('Space')],
    ] as const) {
      test(`Pause and Play with ${name} keep the take in step`, async ({ page }) => {
        await openWithMicrophone(page);
        await record(page);

        await press(page);
        const paused = await takeIsPaused(page);
        await press(page);
        await expect.poll(async () => (await read(page)).time).toBeGreaterThan(paused + 0.8);
        await press(page);
        const end = await takeIsPaused(page);

        await page.locator('daw-stop-button button').click();
        const clips = await savedTake(page);
        expect(clips).toHaveLength(1);
        expect(Math.abs(clips[0].start + clips[0].duration - end)).toBeLessThan(0.25);
        expectInStep(clips[0].drift, end);
      });
    }

    test('nothing moves the playhead during a take, and Stop returns to where it began', async ({
      page,
    }) => {
      await openWithMicrophone(page);
      await page.evaluate(() =>
        (document.querySelector('daw-editor') as unknown as EditorProbe).seekTo(2)
      );
      await record(page, 2);

      await pressAt(page, 9);
      await page.keyboard.press('0');
      const { time } = await read(page);
      expect(time).toBeGreaterThan(2.8);
      expect(time).toBeLessThan(7);

      // Also while it is paused.
      await page.keyboard.press('Space');
      const paused = await takeIsPaused(page);
      await pressAt(page, 9);
      await page.keyboard.press('0');
      expect((await read(page)).time).toBe(paused);
      await page.keyboard.press('Space');
      await expect.poll(async () => (await read(page)).time).toBeGreaterThan(paused + 0.5);

      // Stop, after a pause: the start of the take, not the last resume.
      await page.locator('daw-stop-button button').click();
      const [clip] = await savedTake(page);
      expect((await read(page)).time).toBeCloseTo(2, 2);
      expect(Math.abs(clip.start - 2)).toBeLessThan(0.01);
      expectInStep(clip.drift, clip.duration);
    });

    test('Escape ends the take and saves it', async ({ page }) => {
      await openWithMicrophone(page);
      await record(page);
      await page.keyboard.press('Escape');
      const clips = await savedTake(page);
      expect(clips).toHaveLength(1);
      expect(clips[0].duration).toBeGreaterThan(0.5);
      expectInStep(clips[0].drift, clips[0].duration);
      expect(await read(page)).toMatchObject({ time: 0, playing: false });
    });
  }
);
