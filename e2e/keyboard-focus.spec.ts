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

  // #1244: Tabbing past the navbar search box on a cold load must not pull
  // focus back to it once the search index / autocomplete finishes loading.
  test('tabbing past the search box on a cold load keeps focus where Tab put it', async ({
    page,
    baseURL,
  }) => {
    // Hold the autocomplete chunk until after the Tab, so the index always
    // finishes loading after focus has left the box: on a warm server it can
    // load before the Tab, and the test then passes without the fix.
    let releaseChunk!: () => void;
    const chunkHeld = new Promise<void>((resolve) => (releaseChunk = resolve));
    let held = false;
    await page.route(/autocomplete/, async (route) => {
      held = true;
      await chunkHeld;
      await route.continue();
    });
    await page.goto(`${baseURL}/examples/recording`);
    const searchInput = page.locator('input.navbar__search-input');
    await expect(searchInput).toBeVisible();

    await searchInput.focus();
    await page.keyboard.press('Tab');
    await expect(searchInput).not.toBeFocused();

    await page.evaluate(() => {
      document.activeElement?.setAttribute('data-e2e-tab-target', '');
    });
    const tabTarget = page.locator('[data-e2e-tab-target]');
    await expect(tabTarget).toBeFocused();

    // The hold must have caught the chunk, or the test would race the load.
    await expect.poll(() => held).toBe(true);
    releaseChunk();
    // The index has loaded once autocomplete has wrapped the input: it sets
    // role="combobox" just before the plugin's focus call. A fixed wait passes
    // on the unpatched plugin whenever the index loads slower than the wait.
    await expect(searchInput).toHaveAttribute('role', 'combobox');
    await expect(searchInput).not.toBeFocused();
    await expect(tabTarget).toBeFocused();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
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
      // Clicking the Play/Pause toggle starts playback and moves focus off
      // Mute onto the toggle (#726), so Space pauses through it.
      await page.getByRole('button', { name: 'Play', exact: true }).first().click();
      await expectPlaying(page);

      await page.keyboard.press('Space');
      await expect(page.getByRole('button', { name: 'Play', exact: true }).first()).toBeEnabled();
      await expect(mute).toHaveAttribute('aria-pressed', 'true');
    });

    // #726: one Play/Pause button whose name says what a press does.
    test('the Play/Pause toggle keeps focus and its name follows playback; Space on it pauses', async ({
      page,
    }) => {
      const play = page.getByRole('button', { name: 'Play', exact: true });
      await expect(play).toHaveCount(1);
      // Mark the element, so the checks below are about the same button.
      await play.evaluate((el) => el.setAttribute('data-e2e-toggle', ''));
      const toggle = page.locator('[data-e2e-toggle]');

      await play.click();
      await expectPlaying(page);
      await expect(toggle).toHaveAccessibleName('Pause');
      await expect(toggle).toBeFocused();
      await expect(page.getByRole('button', { name: 'Play', exact: true })).toHaveCount(0);

      await page.keyboard.press('Space');
      await expect(toggle).toHaveAccessibleName('Play');
      await expect(toggle).toBeFocused();
      await expectNotPlaying(page);
    });

    // #726: an unavailable button keeps focus and passes Space to the shortcuts.
    test('Stop keeps focus once it is unavailable, and Space then plays', async ({ page }) => {
      const stop = page.getByRole('button', { name: 'Stop', exact: true });
      await page.getByRole('button', { name: 'Play', exact: true }).click();
      await expectPlaying(page);
      await expect(stop).not.toHaveAttribute('aria-disabled', 'true');

      await stop.click();
      await expect(stop).toHaveAttribute('aria-disabled', 'true');
      await expect(stop).toBeFocused();
      await expectNotPlaying(page);

      // Space on the focused, unavailable Stop is the shortcut's play/pause.
      await page.keyboard.press('Space');
      await expectPlaying(page);
      await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
      await expect(stop).toBeFocused();
      await expect(stop).toBeEnabled();
    });
  });
});
