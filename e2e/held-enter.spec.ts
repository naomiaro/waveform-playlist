/**
 * A held Enter presses a button once, on the React pages, where a repeat would
 * do harm: Play/Pause, an export, a download, a toggle, an add, an annotation's
 * action (unless it has `repeats`).
 */
import { test, expect, type Page } from '@playwright/test';
import { holdEnter } from './hold-enter';
import { addTimedMicrophone } from './timed-microphone';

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

  test("on the flexible-api page's own M, S, Loop and Auto-scroll flips each once", async ({
    page,
    baseURL,
  }) => {
    await page.goto(`${baseURL}/examples/flexible-api`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30_000 });
    // M and S show their state as a style: solid while on.
    for (const name of ['M', 'S']) {
      const button = page.getByRole('button', { name, exact: true }).first();
      await expect(button).toHaveClass(/rt-variant-outline/);
      await button.focus();
      await holdEnter(page);
      await expect(button).toHaveClass(/rt-variant-solid/);
    }
    const loop = page.getByRole('button', { name: 'Loop', exact: true });
    await loop.focus();
    await holdEnter(page);
    await expect(loop).toHaveAttribute('aria-pressed', 'true');
    const autoScroll = page.getByRole('switch', { name: 'Auto-scroll' });
    const before = await autoScroll.isChecked();
    await autoScroll.focus();
    await holdEnter(page);
    await expect(autoScroll).toBeChecked({ checked: !before });
  });

  test('on Add Annotation adds one', { tag: '@annotations' }, async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/annotations`);
    const rows = page.getByRole('grid', { name: 'Annotations', exact: true }).getByRole('gridcell');
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30_000 });
    // The annotations fill the audio: taking two out makes room for more.
    for (let i = 0; i < 2; i++) await rows.nth(1).getByRole('button', { name: '🗑' }).click();
    const count = await rows.count();
    await page.getByRole('button', { name: '+ Add Annotation' }).focus();
    await holdEnter(page);
    await expect(rows).toHaveCount(count + 1);
  });

  test('on New Track adds one', { tag: '@recording' }, async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/recording`);
    await page.getByRole('button', { name: '+ New Track' }).focus();
    await holdEnter(page);
    await expect(page.locator('[data-track-name]')).toHaveCount(1);
  });

  test(
    'on Record with no track adds one track and records one take on it',
    { tag: '@recording' },
    async ({ page, baseURL }) => {
      // A microphone the browser grants without a prompt: silence.
      await page.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = async () =>
          new AudioContext().createMediaStreamDestination().stream;
      });
      await page.goto(`${baseURL}/examples/recording`);
      const names = page.locator('[data-track-name]');
      await page.getByRole('button', { name: 'Enable Mic' }).click();
      const record = page.getByRole('button', { name: 'Record', exact: true });
      await expect(record).not.toHaveAttribute('aria-disabled', 'true');
      await record.focus();
      await holdEnter(page);
      await expect(record).toHaveAttribute('aria-pressed', 'true');
      await expect(names).toHaveCount(1);
    }
  );

  test(
    'across the end of a take presses nothing a second time',
    { tag: '@recording' },
    async ({ page, baseURL }) => {
      await page.context().grantPermissions(['microphone'], { origin: new URL(baseURL!).origin });
      await addTimedMicrophone(page);
      await page.goto(`${baseURL}/examples/recording`);
      await expect(page.locator('[data-waveform-state="ready"]')).toHaveCount(1, {
        timeout: 30_000,
      });
      await page.getByRole('combobox', { name: /Microphone/ }).selectOption('timed');
      await page.getByRole('button', { name: '+ New Track' }).click();
      const names = page.locator('[data-track-name]');
      await expect(names).toHaveCount(1);
      const mute = page.getByRole('button', { name: /^Mute, / });
      const remove = page.getByRole('button', { name: /^Remove track / });
      const record = page.getByRole('button', { name: 'Record', exact: true });
      // Escape ends the take while Enter is held.
      const endTake = async () => {
        await expect(record).toHaveAttribute('aria-pressed', 'true');
        await page.keyboard.press('Escape');
        await expect(record).not.toHaveAttribute('aria-disabled', 'true');
      };

      // Enter began while the button was unavailable.
      for (const button of [mute, remove]) {
        await button.focus();
        await page.keyboard.press('r');
        await expect(button).toHaveAttribute('aria-disabled', 'true');
        await holdEnter(page, endTake);
        await expect(button).not.toHaveAttribute('aria-disabled', 'true');
        await expect(mute).toHaveAttribute('aria-pressed', 'false');
        await expect(names).toHaveCount(1);
      }

      // Enter began it: the button is available, unavailable and available again.
      await record.focus();
      await holdEnter(page, endTake);
      await expect(record).toBeFocused();
      await expect(record).toHaveAttribute('aria-pressed', 'false');
      await expect(record).not.toHaveAttribute('aria-disabled', 'true');
    }
  );

  test('on Mute and on Loop flips it once', async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/multi-clip`);
    const mute = page.getByRole('button', { name: /^Mute/ }).first();
    await expect(mute).toHaveAttribute('aria-pressed', 'false');
    await mute.focus();
    // Four keydowns: a toggle that follows each ends where it began.
    await holdEnter(page);
    await expect(mute).toHaveAttribute('aria-pressed', 'true');

    const loop = page.getByRole('button', { name: 'Loop', exact: true });
    await expect(loop).toHaveAttribute('aria-pressed', 'false');
    await loop.focus();
    await holdEnter(page);
    await expect(loop).toHaveAttribute('aria-pressed', 'true');
  });

  test(
    "on an annotation's action runs it once, and again and again with `repeats`",
    { tag: '@annotations' },
    async ({ page, baseURL }) => {
      await page.goto(`${baseURL}/examples/annotations`);
      const cells = page
        .getByRole('grid', { name: 'Annotations', exact: true })
        .getByRole('gridcell');
      const cell = cells.first();
      await expect(cell).toBeVisible();
      const count = await cells.count();
      const times = cell.getByText(/^\d+:\d{2}\.\d{3} - /);
      const end = async () => Number(((await times.textContent()) ?? '').split(':').pop());

      const before = await end();
      await cell.getByRole('button', { name: '−' }).focus();
      await holdEnter(page);
      // Four keydowns of 10 ms each.
      await expect.poll(async () => Math.round((before - (await end())) * 1000)).toBe(40);

      await cell.getByRole('button', { name: '✂' }).focus();
      await holdEnter(page);
      await expect(cells).toHaveCount(count + 1);
    }
  );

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

test(
  'Export ZIP is unavailable until the tracks have loaded',
  { tag: ['@react', '@effects', '@export', '@accessibility'] },
  async ({ page, baseURL }) => {
    let load = () => {};
    const released = new Promise<void>((resolve) => (load = resolve));
    await page.route('**/*.opus', async (route) => {
      await released;
      await route.continue();
    });
    await page.goto(`${baseURL}/examples/effects`);
    await page.getByRole('combobox', { name: 'What to export' }).selectOption('all');
    const button = page.getByRole('button', { name: 'Export ZIP' });
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await button.focus();
    await page.keyboard.press('Enter');
    load();
    await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
    await expect(button).toBeFocused();
    // The press before did nothing: it failed with "No clips to export".
    await expect(page.locator('[data-export-status]')).toBeEmpty();
  }
);
