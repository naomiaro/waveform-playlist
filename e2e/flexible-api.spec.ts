import { test, expect } from '@playwright/test';

// Area tags (e2e/areas.ts), named here where the line would not fit.
const ACCESSIBILITY = { tag: '@accessibility' };

/**
 * Flexible API example tests
 *
 * The page builds its own transport and time display from the hooks. Its
 * stopped time display shows `currentTime` from `useCurrentTime()`; it must
 * follow a seek made while nothing is playing (#740), because no other hook
 * re-renders it then.
 */

test.describe('Flexible API Example', { tag: '@react' }, () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/flexible-api`);
    await page.waitForSelector('h1:has-text("Flexible API Example")', { timeout: 30000 });
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
  });

  // The page's own selection fields (Radix) commit on blur or Enter (#815):
  // they parsed every keystroke, and text that was not a time moved the edge to 0.
  test('the selection fields commit a typed time, and keep text that is not one with a message', async ({
    page,
  }) => {
    const start = page.getByPlaceholder('Start', { exact: true });
    const end = page.getByPlaceholder('End', { exact: true });
    await expect(start).toHaveValue('00:00:00.000');

    await end.fill('0:03.25');
    await end.press('Enter');
    await expect(end).toHaveValue('00:00:03.250');

    await start.fill('1.5');
    await start.press('Enter');
    await expect(start).toHaveValue('00:00:01.500');
    await expect(start).toBeFocused();

    // The space of the message is there before it: nothing moves.
    const field = start.locator('xpath=../..');
    const before = await field.boundingBox();
    await start.fill('abc');
    await start.press('Enter');
    await expect(start).toHaveValue('abc');
    expect(await field.boundingBox()).toEqual(before);
    const message = field.getByRole('alert');
    const kept = await message.evaluate(
      (el) => getComputedStyle(el.parentElement!, '::before').visibility
    );
    expect(kept).toBe('hidden');
    // Also in a row that does not wrap its text.
    const text = await message.boundingBox();
    await field.evaluate((el) => (el.style.whiteSpace = 'nowrap'));
    expect(await message.boundingBox()).toEqual(text);
    expect(await field.boundingBox()).toEqual(before);
    await expect(start).toHaveAccessibleDescription('Not a time. Write it like 00:01:23.500');
    await expect(end).toHaveValue('00:00:03.250');

    await start.press('Escape');
    await expect(start).toHaveValue('00:00:01.500');
    await expect(start).toHaveAccessibleDescription('');
  });

  // Review of #951: the fields were keyed by their own text, so a collapsed
  // selection (a click on the waveform) gave both the same key and React kept
  // a stale input; and a commit that reordered the edges remounted the field
  // Tab had just focused.
  test(
    'the selection fields stay two fields after a click on the waveform, and keep focus',
    ACCESSIBILITY,
    async ({ page }) => {
      const start = page.getByPlaceholder('Start', { exact: true });
      const end = page.getByPlaceholder('End', { exact: true });
      const row = page.locator('[data-track-row]').first();
      await row.scrollIntoViewIfNeeded();
      let box: { x: number; y: number; width: number; height: number } | null = null;
      await expect(async () => {
        box = await row.boundingBox();
        expect(box).toBeTruthy();
      }).toPass();

      await page.mouse.click(box!.x + 300, box!.y + box!.height - 10);
      await expect(start).not.toHaveValue('00:00:00.000');
      await page.mouse.click(box!.x + 500, box!.y + box!.height - 10);
      await expect(start).toHaveCount(1);
      await expect(end).toHaveCount(1);
      await expect(start).toHaveValue(await end.inputValue());

      // The clicks left a collapsed selection after 3 s: the start goes first.
      await start.fill('1');
      await start.press('Enter');
      await end.fill('0:03');
      await end.press('Enter');
      await expect(start).toHaveValue('00:00:01.000');
      await expect(end).toHaveValue('00:00:03.000');

      // 5 is after the end: the provider orders the edges, so the end changes
      // while Tab has just moved focus to it.
      await start.fill('5');
      await start.press('Tab');
      await expect(start).toHaveValue('00:00:03.000');
      await expect(end).toHaveValue('00:00:05.000');
      await expect(end).toBeFocused();
    }
  );

  test('the time display follows the skip buttons while stopped', async ({ page }) => {
    const time = page.getByTestId('time-display');
    await expect(time).toHaveText('00:00:00.000');

    await page.getByRole('button', { name: 'Skip +5s' }).click();
    await expect(time).toHaveText('00:00:05.000');

    await page.getByRole('button', { name: 'Skip +5s' }).click();
    await expect(time).toHaveText('00:00:10.000');

    await page.getByRole('button', { name: 'Skip -5s' }).click();
    await expect(time).toHaveText('00:00:05.000');
  });

  test('the time display follows a click on the waveform while stopped', async ({ page }) => {
    const time = page.getByTestId('time-display');
    await expect(time).toHaveText('00:00:00.000');

    const row = page.locator('[data-track-row]').first();
    await row.scrollIntoViewIfNeeded();
    await expect(row).toBeVisible();
    let box: { x: number; y: number; width: number; height: number } | null = null;
    await expect(async () => {
      box = await row.boundingBox();
      expect(box).toBeTruthy();
    }).toPass();

    await page.mouse.click(box!.x + 300, box!.y + box!.height - 10);
    await expect(time).not.toHaveText('00:00:00.000');
    const first = await time.textContent();

    await page.mouse.click(box!.x + 500, box!.y + box!.height - 10);
    await expect(time).not.toHaveText(first!);
  });

  // #843: the page's own volume slider (Radix, not an <input>) passes one
  // gesture id per drag and per key press, so one Undo takes the whole move
  // back. Keyboard Undo does not fire while a slider has focus (#730), so a
  // click on the heading moves focus away before Ctrl+Z.
  test('a volume drag and a held arrow key are one undo step each', async ({ page }) => {
    const panel = page.locator('[data-track-controls]').first();
    const slider = panel.getByRole('slider');
    await expect(slider).toHaveAttribute('aria-valuenow', '100');
    await slider.scrollIntoViewIfNeeded();
    const heading = page.locator('h1:has-text("Flexible API Example")');
    const undo = async () => {
      await heading.click();
      await page.keyboard.press('Control+z');
    };

    let box: { x: number; y: number; width: number; height: number } | null = null;
    await expect(async () => {
      box = await panel.locator('.rt-SliderRoot').boundingBox();
      expect(box).toBeTruthy();
    }).toPass({ timeout: 5000 });
    const y = box!.y + box!.height / 2;
    await page.mouse.move(box!.x + box!.width - 2, y);
    await page.mouse.down();
    for (const fraction of [0.8, 0.6, 0.4]) {
      await page.mouse.move(box!.x + box!.width * fraction, y, { steps: 3 });
    }
    await page.mouse.up();
    await expect(async () => {
      expect(Number(await slider.getAttribute('aria-valuenow'))).toBeLessThan(60);
    }).toPass({ timeout: 5000 });
    await undo();
    await expect(slider).toHaveAttribute('aria-valuenow', '100');

    await slider.focus();
    for (let i = 0; i < 5; i++) await page.keyboard.down('ArrowLeft');
    await page.keyboard.up('ArrowLeft');
    await expect(slider).toHaveAttribute('aria-valuenow', '95');
    await undo();
    await expect(slider).toHaveAttribute('aria-valuenow', '100');
  });
});
