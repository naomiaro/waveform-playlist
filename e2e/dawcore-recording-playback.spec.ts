/**
 * <daw-editor>: what pauses or stops playback ends the take, a take starts only
 * at rest, and nothing moves the playhead during one (#1294). The React page's
 * counterpart is recording-playback.spec.ts.
 *
 * Runs against the dawcore-native Vite example (see dawcore-spectrogram.spec.ts).
 */
import { test, expect, type Page } from '@playwright/test';
import { addTimedMicrophone, expectInStep } from './timed-microphone';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const PX_PER_SECOND = 48000 / 1024;

interface Clip {
  start: number;
  duration: number;
  offset: number;
  audioBuffer: AudioBuffer;
}
interface CountInAdapter {
  setCountIn(enabled: boolean): void;
}
interface EditorProbe extends HTMLElement {
  currentTime: number;
  isPlaying: boolean;
  isRecording: boolean;
  canPlay: boolean;
  recordingStream: MediaStream | null;
  selectedTrackId: string | null;
  addTrack(config: { name: string }): Promise<string>;
  engine: { pause(): void; getCurrentTime(): number; getAudibleTime(): number };
  adapter: { audioContext: AudioContext };
  startRecording(stream: MediaStream, options: { overdub: boolean }): Promise<void>;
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
    window.__mic.followPlayhead(() => ({
      played: editor.engine.getCurrentTime(),
      heard: editor.engine.getAudibleTime(),
    }));
    return window.__mic.prepare(editor.adapter.audioContext);
  });
}

async function record(page: Page, start = 0) {
  await page.locator('daw-record-button button').click();
  await expect
    .poll(async () => (await read(page)).time, { timeout: 15000 })
    .toBeGreaterThan(start + 0.8);
  const state = await read(page);
  expect(state).toMatchObject({ playing: true, recording: true });
  // A key belongs to the page.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

const savedTake = async (page: Page) => {
  // The clip comes after the take has ended, once its peaks are made.
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (
              document.querySelector('daw-editor') as unknown as EditorProbe
            ).arrangement.getTracks()[0].clips.length
        ),
      { timeout: 15000 }
    )
    .toBeGreaterThan(0);
  return page.evaluate(() => {
    const editor = document.querySelector('daw-editor') as unknown as EditorProbe;
    return editor.arrangement.getTracks()[0].clips.map((clip) => ({
      start: clip.start,
      duration: clip.duration,
      check: window.__mic.check(clip),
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

test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

test.describe(
  '<daw-editor>: a take and playback (#1294)',
  { tag: ['@webcomponents', '@recording'] },
  () => {
    for (const [name, press] of [
      [
        'the one Stop button',
        async (page: Page) => {
          const pause = page.getByRole('button', { name: 'Pause', exact: true });
          await expect(pause).toHaveAttribute('aria-disabled', 'true');
          await pause.click({ force: true });
          expect((await read(page)).recording).toBe(true);
          await page.getByRole('button', { name: 'Stop', exact: true }).click();
        },
      ],
      [
        'Space on the unavailable Play/Pause button',
        async (page: Page) => {
          await page.locator('daw-play-pause-button button').focus();
          await page.keyboard.press('Space');
        },
      ],
      ['Space', (page: Page) => page.keyboard.press('Space')],
      ['Escape', (page: Page) => page.keyboard.press('Escape')],
      [
        'the page’s own pause of the engine',
        (page: Page) =>
          page.evaluate(() =>
            (document.querySelector('daw-editor') as unknown as EditorProbe).engine.pause()
          ),
      ],
    ] as const) {
      test(`${name} ends the take and saves it`, async ({ page }) => {
        await openWithMicrophone(page);
        await record(page);
        const { time } = await read(page);
        await press(page);
        expect(await read(page)).toMatchObject({ time: 0, playing: false });
        const clips = await savedTake(page);
        expect(clips).toHaveLength(1);
        expect(clips[0].start).toBe(0);
        // It ran up to the press.
        expect(clips[0].duration).toBeGreaterThan(time - 0.25);
        expectInStep(clips[0].check, clips[0].duration);
        await page.waitForTimeout(500);
        expect(await read(page)).toMatchObject({ time: 0, playing: false, recording: false });
      });
    }

    test('a take does not start while the playlist plays; it does where it was paused', async ({
      page,
    }) => {
      await openWithMicrophone(page);
      const recordButton = page.locator('daw-record-button button');
      await page.locator('daw-play-pause-button button').click();
      await expect(recordButton).toHaveAttribute('aria-disabled', 'true');
      await expect.poll(async () => (await read(page)).time).toBeGreaterThan(0.5);
      await recordButton.click({ force: true });
      const refused = await page.evaluate(async () => {
        const editor = document.querySelector('daw-editor') as unknown as EditorProbe;
        const messages: string[] = [];
        editor.addEventListener('daw-recording-error', (event) =>
          messages.push(String((event as CustomEvent<{ error: Error }>).detail.error.message))
        );
        const tracks = editor.arrangement.getTracks().length;
        editor.selectedTrackId = await editor.addTrack({ name: 'Take 1' });
        await editor.startRecording(editor.recordingStream!, { overdub: true });
        return { messages, tracks, playing: editor.isPlaying, recording: editor.isRecording };
      });
      // The unavailable button did nothing: the page adds a track for a press it takes.
      expect(refused).toMatchObject({ tracks: 0, playing: true, recording: false });
      expect(refused.messages).toHaveLength(1);
      expect(refused.messages[0]).toContain('the playlist is playing');

      await page.locator('daw-play-pause-button button').click();
      const { time } = await read(page);
      await record(page, time);
      await page.locator('daw-stop-button button').click();
      const [clip] = await savedTake(page);
      expect(Math.abs(clip.start - time)).toBeLessThan(0.01);
      expectInStep(clip.check, clip.duration);
      expect((await read(page)).time).toBeCloseTo(time, 2);
    });

    for (const [name, isMove] of [
      ['taken off the page', false],
      ['moved in one task', true],
    ] as const) {
      test(`the editor ${name} during a take: the whole take is saved`, async ({ page }) => {
        await openWithMicrophone(page);
        await record(page);
        const saved = await page.evaluate(async (move) => {
          const editor = document.querySelector('daw-editor') as unknown as EditorProbe;
          const { arrangement } = editor;
          const events: string[] = [];
          for (const type of ['daw-recording-complete', 'daw-recording-error']) {
            editor.addEventListener(type, () => events.push(type));
          }
          const parent = editor.parentNode!;
          // A busy page: 400 ms of audio have not been delivered as it leaves.
          const before = editor.currentTime;
          // The readout says nothing while the page is busy, nor once it has left.
          window.__mic.stopFollowing();
          const busyUntil = performance.now() + 400;
          while (performance.now() < busyUntil);
          editor.remove();
          if (move) parent.append(editor);
          const deadline = performance.now() + 5000;
          while (!arrangement.getTracks()[0]?.clips.length && performance.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
          const [clip] = arrangement.getTracks()[0].clips;
          return {
            before,
            events,
            clip: { start: clip.start, duration: clip.duration, check: window.__mic.check(clip) },
          };
        }, isMove);
        expect(saved.events).toEqual(['daw-recording-complete']);
        expect(saved.clip.start).toBe(0);
        expect(saved.clip.duration).toBeGreaterThan(saved.before + 0.3);
        // The audio of the busy time is in the take too.
        expectInStep(saved.clip.check, saved.before);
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

      await page.locator('daw-stop-button button').click();
      const [clip] = await savedTake(page);
      expect((await read(page)).time).toBeCloseTo(2, 2);
      expect(Math.abs(clip.start - 2)).toBeLessThan(0.01);
      expectInStep(clip.check, clip.duration);
    });

    test('a count-in only for takes: the clip starts on the bar, the count-in is hidden in it', async ({
      page,
    }) => {
      await openWithMicrophone(page);
      await page.evaluate(() => {
        const editor = document.querySelector('daw-editor') as unknown as EditorProbe;
        (editor.adapter as unknown as CountInAdapter).setCountIn(true);
        editor.seekTo(2);
      });
      await record(page, 2);
      await page.keyboard.press('Escape');
      const [clip] = await savedTake(page);
      expect(clip.start).toBe(2);
      expectInStep(clip.check, clip.duration);
      const offset = await page.evaluate(() => {
        const editor = document.querySelector('daw-editor') as unknown as EditorProbe;
        return editor.arrangement.getTracks()[0].clips[0].offset;
      });
      // A bar of 4/4 at 120.
      expect(offset).toBeGreaterThan(2);
      expect(offset).toBeLessThan(2.5);

      // A play without a take has none: the playhead moves at once.
      await page.locator('daw-play-pause-button button').click();
      await page.waitForTimeout(700);
      expect((await read(page)).time).toBeGreaterThan(2.2);
    });

    test('the playhead waits for the output latency of the app, a take skips its round trip', async ({
      page,
    }) => {
      await openWithMicrophone(page);
      const giveLatencies = (outputLatency?: number, roundTripLatency?: number) =>
        page.evaluate(
          (given) => {
            const editor = document.querySelector('daw-editor') as unknown as EditorProbe;
            Object.assign(editor.adapter, given);
          },
          { outputLatency, roundTripLatency }
        );
      const behind = () =>
        page.evaluate(() => {
          const { engine } = document.querySelector('daw-editor') as unknown as EditorProbe;
          return engine.getCurrentTime() - engine.getAudibleTime();
        });
      const takeOffset = async () => {
        const offset = page.evaluate(
          () =>
            new Promise<number>((resolve) =>
              document
                .querySelector('daw-editor')!
                .addEventListener(
                  'daw-recording-complete',
                  (event) => resolve((event as CustomEvent<{ offset: number }>).detail.offset),
                  { once: true }
                )
            )
        );
        await page.keyboard.press('Escape');
        return offset;
      };

      await giveLatencies(0.4);
      await record(page);
      expect(await behind()).toBeCloseTo(0.4, 1);
      // And the time the capture was ahead of the playback.
      const skips = (latency: number, offset: number) => {
        expect(offset).toBeGreaterThan(latency - 0.001);
        expect(offset).toBeLessThan(latency + 0.1);
      };
      skips(0.4, await takeOffset());

      await expect.poll(async () => (await read(page)).recording).toBe(false);
      await giveLatencies(0.4, 0.25);
      await record(page);
      expect(await behind()).toBeCloseTo(0.4, 1);
      // Changed during the take: the playhead follows, the take keeps its own.
      await giveLatencies(0.1, 0.05);
      expect(await behind()).toBeCloseTo(0.1, 1);
      skips(0.25, await takeOffset());
    });
  }
);
