/**
 * dawcore: the preview of a track reorder drag (#615). It shows every row and
 * lane where the drop puts it, for rows of different heights, and it follows
 * the page while the pointer is held still: a scroll moves the rows under it.
 * The dragged row itself is under the pointer.
 *
 * The heights come from the channel counts: the page's audio files are
 * answered with WAV files made here. Runs against the dawcore-native Vite
 * example (see dawcore-spectrogram.spec.ts), basic.html.
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
/** The tracks of basic.html, with the channels each gets: 100 px a channel. */
const CHANNELS = { Kick: 1, Claps: 3, HiHat: 2, Bass: 1, Synth: 2 } as const;
const FILES = ['03_Kick', '05_Claps', '06_HiHat', '07_Bass1', '09_Synth1'];
const NAMES = Object.keys(CHANNELS);
/** Longer than the rows' 150 ms slide. */
const SLIDE_MS = 250;

/** One second of 16-bit silence. */
function silentWav(channels: number, rate = 48000): Buffer {
  const header = Buffer.alloc(44);
  const bytes = rate * channels * 2;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + bytes, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(bytes, 40);
  return Buffer.concat([header, Buffer.alloc(bytes)]);
}

interface Editor extends HTMLElement {
  tracks: Array<{ trackId: string; name: string }>;
  arrangement: { sources: { getSnapshot(): { isLoading: boolean } } } | null;
}

/** Each track's row and lane: the viewport y of its top. */
const places = (page: Page) =>
  page.evaluate(() => {
    const editor = document.querySelector('daw-editor') as unknown as Editor;
    const top = (selector: string, id: string) =>
      editor
        .shadowRoot!.querySelector(`${selector}[data-track-id="${id}"]`)!
        .getBoundingClientRect().top;
    return Object.fromEntries(
      editor.tracks.map(({ trackId, name }) => [
        name,
        { row: top('.controls-row', trackId), lane: top('.track-row', trackId) },
      ])
    );
  });

const order = (page: Page) =>
  page.evaluate(() =>
    (document.querySelector('daw-editor') as unknown as Editor).tracks.map((t) => t.name)
  );

/** Presses the middle of `name`'s grip; the pointer's place. */
async function press(page: Page, name: string) {
  const grip = page.locator('daw-editor .controls-row').nth(NAMES.indexOf(name));
  const box = (await grip.locator('daw-track-grip').boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  return at;
}

/** Releases, and compares every row and lane with where the preview had it. */
async function expectDropWherePreviewed(page: Page, dragged: string, expected: string[]) {
  await page.waitForTimeout(SLIDE_MS);
  const preview = await places(page);
  await page.mouse.up();
  await expect.poll(() => order(page)).toEqual(expected);
  const dropped = await places(page);
  for (const name of NAMES) {
    expect(preview[name].lane, `lane of ${name}`).toBeCloseTo(dropped[name].lane, 1);
    expect(dropped[name].row, `row of ${name}`).toBeCloseTo(dropped[name].lane, 1);
    if (name !== dragged) {
      expect(preview[name].row, `row of ${name}`).toBeCloseTo(dropped[name].row, 1);
    }
  }
}

test.describe('dawcore: the preview of a track reorder (#615)', { tag: '@webcomponents' }, () => {
  test.beforeEach(async ({ page }) => {
    // Every row in view, with room to scroll.
    await page.setViewportSize({ width: 1200, height: 1100 });
    for (const [i, file] of FILES.entries()) {
      const body = silentWav(CHANNELS[NAMES[i] as keyof typeof CHANNELS]);
      await page.route(`**/${file}.opus`, (route) =>
        route.fulfill({ body, contentType: 'audio/wav' })
      );
    }
    await page.goto(`${BASE}/basic.html`);
    await page.evaluate(() => {
      const editor = document.querySelector('daw-editor') as unknown as Editor & {
        trackReordering: boolean;
      };
      editor.trackReordering = true;
      document.body.style.paddingBottom = '1000px';
    });
    await page.waitForFunction((count) => {
      const editor = document.querySelector('daw-editor') as unknown as Editor | null;
      return (
        editor?.tracks.length === count &&
        editor.arrangement?.sources.getSnapshot().isLoading === false &&
        editor.shadowRoot?.querySelectorAll('daw-track-grip, daw-track-controls').length === count
      );
    }, NAMES.length);
    const heights = await page
      .locator('daw-editor .controls-row')
      .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height));
    expect(heights).toEqual(Object.values(CHANNELS).map((channels) => channels * 100));
  });

  // The press is 12 px under the row's top; a row is passed at its middle.
  for (const { dragged, dy, expected } of [
    { dragged: 'Kick', dy: 300, expected: ['Claps', 'Kick', 'HiHat', 'Bass', 'Synth'] },
    { dragged: 'Claps', dy: 450, expected: ['Kick', 'HiHat', 'Claps', 'Bass', 'Synth'] },
    { dragged: 'Claps', dy: -100, expected: ['Claps', 'Kick', 'HiHat', 'Bass', 'Synth'] },
    { dragged: 'Bass', dy: -400, expected: ['Kick', 'Bass', 'Claps', 'HiHat', 'Synth'] },
    { dragged: 'Synth', dy: -700, expected: ['Synth', 'Kick', 'Claps', 'HiHat', 'Bass'] },
  ]) {
    test(`${dragged} moved ${dy} px: each row and lane is where the drop puts it`, async ({
      page,
    }) => {
      const at = await press(page, dragged);
      const before = await places(page);
      await page.mouse.move(at.x, at.y + dy, { steps: 8 });
      expect((await places(page))[dragged].row).toBeCloseTo(before[dragged].row + dy, 1);
      await expectDropWherePreviewed(page, dragged, expected);
    });
  }

  for (const scroller of ['page', 'editor'] as const) {
    test(`a scroll of the ${scroller} with the pointer held still: the row stays under it, the place follows`, async ({
      page,
    }) => {
      if (scroller === 'editor') {
        await page.evaluate(() => {
          (document.querySelector('daw-editor') as HTMLElement).style.height = '500px';
        });
      }
      const at = await press(page, 'Kick');
      const before = await places(page);
      await page.mouse.move(at.x, at.y + 60, { steps: 4 });
      expect(await order(page)).toEqual(NAMES);
      // The middle of Claps, 178 px below the pointer, goes 22 px above it.
      await page.mouse.wheel(0, 200);
      await expect
        .poll(async () => (await places(page)).HiHat.lane)
        .toBeCloseTo(before.HiHat.lane - 200, 1);
      expect((await places(page)).Kick.row).toBeCloseTo(before.Kick.row + 60, 1);
      await expectDropWherePreviewed(page, 'Kick', ['Claps', 'Kick', 'HiHat', 'Bass', 'Synth']);
    });
  }

  // Pointers and boxes are counted in pixels of the page, a shift in the editor's own.
  for (const css of ['zoom: 0.5', 'zoom: 1.5', 'transform: scale(0.5)']) {
    test(`under \`${css}\` the rows are where the drop puts them too`, async ({ page }) => {
      const scale = parseFloat(/[\d.]+/.exec(css)![0]);
      await page.setViewportSize({ width: 1200, height: 1600 });
      await page.evaluate((style) => {
        document.querySelector('daw-editor')!.parentElement!.style.cssText += `;${style}`;
      }, css);
      const at = await press(page, 'Kick');
      const before = await places(page);
      expect(before.HiHat.lane - before.Claps.lane).toBeCloseTo(300 * scale, 1);
      await page.mouse.move(at.x, at.y + 300 * scale, { steps: 8 });
      expect((await places(page)).Kick.row).toBeCloseTo(before.Kick.row + 300 * scale, 1);
      await expectDropWherePreviewed(page, 'Kick', ['Claps', 'Kick', 'HiHat', 'Bass', 'Synth']);
    });
  }

  test('a row that gets another height during the drag: the preview is laid out again', async ({
    page,
  }) => {
    const at = await press(page, 'Kick');
    await page.mouse.move(at.x, at.y + 300, { steps: 6 });
    await page.evaluate(() => {
      (document.querySelector('daw-editor') as unknown as { waveHeight: number }).waveHeight = 80;
    });
    // Kick 80, Claps 240, HiHat 160: the pointer, 312 px down, is short of 400, HiHat's middle.
    await expectDropWherePreviewed(page, 'Kick', ['Claps', 'Kick', 'HiHat', 'Bass', 'Synth']);
  });
});
