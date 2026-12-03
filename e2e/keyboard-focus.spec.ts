import { test, expect, type Page } from '@playwright/test';

/**
 * Keyboard shortcuts must not take a key that the focused control uses itself
 * (#710): Escape closes a modal dialog, and Space goes to a focused button or
 * dropdown, however it got focus.
 */

const timeDisplay = (page: Page) => page.getByText(/\d{2}:\d{2}:\d{2}\.\d{3}/).first();

async function expectNotPlaying(page: Page) {
  // Playback start is asynchronous (AudioContext resume), so give a wrongly
  // started playback time to show before reading.
  const before = await timeDisplay(page).textContent();
  await page.waitForTimeout(1000);
  expect(await timeDisplay(page).textContent()).toBe(before);
  await expect(page.getByRole('button', { name: 'Play', exact: true }).first()).toBeEnabled();
}

async function expectPlaying(page: Page) {
  const before = await timeDisplay(page).textContent();
  await expect(async () => {
    expect(await timeDisplay(page).textContent()).not.toBe(before);
  }).toPass({ timeout: 10000 });
}

test.describe('Shortcuts and focused controls', { tag: ['@react', '@accessibility'] }, () => {
  test('Escape closes the spectrogram settings modal', async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/mir-spectrogram`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });

    await page.getByRole('button', { name: /menu/i }).first().click();
    await page.getByText('Spectrogram Settings...').first().click();
    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    // Focus lands on a <select> inside the dialog.
    await expect(dialog.locator('select').first()).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('Escape closes the modal after clicking its heading', async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/mir-spectrogram`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });

    await page.getByRole('button', { name: /menu/i }).first().click();
    await page.getByText('Spectrogram Settings...').first().click();
    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    // A click on non-focusable content takes focus off the <select>.
    await dialog.getByRole('heading').first().click();

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('a dropdown that was clicked keeps Space: it does not start playback', async ({
    page,
    baseURL,
  }) => {
    await page.goto(`${baseURL}/examples/annotations`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });

    const select = page.locator('select.time-format').first();
    await select.scrollIntoViewIfNeeded();
    await select.click();
    await expect(select).toBeFocused();
    // Close the list; the dropdown keeps focus.
    await page.keyboard.press('Escape');
    await expect(select).toBeFocused();

    // Space belongs to the focused dropdown (it opens the list), not to play/pause.
    await page.keyboard.press('Space');
    await expectNotPlaying(page);

    // Positive control: on this page Space IS play/pause once focus is off the
    // dropdown, so the assertion above is not passing for want of a shortcut.
    await page.keyboard.press('Escape'); // close the list Space opened
    await select.evaluate((el) => (el as HTMLSelectElement).blur());
    await page.keyboard.press('Space');
    await expectPlaying(page);
  });

  test.describe('multi-clip', () => {
    test.beforeEach(async ({ page, baseURL }) => {
      await page.goto(`${baseURL}/examples/multi-clip`);
      await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
    });

    test('Space activates a button reached with Tab', async ({ page }) => {
      const mute = page.getByRole('button', { name: 'Mute' }).first();
      await mute.focus();
      // Leave and come back with the keyboard, as a keyboard user would arrive.
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(mute).toBeFocused();
      await expect(mute).toHaveAttribute('aria-pressed', 'false');

      await page.keyboard.press('Space');
      await expect(mute).toHaveAttribute('aria-pressed', 'true');
      await expectNotPlaying(page);
    });

    test('a clicked button still has focus, so Space activates it again', async ({ page }) => {
      const mute = page.getByRole('button', { name: 'Mute' }).first();
      await mute.click();
      await expect(mute).toHaveAttribute('aria-pressed', 'true');
      await expect(mute).toBeFocused();

      // Same as on any other page: Space goes to the focused button, not to play/pause.
      await page.keyboard.press('Space');
      await expect(mute).toHaveAttribute('aria-pressed', 'false');
      await expectNotPlaying(page);
    });

    test('Space is play/pause once focus is off the control', async ({ page }) => {
      const mute = page.getByRole('button', { name: 'Mute' }).first();
      await mute.click();
      await expect(mute).toHaveAttribute('aria-pressed', 'true');
      // Clicking the Play button starts playback; it is disabled while playing,
      // so focus returns to the page.
      await page.getByRole('button', { name: 'Play', exact: true }).first().click();
      await expectPlaying(page);

      await page.keyboard.press('Space');
      await expect(page.getByRole('button', { name: 'Play', exact: true }).first()).toBeEnabled();
      await expect(mute).toHaveAttribute('aria-pressed', 'true');
    });
  });
});
