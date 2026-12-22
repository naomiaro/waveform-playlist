/**
 * <daw-editor> (#1082): a Pause and a Play from the cursor carry on a play of
 * an annotation (Enter on a list row, continuous play off) to the
 * annotation's end, and the cursor then returns to where that play began, as
 * in the React editor (#1080). Unit tests cover the rule with a fake
 * adapter; this runs it on the native transport, whose bounded play ends by
 * itself (its timer reports the end through the engine's stop).
 *
 * Runs against the dawcore-native Vite example (`annotations.html`; started
 * by `playwright.config.ts`, port 5273 by default).
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/** The page's <daw-track> count (examples/dawcore-native/annotations.html). */
const TRACK_COUNT = 2;

interface EditorProbe extends HTMLElement {
  engine?: { getState(): { tracks: unknown[] } };
  _arrangement: { sources: { getSnapshot(): { isLoading: boolean } } };
  canPlay: boolean;
  currentTime: number;
  isPlaying: boolean;
  isPaused: boolean;
}

async function openAnnotationsPage(page: Page): Promise<void> {
  await page.goto(`${BASE}/annotations.html`);
  await page.waitForFunction(
    (count) => {
      const editor = document.getElementById('editor') as EditorProbe | null;
      return (
        editor?.shadowRoot?.querySelectorAll('.annotation-box').length === 4 &&
        !!editor.engine &&
        editor.engine.getState().tracks.length === count &&
        !editor._arrangement.sources.getSnapshot().isLoading &&
        editor.canPlay === true
      );
    },
    TRACK_COUNT,
    { timeout: 30000 }
  );
}

function editorState(page: Page) {
  return page.evaluate(() => {
    const editor = document.getElementById('editor') as EditorProbe;
    return {
      isPlaying: editor.isPlaying,
      isPaused: editor.isPaused,
      currentTime: editor.currentTime,
    };
  });
}

test.describe(
  'dawcore: resuming a play of an annotation',
  { tag: ['@webcomponents', '@annotations'] },
  () => {
    test('Pause, then Play, stops at the annotation end and returns the cursor to its start', async ({
      page,
    }) => {
      await openAnnotationsPage(page);
      // The latest time the playhead reported, and the stops, from here on.
      await page.evaluate(() => {
        const editor = document.getElementById('editor') as EditorProbe;
        const log = { latest: 0, stops: 0 };
        (window as unknown as { resumeLog: typeof log }).resumeLog = log;
        editor.addEventListener('daw-timeupdate', (e) => {
          log.latest = Math.max(log.latest, (e as CustomEvent<{ time: number }>).detail.time);
        });
        editor.addEventListener('daw-stop', () => {
          log.stops += 1;
        });
      });

      // Enter on the Intro row (0 to 4 s) plays the annotation.
      const intro = page.getByRole('gridcell', { name: /Intro/ }).first();
      await intro.focus();
      await intro.press('Enter');
      await expect(async () => {
        const s = await editorState(page);
        expect(s.isPlaying).toBe(true);
        expect(s.currentTime).toBeGreaterThan(0.5);
      }).toPass({ timeout: 10000 });

      const playPause = page.locator('daw-play-pause-button button');
      await playPause.click();
      await expect(async () => {
        expect((await editorState(page)).isPaused).toBe(true);
      }).toPass({ timeout: 5000 });
      const pausedAt = (await editorState(page)).currentTime;
      expect(pausedAt).toBeGreaterThan(0);
      expect(pausedAt).toBeLessThan(4);

      // Play from the cursor: the same play goes on and ends at 4 s.
      await playPause.click();
      await expect(async () => {
        const s = await editorState(page);
        expect(s.isPlaying).toBe(false);
        expect(s.isPaused).toBe(false);
      }).toPass({ timeout: 10000 });
      const log = await page.evaluate(
        () => (window as unknown as { resumeLog: { latest: number; stops: number } }).resumeLog
      );
      expect(log.stops).toBe(1);
      // A frame or so past the end at most; an open-ended play runs on.
      expect(log.latest).toBeLessThan(4.25);
      expect(log.latest).toBeGreaterThan(3.5);
      // The cursor goes back to where the play of the annotation began.
      expect((await editorState(page)).currentTime).toBe(0);
    });

    // #1084: while paused the mark follows the cursor.
    test('paused, a click on the timeline moves the playing mark to the annotation there', async ({
      page,
    }) => {
      await openAnnotationsPage(page);
      const intro = page.getByRole('gridcell', { name: /Intro/ }).first();
      await intro.focus();
      await intro.press('Enter');
      await expect(intro).toHaveAttribute('aria-current', 'true');
      await page.locator('daw-play-pause-button button').click();
      await expect.poll(async () => (await editorState(page)).isPaused).toBe(true);
      await expect(intro).toHaveAttribute('aria-current', 'true');

      const verse = page.locator('.annotation-box').nth(1); // 4 to 12 s
      const box = (await verse.boundingBox())!;
      // Below the lane, on a track, in the middle of Verse 1.
      await page.mouse.click(box.x + box.width / 2, box.y + box.height + 60);
      await expect(verse).toHaveAttribute('aria-current', 'true');
      await expect(page.getByRole('gridcell', { name: /Verse 1/ })).toHaveAttribute(
        'aria-current',
        'true'
      );
      await expect(intro).not.toHaveAttribute('aria-current', 'true');
      expect((await editorState(page)).isPaused).toBe(true);
    });
  }
);
