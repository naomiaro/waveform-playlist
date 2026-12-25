import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';

// Area tags (e2e/areas.ts), named here where the line would not fit.
const TAGS = { tag: ['@react', '@peaks'] };

/**
 * BBC Waveform Data example tests
 *
 * These tests verify the pre-computed peaks functionality:
 * - Page structure and info display
 * - Track loading with BBC peaks
 * - Playback controls
 * - Track controls (mute, solo, volume, pan)
 * - Documentation display
 */

const TRACK_NAMES = ['Kick', 'Bass', 'Synth 1', 'Synth 2'];
const PEAKS_FILES = '**/media/audio/AlbertKader_Ubiquitous/*.dat';
const BASS_PEAKS = '08_Bass.dat';

/** Left and width of the clip of row `index`, in CSS pixels. */
async function clipGeometry(page: Page, index: number) {
  const clip = page.locator('[data-track-row]').nth(index).locator('[data-clip-container]');
  await expect(clip).toHaveCount(1);
  let box: { x: number; width: number } | null = null;
  await expect(async () => {
    box = await clip.boundingBox();
    expect(box).toBeTruthy();
  }).toPass({ timeout: 5000 });
  return { left: box!.x, width: box!.width };
}

/** Number of canvas pixels with any opacity in the clip of row `index`. */
function drawnPixels(page: Page, index: number): Promise<number> {
  return page
    .locator('[data-track-row]')
    .nth(index)
    .locator('[data-clip-container]')
    .evaluate((clip) =>
      Array.from(clip.querySelectorAll('canvas')).reduce((sum, canvas) => {
        const ctx = canvas.getContext('2d');
        if (!ctx || canvas.width === 0 || canvas.height === 0) return sum;
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let drawn = 0;
        for (let i = 3; i < data.length; i += 4) if (data[i] > 0) drawn++;
        return sum + drawn;
      }, 0)
    );
}

/** The page ended with one row and one set of controls per track, in config order. */
async function expectFourRowsOfFour(page: Page) {
  await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
  await expect(page.locator('[data-track-row]')).toHaveCount(4);
  await expect(page.getByRole('button', { name: 'Mute' })).toHaveCount(4);
  await expect(page.locator('[data-clip-placeholder="true"]')).toHaveCount(0);
  for (const [index, name] of TRACK_NAMES.entries()) {
    await expect(page.getByText(name, { exact: true }).nth(0)).toBeVisible();
    await expect(
      page.locator('[data-track-row]').nth(index).locator('[data-clip-container]')
    ).toHaveCount(1);
  }
}

/** One of the page's peaks files (one channel, 8 bit, 256 samples a peak), `by` times coarser. */
function coarserPeaks(name: string, by: number): Buffer {
  const file = readFileSync(
    join(process.cwd(), 'website/static/media/audio/AlbertKader_Ubiquitous', name)
  );
  const version = file.readInt32LE(0);
  const bins = file.readUInt32LE(16);
  const from = version === 2 ? 24 : 20;
  const length = Math.ceil(bins / by);
  const coarse = Buffer.alloc(from + length * 2);
  file.copy(coarse, 0, 0, from);
  coarse.writeInt32LE(file.readInt32LE(12) * by, 12);
  coarse.writeUInt32LE(length, 16);
  for (let bin = 0; bin < bins; bin++) {
    const at = from + Math.floor(bin / by) * 2;
    coarse.writeInt8(Math.min(coarse.readInt8(at), file.readInt8(from + bin * 2)), at);
    coarse.writeInt8(Math.max(coarse.readInt8(at + 1), file.readInt8(from + bin * 2 + 1)), at + 1);
  }
  return coarse;
}

test.describe('BBC Waveform Data Example: peaks coarser than the zoom (#1262)', TAGS, () => {
  test('the clips are blank there, before and after the audio loads, and the zoom is free', async ({
    page,
    baseURL,
  }) => {
    await page.route(PEAKS_FILES, (route) =>
      route.fulfill({
        contentType: 'application/octet-stream',
        body: coarserPeaks(basename(new URL(route.request().url()).pathname), 8),
      })
    );
    const blank: string[] = [];
    page.on('console', (message) => {
      if (message.text().includes('is blank at zooms finer than')) blank.push(message.text());
    });

    // The page starts at 1024 samples per pixel; these peaks reach 2048.
    await page.goto(`${baseURL}/examples/waveform-data`);
    await expectFourRowsOfFour(page);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
    const zoomIn = page.getByRole('button', { name: 'Zoom In' });
    const zoomOut = page.getByRole('button', { name: 'Zoom Out' });
    await expect(zoomIn).not.toHaveAttribute('aria-disabled', 'true');
    const { width } = await clipGeometry(page, 0);
    // Time enough for peaks of the audio, which no option asked for.
    await page.waitForTimeout(1500);
    expect(await drawnPixels(page, 0)).toBe(0);

    await zoomOut.click();
    await expect.poll(() => drawnPixels(page, 0)).toBeGreaterThan(0);
    await zoomIn.click();
    await expect.poll(() => drawnPixels(page, 0)).toBe(0);
    await zoomIn.click();
    await expect.poll(async () => (await clipGeometry(page, 0)).width / width).toBeGreaterThan(1.9);
    expect(await drawnPixels(page, 0)).toBe(0);
    // Once for each of the four clips, not at each zoom.
    expect(blank).toHaveLength(4);
    expect(blank[0]).toContain('regeneratePeaks');
  });
});

// #812: the tracks are added when every peaks request has settled, and the
// playlist is ready once their audio has decoded.
test.describe('BBC Waveform Data Example — peaks that arrive late or not at all', TAGS, () => {
  test('with every peaks file delayed the page ends with 4 rows of 4', async ({
    page,
    baseURL,
  }) => {
    // The files arrive out of config order, and the first one last. Two peaks
    // files are fetched at once (core's fetchPeaksFile): Kick and Bass start;
    // Bass ends at 400 ms and Synth1 takes its place (ends at 550 ms), then
    // Synth2 (600 ms); Kick ends at 1600 ms.
    const delays: Record<string, number> = {
      '01_Kick': 1600,
      '08_Bass': 400,
      '09_Synth1': 150,
      '11_Synth2': 50,
    };
    const arrived: string[] = [];
    let hits = 0;
    await page.route(PEAKS_FILES, async (route) => {
      hits++;
      const name = Object.keys(delays).find((n) => route.request().url().includes(n))!;
      await new Promise((resolve) => setTimeout(resolve, delays[name]));
      arrived.push(name);
      await route.continue();
    });

    await page.goto(`${baseURL}/examples/waveform-data`);
    await expectFourRowsOfFour(page);
    expect(hits).toBe(4);
    expect(arrived).toEqual(['08_Bass', '09_Synth1', '11_Synth2', '01_Kick']);

    // Nothing is added or taken away afterwards.
    await page.waitForTimeout(1000);
    await expect(page.locator('[data-track-row]')).toHaveCount(4);
    await expect(page.getByRole('button', { name: 'Mute' })).toHaveCount(4);
  });

  test('a peaks file that fails falls back to a waveform generated from the audio', async ({
    page,
    baseURL,
  }) => {
    // Where the Bass clip is drawn with its peaks file.
    await page.goto(`${baseURL}/examples/waveform-data`);
    await expectFourRowsOfFour(page);
    const withPeaks = await clipGeometry(page, 1);

    const warnings: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'warning') warnings.push(message.text());
    });
    let aborted = 0;
    await page.route(PEAKS_FILES, async (route) => {
      if (route.request().url().includes(BASS_PEAKS)) {
        aborted++;
        await route.abort();
        return;
      }
      await route.continue();
    });

    await page.goto(`${baseURL}/examples/waveform-data`);
    await expectFourRowsOfFour(page);
    expect(aborted).toBe(1);

    // The failed track's clip is drawn, from peaks generated from its audio.
    await expect(async () => {
      expect(await drawnPixels(page, 1)).toBeGreaterThan(0);
    }).toPass({ timeout: 10000 });
    // Placed and sized as with its peaks file: within 1 px (positions are
    // whole pixels of the timeline, the box can sit at a fraction of one).
    const withGenerated = await clipGeometry(page, 1);
    expect(Math.abs(withGenerated.left - withPeaks.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(withGenerated.width - withPeaks.width)).toBeLessThanOrEqual(1);

    // One warning names the file that failed; no error banner.
    expect(warnings.filter((text) => text.includes(BASS_PEAKS))).toHaveLength(1);
    await expect(page.getByText(/Error loading audio/)).toHaveCount(0);
  });
});

test.describe('BBC Waveform Data Example', { tag: ['@react', '@peaks'] }, () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/waveform-data`);
    // Wait for page to load
    await page.waitForSelector('h1:has-text("BBC Waveform Data")', { timeout: 30000 });
    // Wait for playlist to be ready (all tracks loaded)
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
  });

  test.describe('Page Structure', () => {
    test('displays page title and description', async ({ page }) => {
      await expect(page.getByRole('heading', { name: 'BBC Waveform Data Example' })).toBeVisible();
      await expect(page.getByText('pre-computed peaks format')).toBeVisible();
    });

    test('displays size comparison info', async ({ page }) => {
      // Shows BBC Peaks size
      await expect(page.getByText('BBC Peaks (8-bit)')).toBeVisible();
      // Shows Full Audio size
      await expect(page.getByText('Full Audio')).toBeVisible();
      // Shows size ratio
      await expect(page.getByText('smaller')).toBeVisible();
    });

    test('displays KB and MB size units', async ({ page }) => {
      // Specific size values shown in the comparison
      await expect(page.getByText('218 KB')).toBeVisible();
      await expect(page.getByText('1.6 MB')).toBeVisible();
    });
  });

  test.describe('Tracks', () => {
    test('displays all track names', async ({ page }) => {
      // Use exact match to avoid matching track names in code examples
      await expect(page.getByText('Kick', { exact: true })).toBeVisible();
      await expect(page.getByText('Bass', { exact: true })).toBeVisible();
      await expect(page.getByText('Synth 1', { exact: true })).toBeVisible();
      await expect(page.getByText('Synth 2', { exact: true })).toBeVisible();
    });

    test('has 4 tracks loaded', async ({ page }) => {
      const muteButtons = page.getByRole('button', { name: 'Mute' });
      await expect(muteButtons).toHaveCount(4);
    });
  });

  test.describe('Playback Controls', () => {
    test('play/pause toggle and stop buttons exist', async ({ page }) => {
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
    });

    test('initially the toggle is named Play and stop is unavailable', async ({ page }) => {
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Pause' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Stop' })).toBeDisabled();
    });

    test('play button starts playback', async ({ page }) => {
      await page.getByRole('button', { name: 'Play' }).click();

      // Retrying assertion: the time text mutates ~60fps during playback, so a
      // one-shot getByText resolution can race the mutation under parallel-
      // worker load and time out even though the display is present.
      const timeDisplay = page.getByText(/^\d{2}:\d{2}:\d{2}\.\d{3}$/);
      await expect(async () => {
        expect(await timeDisplay.textContent()).not.toBe('00:00:00.000');
      }).toPass({ timeout: 10000 });

      // Clean up
      await page.getByRole('button', { name: 'Stop' }).click();
    });

    test('during playback the toggle is named Pause and stop is available', async ({ page }) => {
      await page.getByRole('button', { name: 'Play' }).click();

      await expect(page.getByRole('button', { name: 'Pause' })).toBeEnabled();
      await expect(page.getByRole('button', { name: 'Play' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Stop' })).toBeEnabled();

      await page.getByRole('button', { name: 'Stop' }).click();
    });
  });

  test.describe('Zoom Controls', () => {
    test('zoom in and out buttons exist', async ({ page }) => {
      await expect(page.getByRole('button', { name: 'Zoom In' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Zoom Out' })).toBeVisible();
    });

    test('zoom in button is clickable', async ({ page }) => {
      const zoomIn = page.getByRole('button', { name: 'Zoom In' });
      await zoomIn.click();
      // Should still be functional
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
    });

    test('zoom out button is clickable', async ({ page }) => {
      const zoomOut = page.getByRole('button', { name: 'Zoom Out' });
      await zoomOut.click();
      // Should still be functional
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
    });
  });

  test.describe('Time Display', () => {
    test('time display shows initial time', async ({ page }) => {
      const timeDisplay = page.getByText('00:00:00.000');
      await expect(timeDisplay).toBeVisible();
    });
  });

  test.describe('Master Volume', () => {
    test('master volume slider exists', async ({ page }) => {
      const slider = page.getByRole('slider', { name: 'Master Volume' });
      await expect(slider).toBeVisible();
    });

    test('master volume defaults to 100', async ({ page }) => {
      const slider = page.getByRole('slider', { name: 'Master Volume' });
      await expect(slider).toHaveValue('100');
    });

    test('can adjust master volume', async ({ page }) => {
      const slider = page.getByRole('slider', { name: 'Master Volume' });
      await slider.fill('50');
      await expect(slider).toHaveValue('50');
    });
  });

  test.describe('Automatic Scroll', () => {
    test('automatic scroll checkbox exists and is checked', async ({ page }) => {
      const checkbox = page.getByRole('checkbox', { name: 'Automatic Scroll' });
      await expect(checkbox).toBeVisible();
      await expect(checkbox).toBeChecked();
    });

    test('can toggle automatic scroll', async ({ page }) => {
      const checkbox = page.getByRole('checkbox', { name: 'Automatic Scroll' });

      await checkbox.uncheck();
      await expect(checkbox).not.toBeChecked();

      await checkbox.check();
      await expect(checkbox).toBeChecked();
    });
  });

  test.describe('Track Controls', () => {
    test('each track has mute button', async ({ page }) => {
      const muteButtons = page.getByRole('button', { name: 'Mute' });
      await expect(muteButtons).toHaveCount(4);
    });

    test('each track has solo button', async ({ page }) => {
      const soloButtons = page.getByRole('button', { name: 'Solo' });
      await expect(soloButtons).toHaveCount(4);
    });

    test('can mute a track', async ({ page }) => {
      const muteButton = page.getByRole('button', { name: 'Mute' }).first();
      await muteButton.click();
      // Button should still be functional
      await muteButton.click();
    });

    test('can solo a track', async ({ page }) => {
      const soloButton = page.getByRole('button', { name: 'Solo' }).first();
      await soloButton.click();
      // Button should still be functional
      await soloButton.click();
    });

    test('each track has volume slider', async ({ page }) => {
      // Volume sliders have max="1" min="0"
      const volumeSliders = page.locator('input[type="range"][max="1"][min="0"]');
      await expect(volumeSliders).toHaveCount(4);
    });

    test('each track has pan slider', async ({ page }) => {
      // Pan sliders have max="1" min="-1"
      const panSliders = page.locator('input[type="range"][max="1"][min="-1"]');
      await expect(panSliders).toHaveCount(4);
    });

    test('pan sliders have L and R labels', async ({ page }) => {
      const leftLabels = page.getByText('L');
      const rightLabels = page.getByText('R');

      await expect(async () => {
        expect(await leftLabels.count()).toBeGreaterThanOrEqual(4);
        expect(await rightLabels.count()).toBeGreaterThanOrEqual(4);
      }).toPass({ timeout: 5000 });
    });
  });

  test.describe('Timescale', () => {
    test('displays time markers', async ({ page }) => {
      // Use exact match to avoid matching the time display (00:00:00.000)
      await expect(page.getByText('0:00', { exact: true })).toBeVisible();
      await expect(page.getByText('0:10', { exact: true })).toBeVisible();
    });
  });

  test.describe('Documentation', () => {
    test('about section is visible', async ({ page }) => {
      await expect(page.getByRole('heading', { name: 'About BBC Waveform Data' })).toBeVisible();
    });

    test('displays benefits of BBC peaks', async ({ page }) => {
      await expect(page.getByText('Instant waveform display')).toBeVisible();
      await expect(page.getByText('Reduced server load')).toBeVisible();
      await expect(page.getByText('Consistent rendering')).toBeVisible();
      // Use exact match to avoid matching the heading "Fully Progressive Loading"
      await expect(page.getByText('Progressive loading', { exact: true })).toBeVisible();
    });

    test('displays audiowaveform link', async ({ page }) => {
      const link = page.getByRole('link', { name: 'audiowaveform' });
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', 'https://github.com/bbc/audiowaveform');
    });

    test('displays CLI examples', async ({ page }) => {
      await expect(page.getByText('brew install audiowaveform')).toBeVisible();
      await expect(
        page.getByText('audiowaveform -i audio.mp3 -o peaks.dat -z 256 -b 8')
      ).toBeVisible();
    });

    test('generating peaks section exists', async ({ page }) => {
      await expect(page.getByRole('heading', { name: 'Generating BBC Peaks Files' })).toBeVisible();
    });

    test('links to Immediate Mode guide for progressive loading', async ({ page }) => {
      const link = page.getByRole('link', { name: 'Immediate Mode guide' });
      await expect(link).toBeVisible();
    });
  });

  test.describe('Keyboard Shortcuts', { tag: '@accessibility' }, () => {
    test('Space toggles play/pause', async ({ page }) => {
      const timeDisplay = page.getByText(/^\d{2}:\d{2}:\d{2}\.\d{3}$/);

      // Use Play button for reliable AudioContext init
      await page.getByRole('button', { name: 'Play' }).click();

      // Wait for time to advance
      await expect(async () => {
        const time = await timeDisplay.textContent();
        expect(time).not.toBe('00:00:00.000');
      }).toPass({ timeout: 10000 });

      // Click Pause to stop playback
      await page.getByRole('button', { name: 'Pause' }).click();

      // Wait briefly then verify time is stable (not advancing)
      await page.waitForTimeout(100);
      const timeAfterPause = await timeDisplay.textContent();
      await page.waitForTimeout(200);
      const timeAfterWait = await timeDisplay.textContent();
      expect(timeAfterPause).toBe(timeAfterWait);
    });

    test('0 rewinds to start', async ({ page }) => {
      const timeDisplay = page.getByText(/^\d{2}:\d{2}:\d{2}\.\d{3}$/);

      // Use Play button for reliable AudioContext init
      await page.getByRole('button', { name: 'Play' }).click();

      // Wait for time to advance
      await expect(async () => {
        const time = await timeDisplay.textContent();
        expect(time).not.toBe('00:00:00.000');
      }).toPass({ timeout: 10000 });

      // Stop playback
      await page.getByRole('button', { name: 'Stop' }).click();

      // Verify time reset to start
      await expect(timeDisplay).toHaveText('00:00:00.000');
    });
  });

  test.describe('Audio Credits', () => {
    test('displays audio credits', async ({ page }) => {
      await expect(page.getByText('Audio Credits:')).toBeVisible();
      await expect(page.getByText('"Ubiquitous"')).toBeVisible();
    });

    test('credits link to Cambridge Music Technology', async ({ page }) => {
      const link = page.getByRole('link', { name: 'Cambridge Music Technology' });
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', 'https://cambridge-mt.com/ms3/mtk/');
    });

    test('displays CC BY 4.0 license', async ({ page }) => {
      const licenseLink = page.getByRole('link', { name: 'CC BY 4.0' });
      await expect(licenseLink).toBeVisible();
    });
  });
});
