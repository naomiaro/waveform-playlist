import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { holdEnter } from './hold-enter';

/**
 * Effects example tests
 *
 * These tests verify the audio effects functionality:
 * - Effect selection and adding
 * - Effect parameter controls
 * - Effect bypass and removal
 * - Signal chain display
 * - Export with effects
 */

/** A mono 16-bit PCM WAV holding a 220 Hz sine. */
function sineWav(seconds: number, sampleRate = 48000): Buffer {
  const frames = Math.round(seconds * sampleRate);
  const buffer = Buffer.alloc(44 + frames * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + frames * 2, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) {
    const sample = Math.sin((2 * Math.PI * 220 * i) / sampleRate) * 0.3;
    buffer.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }
  return buffer;
}

/** A stereo 16-bit PCM WAV holding the same 220 Hz sine on both channels. */
function stereoSineWav(seconds: number, sampleRate = 48000): Buffer {
  const frames = Math.round(seconds * sampleRate);
  const buffer = Buffer.alloc(44 + frames * 4);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + frames * 4, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(2, 22); // stereo
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 4, 28);
  buffer.writeUInt16LE(4, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(frames * 4, 40);
  for (let i = 0; i < frames; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 220 * i) / sampleRate) * 0.3 * 32767);
    buffer.writeInt16LE(sample, 44 + i * 4);
    buffer.writeInt16LE(sample, 44 + i * 4 + 2);
  }
  return buffer;
}

/**
 * How much a 16-bit PCM WAV of a steady 220 Hz sine differs from itself a
 * tenth of a second later, as an RMS over 1 s to 2.8 s, the larger of the
 * channels. A tenth of a second is 22 whole periods of the sine at any sample
 * rate that is a multiple of 10, so whatever the effect does to it, an effect
 * that does not change over time gives the same samples again: about 0, up
 * to the 16-bit rounding. Only something that moves gives more.
 */
function changeOverATenthOfASecond(wav: Buffer): { channels: number; change: number } {
  const channels = wav.readUInt16LE(22);
  const sampleRate = wav.readUInt32LE(24);
  expect(wav.readUInt16LE(34)).toBe(16);
  expect(sampleRate % 10).toBe(0);
  const lag = sampleRate / 10;
  const sample = (frame: number, channel: number) =>
    wav.readInt16LE(44 + (frame * channels + channel) * 2) / 32768;
  let change = 0;
  for (let channel = 0; channel < channels; channel++) {
    let sum = 0;
    let level = 0;
    let count = 0;
    for (let frame = sampleRate; frame < 2.8 * sampleRate; frame++) {
      const now = sample(frame, channel);
      const d = now - sample(frame + lag, channel);
      sum += d * d;
      level += now * now;
      count++;
    }
    // The sine reaches the file: a silent export would also read "no change".
    expect(Math.sqrt(level / count)).toBeGreaterThan(0.01);
    change = Math.max(change, Math.sqrt(sum / count));
  }
  return { channels, change };
}

async function exportMix(page: Page): Promise<Buffer> {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 120_000 }),
    page.getByRole('button', { name: 'Export Mix', exact: true }).click(),
  ]);
  return readFileSync(await download.path());
}

test.describe('Effects Example', { tag: ['@react', '@effects'] }, () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/effects`);
    // Wait for page to load
    await page.waitForSelector('h1:has-text("Effects")', { timeout: 30000 });
    // Wait for playlist to be ready (all tracks loaded)
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
  });

  test.describe('Effect Selection', () => {
    test('category dropdown filters available effects', async ({ page }) => {
      const categoryDropdown = page.locator('select').first();
      await expect(categoryDropdown).toBeVisible();

      // Select Reverb category
      await categoryDropdown.selectOption('Reverb');

      // Effect dropdown should now show reverb effects
      const effectDropdown = page.locator('select').nth(1);
      const options = await effectDropdown.locator('option').allTextContents();

      expect(options).toContain('Reverb');
      expect(options).toContain('Freeverb');
      expect(options).toContain('JC Reverb');
    });

    test('can add an effect to the chain', async ({ page }) => {
      const effectDropdown = page.locator('select').nth(1);
      const addButton = page.getByRole('button', { name: 'Add Effect' });

      // Select an effect
      await effectDropdown.selectOption('Chorus');

      // Add button should be enabled
      await expect(addButton).toBeEnabled();

      // Click add
      await addButton.click();

      // Effect should appear in the chain (use heading which is the effect card title)
      await expect(page.getByRole('heading', { name: 'Chorus' })).toBeVisible();
    });

    test('clear all removes all effects', async ({ page }) => {
      const clearButton = page.getByRole('button', { name: 'Clear All' });

      // Add an effect first
      const effectDropdown = page.locator('select').nth(1);
      await effectDropdown.selectOption('Phaser');
      await page.getByRole('button', { name: 'Add Effect' }).click();
      await expect(page.getByRole('heading', { name: 'Phaser' })).toBeVisible();

      // Clear all
      await clearButton.click();

      // Phaser should be gone
      await expect(page.getByRole('heading', { name: 'Phaser' })).not.toBeVisible();
    });
  });

  test.describe('Effect Controls', () => {
    test('effect has bypass button', async ({ page }) => {
      // There should be at least one effect with a bypass button
      await expect(page.getByRole('button', { name: 'Bypass Reverb' })).toBeVisible();
    });

    test('effect has remove button', async ({ page }) => {
      const removeButton = page.getByRole('button', { name: 'Remove', exact: true }).first();
      await expect(removeButton).toBeVisible();
    });

    test('effect has parameter sliders', async ({ page }) => {
      // Reverb effect card should have parameter sliders
      const reverbHeading = page.getByRole('heading', { name: 'Reverb' });
      await expect(reverbHeading).toBeVisible();

      // Sliders should be present in the effect controls
      const sliders = page.locator('input[type="range"]');
      const count = await sliders.count();
      expect(count).toBeGreaterThan(0);
    });

    test('can adjust effect parameter', async ({ page }) => {
      // Address the Reverb's Mix slider by name. A positional selector
      // (`input[type=range][min=0][max=1]`.first()) also matches the track
      // volume sliders, and which one is first depends on whether the effect
      // panel has mounted yet — the test used to fill one slider and read
      // another (8 failures in 10 runs).
      const mixSlider = page.getByRole('slider', { name: 'Reverb Mix' });
      await expect(mixSlider).toBeVisible();
      await expect(mixSlider).not.toHaveValue('0.75');

      await mixSlider.fill('0.75');

      // Retrying assertion: the value round-trips through React state.
      await expect(mixSlider).toHaveValue('0.75');
    });

    test('bypass button toggles effect', async ({ page }) => {
      // The button is named after what a press does, and the heading says the state.
      await page.getByRole('button', { name: 'Bypass Reverb' }).click();
      await expect(page.getByRole('heading', { name: 'Reverb (bypassed)' })).toBeVisible();

      await page.getByRole('button', { name: 'Enable Reverb' }).click();
      await expect(page.getByRole('button', { name: 'Bypass Reverb' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Reverb (bypassed)' })).toHaveCount(0);
    });

    test('remove button removes effect', async ({ page }) => {
      // Add a new effect first
      const effectDropdown = page.locator('select').nth(1);
      await effectDropdown.selectOption('Tremolo');
      await page.getByRole('button', { name: 'Add Effect' }).click();
      await expect(page.getByRole('heading', { name: 'Tremolo' })).toBeVisible();

      // Find and click remove for Tremolo (it's the last Remove button since we just added it)
      // Exact: the track panels have a "Remove track" button each since #687
      // (the page's own close button was titled "Delete track" before).
      const removeButtons = page.getByRole('button', { name: 'Remove', exact: true });
      await removeButtons.last().click();

      // Tremolo should be gone
      await expect(page.getByRole('heading', { name: 'Tremolo' })).not.toBeVisible();
    });
  });

  test(
    'the master chain keeps the focus after Add, Remove and Clear All',
    { tag: '@accessibility' },
    async ({ page }) => {
      const select = page.getByRole('combobox', { name: 'Effect to add' });
      const add = page.getByRole('button', { name: 'Add Effect' });
      const removes = page.getByRole('button', { name: 'Remove', exact: true });
      await expect(removes).toHaveCount(1);

      await select.selectOption('Chorus');
      await add.focus();
      await page.keyboard.press('Enter');
      await expect(removes).toHaveCount(2);
      await expect(add).toHaveAttribute('aria-disabled', 'true');
      await expect(add).toBeFocused();

      // The last one: to the Remove before it.
      await removes.last().focus();
      await page.keyboard.press('Enter');
      await expect(removes).toHaveCount(1);
      await expect(removes).toBeFocused();

      await page.getByRole('button', { name: 'Clear All' }).focus();
      await page.keyboard.press('Enter');
      await expect(removes).toHaveCount(0);
      await expect(select).toBeFocused();
    }
  );

  test('a held Enter removes one effect of the master chain, and toggles Bypass once', async ({
    page,
  }) => {
    const removes = page.getByRole('button', { name: 'Remove', exact: true });
    const select = page.getByRole('combobox', { name: 'Effect to add' });
    for (const [i, effect] of ['Chorus', 'Phaser'].entries()) {
      await select.selectOption(effect);
      await page.getByRole('button', { name: 'Add Effect' }).click();
      await expect(removes).toHaveCount(i + 2);
    }
    await page.getByRole('button', { name: 'Bypass Reverb' }).focus();
    await holdEnter(page);
    await expect(page.getByRole('button', { name: 'Enable Reverb' })).toBeFocused();

    await removes.first().focus();
    await holdEnter(page);
    await expect(removes).toHaveCount(2);
  });

  test.describe('Signal Chain', () => {
    test('displays signal chain path', async ({ page }) => {
      await expect(page.getByText('Signal chain:')).toBeVisible();
      await expect(page.getByText('Input')).toBeVisible();
      await expect(page.getByText('Output')).toBeVisible();
    });

    test('signal chain updates when effects are added', async ({ page }) => {
      // Add Chorus effect
      const effectDropdown = page.locator('select').nth(1);
      await effectDropdown.selectOption('Chorus');
      await page.getByRole('button', { name: 'Add Effect' }).click();

      // Signal chain should show Chorus
      await expect(page.getByText('Chorus').last()).toBeVisible();
    });
  });

  test.describe('Track Effects', () => {
    test('each track has FX button', async ({ page }) => {
      const fxButtons = page.getByRole('button', { name: /FX/ });

      // Should have FX button for each track (4 tracks)
      await expect(async () => {
        const count = await fxButtons.count();
        expect(count).toBeGreaterThanOrEqual(4);
      }).toPass({ timeout: 5000 });
    });

    test('FX button shows effect count', async ({ page }) => {
      // FX buttons should show count (e.g., "FX 1")
      await expect(page.getByRole('button', { name: 'FX 1' }).first()).toBeVisible();
    });

    test(
      'the FX button opens a dialog: axe finds nothing, Escape closes only it, focus returns',
      { tag: '@accessibility' },
      async ({ page }) => {
        await page.getByRole('button', { name: 'Play', exact: true }).click();
        const pause = page.getByRole('button', { name: 'Pause', exact: true });
        await expect(pause).toBeVisible();

        const fxButton = page.getByRole('button', { name: 'FX 1' }).first();
        await fxButton.focus();
        await page.keyboard.press('Enter');
        const dialog = page.getByRole('dialog', { name: 'Kick Effects' });
        await expect(dialog).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.map(({ id, nodes }) => [id, nodes[0].html])).toEqual([]);

        // Escape is also the page's Stop shortcut: a shortcut leaves it to an open dialog.
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await expect(fxButton).toBeFocused();
        await expect(pause).toBeVisible();
      }
    );

    test('only a press and a release on the backdrop close the dialog', async ({ page }) => {
      await page.getByRole('button', { name: 'FX 1' }).first().click();
      const dialog = page.getByRole('dialog', { name: 'Kick Effects' });
      const box = (await dialog.boundingBox())!;
      const inside = { x: box.x + box.width / 2, y: box.y + 8 };
      const backdrop = { x: box.x - 40, y: box.y + 40 };
      const drag = async (from: typeof inside, to: typeof inside) => {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 3 });
        await page.mouse.up();
      };

      await drag(backdrop, inside);
      await expect(dialog).toBeVisible();
      await drag(inside, backdrop);
      await expect(dialog).toBeVisible();
      await drag(backdrop, backdrop);
      await expect(dialog).toHaveCount(0);
    });

    // A browser of its own: Playwright's headless Chromium hides scrollbars,
    // and without one nothing can move sideways.
    test('the page behind the dialog does not scroll or move', async ({ playwright, baseURL }) => {
      const browser = await playwright.chromium.launch({
        ignoreDefaultArgs: ['--hide-scrollbars'],
      });
      try {
        const page = await browser.newPage();
        await page.goto(`${baseURL}/examples/effects`);
        await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
        const scrollbarWidth = await page.evaluate(
          () => window.innerWidth - document.documentElement.clientWidth
        );
        expect(scrollbarWidth).toBeGreaterThan(0);
        const place = () =>
          page.evaluate(() => [window.scrollY, document.body.getBoundingClientRect().width]);
        const before = await place();
        await page.getByRole('button', { name: 'FX 1' }).first().click();
        const dialog = page.getByRole('dialog', { name: 'Kick Effects' });
        const box = (await dialog.boundingBox())!;
        const opened = await place();
        expect(opened[1]).toBe(before[1]);
        await expect(page.locator('html')).toHaveCSS('overflow-y', 'hidden');
        for (const x of [box.x - 40, box.x + 40]) {
          await page.mouse.move(x, box.y + 20);
          await page.mouse.wheel(0, 300);
        }
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        expect(await place()).toEqual(opened);
      } finally {
        await browser.close();
      }
    });

    // The focus moves to the next Remove, and a held key repeats there.
    test('a held Enter removes one effect and closes the dialog once', async ({ page }) => {
      const fxButton = page.getByRole('button', { name: 'FX 1' }).first();
      await fxButton.click();
      const dialog = page.getByRole('dialog', { name: 'Kick Effects' });
      const select = dialog.getByRole('combobox', { name: 'Effect to add' });
      const removes = dialog.getByRole('button', { name: 'Remove', exact: true });
      for (const [i, effect] of ['Chorus', 'Phaser'].entries()) {
        await select.selectOption(effect);
        await dialog.getByRole('button', { name: 'Add', exact: true }).click();
        await expect(removes).toHaveCount(i + 2);
      }

      await removes.first().focus();
      await holdEnter(page);
      await expect(removes).toHaveCount(2);

      await dialog.getByRole('button', { name: 'Close' }).focus();
      await holdEnter(page);
      await expect(dialog).toHaveCount(0);
    });

    // Focus on <body> would hand the next Space to Play/Pause behind the dialog.
    test(
      'the dialog keeps the focus after Add and Remove',
      { tag: '@accessibility' },
      async ({ page }) => {
        await page.getByRole('button', { name: 'FX 1' }).first().click();
        const dialog = page.getByRole('dialog', { name: 'Kick Effects' });
        const select = dialog.getByRole('combobox', { name: 'Effect to add' });
        const add = dialog.getByRole('button', { name: 'Add', exact: true });
        const removes = dialog.getByRole('button', { name: 'Remove', exact: true });

        await select.selectOption('Chorus');
        await add.focus();
        await page.keyboard.press('Enter');
        await expect(removes).toHaveCount(2);
        await expect(add).toHaveAttribute('aria-disabled', 'true');
        await expect(add).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(removes).toHaveCount(2);

        // To the Remove that takes its place, and with none left to the select.
        await removes.first().focus();
        await page.keyboard.press('Enter');
        await expect(removes).toHaveCount(1);
        await expect(removes).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(removes).toHaveCount(0);
        await expect(select).toBeFocused();
      }
    );

    // `webaudio-provider:ready` fires once per provider mount (#812), so it
    // cannot count engine builds any more; that an added track builds no
    // engine is a unit test of the browser package (`engineLifetime.test.tsx`).
    // Here: the added file gets its own track with an FX button, its clip
    // loads, and the playlist is ready with it.
    test('an added file gets a track with an FX button, and the playlist is ready with it', async ({
      page,
    }) => {
      const fxButtons = page.getByRole('button', { name: /FX/ });
      await expect(fxButtons).toHaveCount(4);

      await page.locator('input[type="file"]').setInputFiles({
        name: 'tone.wav',
        mimeType: 'audio/wav',
        buffer: sineWav(0.5),
      });

      await expect(fxButtons).toHaveCount(5, { timeout: 10000 });
      const rows = page.locator('[data-track-row]');
      await expect(rows).toHaveCount(5);
      await expect(rows.nth(4).locator('[data-clip-container]')).toHaveCount(1);
      await expect(rows.nth(4).locator('[data-clip-placeholder="true"]')).toHaveCount(0, {
        timeout: 10000,
      });
      await expect(page.locator('[data-waveform-state="ready"]')).toHaveCount(1);
    });
  });

  test.describe('Export', { tag: '@export' }, () => {
    test('export mode dropdown exists', async ({ page }) => {
      const exportDropdown = page.locator('select:has-text("Full Mix")');
      await expect(exportDropdown).toBeVisible();
    });

    test('apply effects checkbox exists and is checked', async ({ page }) => {
      const applyEffectsCheckbox = page.getByRole('checkbox', { name: 'Apply Effects' });
      await expect(applyEffectsCheckbox).toBeVisible();
      await expect(applyEffectsCheckbox).toBeChecked();
    });

    test('export button exists', async ({ page }) => {
      const exportButton = page.getByRole('button', { name: 'Export Mix' });
      await expect(exportButton).toBeVisible();
    });

    test('can select export modes', async ({ page }) => {
      const exportDropdown = page.locator('select:has-text("Full Mix")');

      // Select Individual Track (value is lowercase)
      await exportDropdown.selectOption('Individual Track');
      await expect(exportDropdown).toHaveValue('individual');

      // Select All Tracks (ZIP)
      await exportDropdown.selectOption('All Tracks (ZIP)');
      await expect(exportDropdown).toHaveValue('all');
    });

    // A failed export is shown on the page, in a status line that is always
    // there and of one height, so nothing below it moves when it appears (#817).
    test('a failed export, by the button and as a ZIP, is shown under the export controls', async ({
      page,
    }) => {
      const statusLine = page.locator('[data-export-status]');
      const dropZone = page.getByText('Drop audio files or click to browse', { exact: true });
      /** Top of an element in page coordinates: a click can scroll the page. */
      const pageTop = (locator: typeof statusLine) =>
        locator.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
      const height = (locator: typeof statusLine) =>
        locator.evaluate((el) => el.getBoundingClientRect().height);

      await expect(statusLine).toHaveText('');
      const lineHeight = await height(statusLine);
      expect(lineHeight).toBeGreaterThan(0);
      const dropZoneTop = await pageTop(dropZone);

      // Every download fails from here on: the button's (inside exportWav)
      // and the ZIP's, both made with an object URL.
      await page.evaluate(() => {
        URL.createObjectURL = () => {
          throw new Error('downloads are unavailable');
        };
      });

      await page.getByRole('button', { name: 'Export Mix', exact: true }).click();
      const failure = 'Export failed: downloads are unavailable';
      await expect(statusLine).toHaveText(failure);
      await expect(statusLine).toBeVisible();
      // Announced by the provider, once: not by the line as well.
      await expect(statusLine).not.toHaveAttribute('role');
      await expect(page.locator('[data-announcements] [aria-live="assertive"]')).toHaveText(
        failure
      );
      // The whole message is in the tooltip when the line cuts it off.
      await expect(statusLine).toHaveAttribute('title', failure);
      expect(await height(statusLine)).toBe(lineHeight);
      expect(await pageTop(dropZone)).toBe(dropZoneTop);

      // The next export clears the message when it starts (#1037): the line
      // empties before the same failure fills it again.
      await statusLine.evaluate((line) => {
        const texts: (string | null)[] = [];
        new MutationObserver(() => texts.push(line.textContent)).observe(line, {
          childList: true,
          characterData: true,
          subtree: true,
        });
        (window as unknown as { statusTexts: typeof texts }).statusTexts = texts;
      });
      await page.getByRole('button', { name: 'Export Mix', exact: true }).click();
      await expect
        .poll(() =>
          page.evaluate(() => (window as unknown as { statusTexts: string[] }).statusTexts)
        )
        .toEqual(['', failure]);

      // Another mode clears the message of the last one.
      await page.locator('select:has-text("Full Mix")').selectOption('All Tracks (ZIP)');
      await expect(statusLine).toHaveText('');

      await page.getByRole('button', { name: 'Export ZIP', exact: true }).click();
      // The ZIP is written first: the mix with its tail, for the length, then
      // the four tracks (#1305).
      await expect(statusLine).toHaveText('ZIP export failed: downloads are unavailable', {
        timeout: 20_000,
      });
      expect(await pageTop(dropZone)).toBe(dropZoneTop);
    });

    // One track chosen by id is exported as it sounds alone (#817): its mute
    // is ignored. A steady sine on a fifth track, muted, is exported alone; the
    // drums of the other four would make the file change over time, and the
    // mute, if applied, would make it silent.
    test('a muted track exported alone is its own audio', async ({ page }) => {
      // The master reverb's tail would change the file over time.
      await expect(page.getByRole('heading', { name: 'Reverb', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Clear All', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Reverb', exact: true })).toHaveCount(0);

      await page.locator('input[type="file"]').setInputFiles({
        name: 'steady.wav',
        mimeType: 'audio/wav',
        buffer: sineWav(3),
      });
      const rows = page.locator('[data-track-row]');
      await expect(rows).toHaveCount(5, { timeout: 10000 });
      await expect(rows.nth(4).locator('[data-clip-placeholder="true"]')).toHaveCount(0, {
        timeout: 10000,
      });
      const mute = page.getByRole('button', { name: /^Mute, / }).nth(4);
      await mute.click();
      await expect(mute).toHaveAttribute('aria-pressed', 'true');

      await page.locator('select:has-text("Full Mix")').selectOption('Individual Track');
      const trackSelect = page.locator('select:has(option:text-is("steady"))');
      await trackSelect.selectOption({ label: 'steady' });

      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 120_000 }),
        page.getByRole('button', { name: 'Export Track', exact: true }).click(),
      ]);
      const { channels, change } = changeOverATenthOfASecond(readFileSync(await download.path()));
      // Two channels of a mono file too (#942).
      expect(channels).toBe(2);
      expect(change).toBeLessThan(0.001);
      expect(download.suggestedFilename()).toBe('track_steady.wav');
    });

    // Tone's Chorus, Tremolo, AutoPanner and AutoFilter have an LFO that runs
    // only after start(); never started, each is a fixed delay, gain, pan and
    // filter (#820). A steady sine, soloed, is exported through each on the
    // master chain: the file has to change over time. With a mono source too:
    // the two sides of a tremolo add up to a steady level, so a file of one
    // channel would not change at all (#942).
    test.describe('an LFO effect modulates in an exported WAV', () => {
      async function soloSine(page: Page, buffer: Buffer) {
        // The page starts with a reverb on the master chain. Its tail is
        // noise that is still dying away in the measured second, so it goes.
        await expect(page.getByRole('heading', { name: 'Reverb', exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Clear All', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Reverb', exact: true })).toHaveCount(0);

        await page.locator('input[type="file"]').setInputFiles({
          name: 'steady.wav',
          mimeType: 'audio/wav',
          buffer,
        });
        const rows = page.locator('[data-track-row]');
        await expect(rows).toHaveCount(5, { timeout: 10000 });
        await expect(rows.nth(4).locator('[data-clip-placeholder="true"]')).toHaveCount(0, {
          timeout: 10000,
        });
        const solo = page.getByRole('button', { name: /^Solo, / }).nth(4);
        await solo.click();
        await expect(solo).toHaveAttribute('aria-pressed', 'true');
      }

      test('control: without an effect the exported sine does not change over time', async ({
        page,
      }) => {
        await soloSine(page, stereoSineWav(3));
        const { channels, change } = changeOverATenthOfASecond(await exportMix(page));
        expect(channels).toBe(2);
        expect(change).toBeLessThan(0.001);
      });

      const cases = [
        ...['Chorus', 'Tremolo', 'Auto Panner', 'Auto Filter'].map((name) => ({
          name,
          title: name,
          wav: stereoSineWav,
        })),
        { name: 'Tremolo', title: 'Tremolo, with a mono source', wav: sineWav },
      ];
      for (const { name, title, wav } of cases) {
        test(title, async ({ page }) => {
          await soloSine(page, wav(3));
          await page.locator('select').nth(1).selectOption(name);
          await page.getByRole('button', { name: 'Add Effect', exact: true }).click();
          await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();

          const { channels, change } = changeOverATenthOfASecond(await exportMix(page));
          expect(change).toBeGreaterThan(0.01);
          expect(channels).toBe(2);
        });
      }
    });
  });

  test.describe('Playback with Effects', () => {
    test('play button starts playback', async ({ page }) => {
      const playButton = page.getByRole('button', { name: 'Play' });
      await playButton.click();

      // Time should advance
      await page.waitForTimeout(200);

      const timeDisplay = page.getByText(/^\d{2}:\d{2}:\d{2}\.\d{3}$/);
      const timeText = await timeDisplay.textContent();
      expect(timeText).not.toBe('00:00:00.000');

      // Stop playback
      await page.getByRole('button', { name: 'Stop' }).click();
    });

    test('can toggle loop mode', async ({ page }) => {
      const loopButton = page.getByRole('button', { name: 'Loop', exact: true });
      await expect(loopButton).toHaveAttribute('aria-pressed', 'false');

      // Click to enable loop
      await loopButton.click();

      // The name stays, the state is aria-pressed.
      await expect(loopButton).toHaveAttribute('aria-pressed', 'true');
    });
  });

  test.describe('Effect Categories', () => {
    test('all effect categories are available', async ({ page }) => {
      const categoryDropdown = page.locator('select').first();

      const options = await categoryDropdown.locator('option').allTextContents();

      expect(options).toContain('All Categories');
      expect(options).toContain('Reverb');
      expect(options).toContain('Delay');
      expect(options).toContain('Modulation');
      expect(options).toContain('Filter');
      expect(options).toContain('Distortion');
      expect(options).toContain('Dynamics');
      expect(options).toContain('Spatial');
    });

    test('filtering by category shows correct effects', async ({ page }) => {
      const categoryDropdown = page.locator('select').first();
      const effectDropdown = page.locator('select').nth(1);

      // Test Delay category
      await categoryDropdown.selectOption('Delay');
      let options = await effectDropdown.locator('option').allTextContents();
      expect(options).toContain('Feedback Delay');
      expect(options).toContain('Ping Pong Delay');

      // Test Dynamics category
      await categoryDropdown.selectOption('Dynamics');
      options = await effectDropdown.locator('option').allTextContents();
      expect(options).toContain('Compressor');
      expect(options).toContain('Limiter');
      expect(options).toContain('Gate');
    });
  });
});
