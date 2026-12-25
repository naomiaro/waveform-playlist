/**
 * A held Enter presses a button once, on the React pages, where a repeat would
 * do harm: Play/Pause, an export, a download.
 */
import { test, expect, type Page } from '@playwright/test';
import { holdEnter } from './hold-enter';

/** The names of the files the page downloads from here on. */
function downloadsOf(page: Page): readonly string[] {
  const names: string[] = [];
  page.on('download', (download) => names.push(download.suggestedFilename()));
  return names;
}

test.describe('a held Enter', { tag: ['@react', '@accessibility'] }, () => {
  test('on Play starts playback, and does not pause it again', async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/multi-clip`);
    const play = page.getByRole('button', { name: 'Play', exact: true });
    await expect(play).toBeVisible();
    await expect(play).not.toHaveAttribute('aria-disabled', 'true');
    await play.focus();
    // Four keydowns: a toggle that follows each ends where it began.
    await holdEnter(page);
    const pause = page.getByRole('button', { name: 'Pause', exact: true });
    await expect(pause).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(play).toBeFocused();
  });

  test(
    'on Download JSON downloads one file',
    { tag: '@annotations' },
    async ({ page, baseURL }) => {
      await page.goto(`${baseURL}/examples/annotations`);
      const button = page.getByRole('button', { name: 'Download JSON' });
      await expect(button).toBeVisible();
      await expect(button).not.toHaveAttribute('aria-disabled', 'true');
      const downloads = downloadsOf(page);
      await button.focus();
      await holdEnter(page);
      // A press of its own, whose file comes after those of the held key.
      await page.keyboard.press('Enter');
      await expect.poll(() => downloads.length).toBeGreaterThanOrEqual(2);
      await page.waitForTimeout(300);
      expect(downloads).toHaveLength(2);
    }
  );

  test(
    'on Export ZIP downloads one file, and the button keeps the focus',
    { tag: ['@effects', '@export'] },
    async ({ page, baseURL }) => {
      test.setTimeout(90_000);
      await page.goto(`${baseURL}/examples/effects`);
      // An export of tracks that are still loading fails.
      await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30_000 });
      await page.getByRole('combobox', { name: 'What to export' }).selectOption('all');
      const button = page.getByRole('button', { name: 'Export ZIP' });
      await expect(button).not.toHaveAttribute('aria-disabled', 'true');
      const downloads = downloadsOf(page);
      await button.focus();
      await holdEnter(page);
      await expect.poll(() => downloads.length, { timeout: 60_000 }).toBe(1);
      await expect(button).toBeFocused();
    }
  );
});
