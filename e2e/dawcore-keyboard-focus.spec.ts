/**
 * dawcore: keyboard shortcuts and controls inside shadow DOM.
 *
 * The M/S buttons and sliders of <daw-track-controls> live in shadow roots
 * (the strip's, and each control element's).
 * At the `document` listener of <daw-keyboard-shortcuts> the event target is
 * the shadow host, so the shared handler must read the real target from the
 * composed path. Unit tests cannot show this (happy-dom does not retarget).
 *
 * Runs against the dawcore-native Vite example (see dawcore-spectrogram.spec.ts).
 */
import { test, expect, type Page } from '@playwright/test';

// Area tags (e2e/areas.ts), named here where the line would not fit.
const TAGS = { tag: ['@webcomponents', '@accessibility'] };

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

const isPlaying = (page: Page) =>
  page.evaluate(
    () => (document.querySelector('daw-editor') as unknown as { isPlaying: boolean }).isPlaying
  );

const isPaused = (page: Page) =>
  page.evaluate(
    () => (document.querySelector('daw-editor') as unknown as { isPaused: boolean }).isPaused
  );

/** The focused element inside the shadow root of `host`: the host must be `document.activeElement`. */
const focusedIn = (page: Page, host: string) =>
  page.evaluate((selector) => {
    const element = document.querySelector(selector);
    if (!element || document.activeElement !== element) return null;
    const inner = element.shadowRoot?.activeElement;
    return inner ? inner.tagName : null;
  }, host);

test.describe('dawcore shortcuts and focused shadow-DOM controls', TAGS, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${BASE}/multiclip.html`);
    await page.waitForFunction(
      () => {
        const editor = document.querySelector('daw-editor') as unknown as {
          tracks?: unknown[];
          canPlay?: boolean;
          shadowRoot: ShadowRoot | null;
        } | null;
        // Space plays from the first ready on (#1203): canPlay.
        return (
          !!editor &&
          editor.canPlay === true &&
          (editor.tracks?.length ?? 0) >= 4 &&
          !!editor.shadowRoot?.querySelector('daw-track-controls')
        );
      },
      null,
      { timeout: 30000 }
    );
  });

  test('Space is play/pause when focus is on the page', async ({ page }) => {
    // Positive control: the shortcut is live on this page.
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Space');
    await expect.poll(() => isPlaying(page), { timeout: 10000 }).toBe(true);
    await page.keyboard.press('Space');
    await expect.poll(() => isPlaying(page)).toBe(false);
  });

  test('Space on the focused Mute button toggles mute and does not play', async ({ page }) => {
    const mute = page.getByRole('button', { name: 'Mute, Kick', exact: true });
    await expect(mute).toBeVisible();
    await expect(mute).toHaveAttribute('aria-pressed', 'false');
    await mute.focus();
    await expect(mute).toBeFocused();

    await page.keyboard.press('Space');
    await expect(mute).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(800);
    expect(await isPlaying(page)).toBe(false);
  });

  // #726: one Play/Pause button whose name says what a press does.
  test('the Play/Pause toggle keeps focus and its name follows playback; Space on it pauses', async ({
    page,
  }) => {
    const toggle = page.locator('daw-play-pause-button button');
    await expect(toggle).toHaveAccessibleName('Play');

    await toggle.click();
    await expect.poll(() => isPlaying(page), { timeout: 10000 }).toBe(true);
    await expect(toggle).toHaveAccessibleName('Pause');
    await expect(toggle).toBeFocused();
    expect(await focusedIn(page, 'daw-play-pause-button')).toBe('BUTTON');

    await page.keyboard.press('Space');
    await expect.poll(() => isPaused(page)).toBe(true);
    expect(await isPlaying(page)).toBe(false);
    await expect(toggle).toHaveAccessibleName('Play');
    expect(await focusedIn(page, 'daw-play-pause-button')).toBe('BUTTON');
  });

  // #726: an unavailable button keeps focus and passes Space to the shortcuts.
  test('Stop keeps focus once it is unavailable, and Space then plays', async ({ page }) => {
    const stop = page.locator('daw-stop-button button');
    await expect(stop).toHaveAttribute('aria-disabled', 'true');
    // A page styles the unavailable control through the host's state: CSS
    // takes no attribute selector after ::part().
    await page.addStyleTag({
      content: 'daw-stop-button:state(unavailable)::part(button) { color: rgb(1, 2, 3); }',
    });
    await expect(stop).toHaveCSS('color', 'rgb(1, 2, 3)');
    await page.locator('daw-play-pause-button button').click();
    await expect.poll(() => isPlaying(page), { timeout: 10000 }).toBe(true);
    await expect(stop).not.toHaveAttribute('aria-disabled', 'true');
    await expect(stop).not.toHaveCSS('color', 'rgb(1, 2, 3)');

    await stop.click();
    await expect.poll(() => isPlaying(page)).toBe(false);
    expect(await isPaused(page)).toBe(false);
    await expect(stop).toHaveAttribute('aria-disabled', 'true');
    await expect(stop).toBeFocused();
    expect(await focusedIn(page, 'daw-stop-button')).toBe('BUTTON');

    // Space on the focused, unavailable Stop is the shortcut's play/pause.
    await page.keyboard.press('Space');
    await expect.poll(() => isPlaying(page), { timeout: 10000 }).toBe(true);
    expect(await focusedIn(page, 'daw-stop-button')).toBe('BUTTON');
    await expect(stop).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('Space on a focused slider does not play', async ({ page }) => {
    const slider = page.getByRole('slider', { name: 'Volume, Kick', exact: true });
    await expect(slider).toBeVisible();
    await slider.focus();
    await expect(slider).toBeFocused();

    await page.keyboard.press('Space');
    await page.waitForTimeout(800);
    expect(await isPlaying(page)).toBe(false);
  });
});

// #726: a move of a connected editor in one call runs disconnectedCallback
// after the insertion, while `isConnected` is true (happy-dom runs it
// before, so only a browser shows this order). The editor stops once: one
// `daw-stop`, and its listeners read it stopped.
test.describe(
  'dawcore: a playing or paused editor moved in one call',
  { tag: ['@webcomponents'] },
  () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(`${BASE}/multiclip.html`);
      await page.waitForFunction(
        () =>
          ((document.querySelector('daw-editor') as unknown as { tracks?: unknown[] } | null)
            ?.tracks?.length ?? 0) >= 4,
        null,
        { timeout: 30000 }
      );
    });

    for (const how of ['append', 'moveBefore'] as const) {
      for (const paused of [false, true]) {
        test(`${how}() while ${paused ? 'paused' : 'playing'}: one daw-stop, stopped inside it`, async ({
          page,
        }) => {
          const toggle = page.locator('daw-play-pause-button button');
          await toggle.click();
          await expect.poll(() => isPlaying(page), { timeout: 10000 }).toBe(true);
          if (paused) {
            await toggle.click();
            await expect.poll(() => isPaused(page)).toBe(true);
          }
          const seen = await page.evaluate(async (method) => {
            const editor = document.querySelector('daw-editor') as unknown as HTMLElement & {
              isPlaying: boolean;
              isPaused: boolean;
            };
            const parent = editor.parentElement as HTMLElement & {
              moveBefore?: (node: Node, child: Node | null) => void;
            };
            const stops: Array<[boolean, boolean]> = [];
            editor.addEventListener('daw-stop', () =>
              stops.push([editor.isPlaying, editor.isPaused])
            );
            if (method === 'moveBefore') {
              if (typeof parent.moveBefore !== 'function') return 'no moveBefore';
              parent.moveBefore(editor, null);
            } else {
              parent.append(editor);
            }
            await new Promise((resolve) => setTimeout(resolve, 200));
            return stops;
          }, how);
          expect(seen).toEqual([[false, false]]);
        });
      }
    }
  }
);
