/**
 * <daw-editor> (#1270, #1272): a new selection moves the cursor and what
 * plays, a selection drag during playback takes effect at its release, and a
 * click on an annotation plays it, as in the React editor. Unit tests cover
 * the rules with a fake adapter; this runs them with real pointers on the
 * native transport.
 *
 * Runs against the dawcore-native Vite example (`annotations.html`; started
 * by `playwright.config.ts`, port 5273 by default).
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

interface EditorProbe extends HTMLElement {
  _arrangement: { sources: { getSnapshot(): { isLoading: boolean } } };
  canPlay: boolean;
  currentTime: number;
  isPlaying: boolean;
  selection: { start: number; end: number } | null;
  play(startTime?: number): Promise<void>;
  stop(): void;
}

async function openAnnotationsPage(page: Page): Promise<void> {
  await page.goto(`${BASE}/annotations.html`);
  await page.waitForFunction(
    () => {
      const editor = document.getElementById('editor') as EditorProbe | null;
      return (
        editor?.shadowRoot?.querySelectorAll('.annotation-box').length === 4 &&
        !editor._arrangement.sources.getSnapshot().isLoading &&
        editor.canPlay === true
      );
    },
    undefined,
    { timeout: 30000 }
  );
}

function editorState(page: Page) {
  return page.evaluate(() => {
    const editor = document.getElementById('editor') as EditorProbe;
    return {
      isPlaying: editor.isPlaying,
      currentTime: editor.currentTime,
      selection: editor.selection,
    };
  });
}

/** Plays from `time` and waits until the playhead has moved on. */
async function playFrom(page: Page, time: number): Promise<void> {
  await page.evaluate((t) => (document.getElementById('editor') as EditorProbe).play(t), time);
  await expect(async () => {
    expect((await editorState(page)).currentTime).toBeGreaterThan(time + 0.2);
  }).toPass({ timeout: 10000 });
}

async function firstRowBox(page: Page) {
  const row = page.locator('#editor .track-row').first();
  await row.scrollIntoViewIfNeeded();
  const box = await row.boundingBox();
  if (!box) throw new Error('the track row has no box');
  return box;
}

test.describe(
  'dawcore: a new selection during playback',
  { tag: ['@webcomponents', '@annotations'] },
  () => {
    test('a drag only draws its range until the release, which plays it to its end', async ({
      page,
    }) => {
      await openAnnotationsPage(page);
      await playFrom(page, 8);
      const box = await firstRowBox(page);
      const y = box.y + box.height / 2;

      await page.mouse.move(box.x + 60, y);
      await page.mouse.down();
      await page.mouse.move(box.x + 150, y, { steps: 4 });

      const during = await editorState(page);
      expect(during.isPlaying).toBe(true);
      expect(during.currentTime).toBeGreaterThan(8);
      expect(during.selection).toBeNull();
      const drawn = await page.evaluate(() => {
        const selection = document
          .getElementById('editor')!
          .shadowRoot!.querySelector('daw-selection') as unknown as {
          startPx: number;
          endPx: number;
        };
        return selection.endPx - selection.startPx;
      });
      expect(drawn).toBeCloseTo(90, 0);

      await page.mouse.up();

      const after = await editorState(page);
      const { start, end } = after.selection!;
      expect(end).toBeLessThan(8);
      expect(after.isPlaying).toBe(true);
      expect(after.currentTime).toBeGreaterThanOrEqual(start);
      expect(after.currentTime).toBeLessThan(end);
      // The range ends by itself, and the cursor returns to its start.
      await expect(async () => {
        const state = await editorState(page);
        expect(state.isPlaying).toBe(false);
        expect(state.currentTime).toBeCloseTo(start, 6);
      }).toPass({ timeout: 10000 });
    });

    test('while stopped, a drag takes the cursor to its start and plays nothing', async ({
      page,
    }) => {
      await openAnnotationsPage(page);
      const box = await firstRowBox(page);
      const y = box.y + box.height / 2;

      await page.mouse.move(box.x + 150, y);
      await page.mouse.down();
      await page.mouse.move(box.x + 60, y, { steps: 4 });
      await page.mouse.up();

      const { isPlaying, currentTime, selection } = await editorState(page);
      expect(isPlaying).toBe(false);
      expect(selection!.start).toBeGreaterThan(0);
      expect(currentTime).toBe(selection!.start);
    });

    test('a drag of 4 px, under 0.1 s, is a click where it was pressed', async ({ page }) => {
      await openAnnotationsPage(page);
      const box = await firstRowBox(page);
      const y = box.y + box.height / 2;
      await page.mouse.click(box.x + 150, y);
      const clicked = (await editorState(page)).currentTime;
      expect(clicked).toBeGreaterThan(0);
      await page.mouse.click(box.x + 300, y);

      await page.mouse.move(box.x + 150, y);
      await page.mouse.down();
      await page.mouse.move(box.x + 146, y);
      await page.mouse.up();

      expect(await editorState(page)).toEqual({
        isPlaying: false,
        currentTime: clicked,
        selection: null,
      });
    });
  }
);

test.describe(
  'dawcore: Play with a range highlighted',
  { tag: ['@webcomponents', '@annotations'] },
  () => {
    for (const control of ['the Play button', 'Space'] as const) {
      test(`${control} plays the range to its end and returns to its start`, async ({ page }) => {
        await openAnnotationsPage(page);
        await page.evaluate(() => {
          const editor = document.getElementById('editor') as EditorProbe & {
            setSelection(start: number, end: number): void;
            seekTo(time: number): void;
          };
          editor.setSelection(5, 6);
          editor.seekTo(1);
          const ended = window as unknown as { stops: number };
          ended.stops = 0;
          editor.addEventListener('daw-stop', () => (ended.stops += 1));
        });

        if (control === 'Space') await page.keyboard.press('Space');
        else await page.getByRole('button', { name: 'Play', exact: true }).click();

        await expect(async () => {
          const { isPlaying, currentTime } = await editorState(page);
          expect(isPlaying).toBe(true);
          expect(currentTime).toBeGreaterThan(5);
        }).toPass({ timeout: 10000 });
        // The range ends by itself.
        await expect
          .poll(() => page.evaluate(() => (window as unknown as { stops: number }).stops), {
            timeout: 10000,
          })
          .toBe(1);
        const after = await editorState(page);
        expect(after.isPlaying).toBe(false);
        expect(after.currentTime).toBe(5);
      });
    }
  }
);

test.describe(
  'dawcore: a click on an annotation',
  { tag: ['@webcomponents', '@annotations'] },
  () => {
    for (const surface of ['box', 'list row'] as const) {
      test(`on its ${surface} plays it`, async ({ page }) => {
        await openAnnotationsPage(page);
        if (surface === 'box') await page.locator('#editor .annotation-box').nth(1).click();
        else await page.locator('daw-annotation-list .annotation-row-times').nth(1).click();

        // The second annotation of the page: 4 to 12 s.
        await expect(async () => {
          const state = await editorState(page);
          expect(state.isPlaying).toBe(true);
          expect(state.currentTime).toBeGreaterThan(4.2);
        }).toPass({ timeout: 10000 });
        await page.evaluate(() => (document.getElementById('editor') as EditorProbe).stop());
        expect((await editorState(page)).currentTime).toBe(4);
      });
    }

    test('on its box is a press and a release of the main button in the box', async ({ page }) => {
      await openAnnotationsPage(page);
      const annotation = page.locator('#editor .annotation-box').nth(1);
      await annotation.scrollIntoViewIfNeeded();
      const box = (await annotation.boundingBox())!;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.evaluate(() => {
        const counted = window as unknown as { plays: number };
        counted.plays = 0;
        document.getElementById('editor')!.addEventListener('daw-play', () => (counted.plays += 1));
      });
      const plays = () => page.evaluate(() => (window as unknown as { plays: number }).plays);
      const dragBy = async (dx: number, dy: number) => {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + dx, y + dy, { steps: 4 });
        await page.mouse.up();
      };

      await page.mouse.click(x, y, { button: 'right' });
      await page.mouse.click(x, y, { button: 'middle' });
      await dragBy(0, 250);
      // Long enough for a play to have started.
      await page.waitForTimeout(500);
      expect(await plays()).toBe(0);

      await dragBy(30, 0);
      await expect.poll(plays, { timeout: 10000 }).toBe(1);
    });

    test('in a text that can be edited it only places the caret', async ({ page }) => {
      await openAnnotationsPage(page);
      const text = page.locator('daw-annotation-list .annotation-row-text').nth(1);
      await expect(text).toHaveAttribute('contenteditable', /.+/);
      await text.click();

      await expect(text).toBeFocused();
      // Read from the track: a row's class follows at a later render.
      const active = await page.evaluate(
        () =>
          (
            document.querySelector('daw-annotation-track') as HTMLElement & {
              activeAnnotationId: string | null;
            }
          ).activeAnnotationId
      );
      expect(active).toBeNull();
      const { isPlaying, currentTime } = await editorState(page);
      expect(isPlaying).toBe(false);
      expect(currentTime).toBe(0);
    });
  }
);
