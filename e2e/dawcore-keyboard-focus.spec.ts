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

test.describe('dawcore shortcuts and focused shadow-DOM controls', TAGS, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${BASE}/multiclip.html`);
    await page.waitForFunction(
      () => {
        const editor = document.querySelector('daw-editor') as unknown as {
          tracks?: unknown[];
          shadowRoot: ShadowRoot | null;
        } | null;
        return (
          !!editor &&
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
