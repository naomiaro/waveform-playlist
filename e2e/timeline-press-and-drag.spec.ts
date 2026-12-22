/**
 * A press on the timeline and the start of a drag do the same in the React
 * editor and in <daw-editor> (#1257, #1264, #1287): every case runs on both,
 * with the same expectations. Unit tests cover the rules one by one.
 *
 * React: /examples/multi-clip and /examples/beats-and-bars. <daw-editor>: the
 * dawcore-native Vite example (`multiclip.html`, `annotations.html`; started
 * by `playwright.config.ts`, port 5273 by default). 1024 samples per pixel at
 * 48 kHz in all of them.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';

const DAWCORE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const PX_PER_SECOND = 48000 / 1024;
/** Core's DRAG_THRESHOLD: a drag starts past it. */
const DRAG_THRESHOLD = 3;
/** In a row: on the waveform, clear of the clip headers at the top. */
const ON_WAVEFORM = 70;

interface EditorProbe extends HTMLElement {
  canPlay: boolean;
  currentTime: number;
  effectiveSampleRate: number;
  samplesPerPixel: number;
  snapTo: string;
  arrangement: { sources: { getSnapshot(): { isLoading: boolean } } };
}

interface View {
  /** Where the cursor is, in px from the timeline's start. */
  cursor: number;
  /** The drawn range in px, or null. */
  range: [number, number] | null;
  /** The index of the selected track's row, -1 for none. */
  selectedRow: number;
}

interface Editor {
  open(page: Page): Promise<void>;
  row(page: Page, index: number): Locator;
  clip(page: Page, row: number): Locator;
  view(page: Page): Promise<View>;
  snapToSeconds(page: Page): Promise<void>;
}

const REACT: Editor = {
  async open(page) {
    await page.goto(`${test.info().project.use.baseURL}/examples/multi-clip`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
  },
  row: (page, index) => page.locator('[data-track-row]').nth(index),
  clip: (page, row) =>
    page.locator('[data-track-row]').nth(row).locator('[data-clip-container]').first(),
  view: (page) =>
    page.evaluate(() => {
      const selection = document.querySelector<HTMLElement>('[data-selection]');
      const left = parseFloat(selection?.style.left ?? '0');
      const playhead = document.querySelector('[data-playhead]');
      return {
        // The range is drawn in place of the cursor, which is at its start.
        cursor: playhead ? new DOMMatrix(getComputedStyle(playhead).transform).m41 : left,
        range: selection
          ? ([left, left + parseFloat(selection.style.width)] as [number, number])
          : null,
        selectedRow: [...document.querySelectorAll<HTMLElement>('[data-track-row]')].findIndex(
          (row) => row.dataset.selected === 'true'
        ),
      };
    }),
  async snapToSeconds(page) {
    await page.goto(`${test.info().project.use.baseURL}/examples/beats-and-bars`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
    await page.getByRole('combobox', { name: 'Snap' }).selectOption('second');
  },
};

async function openDawcore(page: Page, file: string) {
  await page.goto(`${DAWCORE}/${file}`);
  await page.waitForFunction(
    () => {
      const editor = document.querySelector('daw-editor') as EditorProbe | null;
      return (
        editor?.canPlay === true &&
        !editor.arrangement.sources.getSnapshot().isLoading &&
        editor.shadowRoot!.querySelector('.clip-container') !== null
      );
    },
    undefined,
    { timeout: 30000 }
  );
}

const DAW_EDITOR: Editor = {
  open: (page) => openDawcore(page, 'multiclip.html'),
  row: (page, index) => page.locator('daw-editor .track-row').nth(index),
  clip: (page, row) =>
    page.locator('daw-editor .track-row').nth(row).locator('.clip-container').first(),
  view: (page) =>
    page.evaluate(() => {
      const editor = document.querySelector('daw-editor') as EditorProbe;
      const selection = editor.shadowRoot!.querySelector('daw-selection') as unknown as {
        startPx: number;
        endPx: number;
      } | null;
      return {
        cursor: (editor.currentTime * editor.effectiveSampleRate) / editor.samplesPerPixel,
        range:
          selection && selection.endPx > selection.startPx
            ? ([selection.startPx, selection.endPx] as [number, number])
            : null,
        selectedRow: [...editor.shadowRoot!.querySelectorAll('.track-row')].findIndex((row) =>
          row.classList.contains('selected')
        ),
      };
    }),
  async snapToSeconds(page) {
    await openDawcore(page, 'multiclip.html');
    await page.evaluate(() => {
      (document.querySelector('daw-editor') as EditorProbe).snapTo = 'second';
    });
  },
};

async function boxOf(locator: Locator) {
  await expect(locator).toBeVisible();
  await locator.scrollIntoViewIfNeeded();
  let box: { x: number; y: number; width: number; height: number } | null = null;
  await expect(async () => {
    box = await locator.boundingBox();
    expect(box).toBeTruthy();
  }).toPass({ timeout: 5000 });
  return box!;
}

/** Press on the waveform of a row, `x` px into the timeline, and move by `dx`, a pixel at a time. */
async function press(page: Page, row: Locator, x: number, dx = 0) {
  const box = await boxOf(row);
  await page.mouse.move(box.x + x, box.y + ON_WAVEFORM);
  await page.mouse.down();
  await page.mouse.move(box.x + x + dx, box.y + ON_WAVEFORM, { steps: Math.max(1, Math.abs(dx)) });
}

const leftOf = (clip: Locator) => clip.evaluate((el) => parseFloat(getComputedStyle(el).left));

for (const [name, tag, editor] of [
  ['React', '@react', REACT],
  ['<daw-editor>', '@webcomponents', DAW_EDITOR],
] as const) {
  test.describe(`a press on the timeline: ${name}`, { tag }, () => {
    test('at rest it shows the cursor and clears the range; the release selects the track (#1257)', async ({
      page,
    }) => {
      await editor.open(page);
      await press(page, editor.row(page, 1), 100, 60);
      await page.mouse.up();
      await expect
        .poll(() => editor.view(page))
        .toMatchObject({ range: [100, 160], selectedRow: 1 });

      await press(page, editor.row(page, 2), 300);
      await expect.poll(async () => (await editor.view(page)).range).toBeNull();
      const held = await editor.view(page);
      expect(held.cursor).toBeCloseTo(300, 0);
      expect(held.selectedRow).toBe(1);

      await page.mouse.up();
      await expect.poll(async () => (await editor.view(page)).selectedRow).toBe(2);
      expect((await editor.view(page)).cursor).toBeCloseTo(300, 0);
    });

    test('one that ends without a release changes nothing, the track included (#1257)', async ({
      page,
    }) => {
      await editor.open(page);
      await press(page, editor.row(page, 1), 100, 60);
      await page.mouse.up();
      await expect.poll(async () => (await editor.view(page)).selectedRow).toBe(1);

      await press(page, editor.row(page, 2), 300);
      await expect.poll(async () => (await editor.view(page)).range).toBeNull();
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      await expect
        .poll(() => editor.view(page))
        .toMatchObject({ range: [100, 160], selectedRow: 1 });
      await page.mouse.up();
      expect(await editor.view(page)).toMatchObject({ range: [100, 160], selectedRow: 1 });
    });

    test('a clip moves once the pointer is past the threshold, and its track is selected (#1264)', async ({
      page,
    }) => {
      await editor.open(page);
      const clip = editor.clip(page, 1);
      const before = await leftOf(clip);
      const dragHeader = async (dx: number, dy = 0) => {
        const box = await boxOf(clip);
        await page.mouse.move(box.x + 60, box.y + 8);
        await page.mouse.down();
        await page.mouse.move(box.x + 60, box.y + 8 + dy, { steps: 5 });
        await page.mouse.move(box.x + 60 + dx, box.y + 8 + dy, { steps: dx });
        await page.mouse.up();
      };

      await dragHeader(DRAG_THRESHOLD);
      // The way up or down does not count for a drag along the timeline.
      await dragHeader(1, 10);
      await dragHeader(DRAG_THRESHOLD + 1);
      // The first two presses moved nothing: the clip is one drag further.
      await expect.poll(() => leftOf(clip)).toBe(before + DRAG_THRESHOLD + 1);
      expect((await editor.view(page)).selectedRow).toBe(1);
    });

    test('a click and a selection land on the snap grid (#1287)', async ({ page }) => {
      await editor.snapToSeconds(page);
      const row = editor.row(page, 0);
      // 200 px are 4.27 s, 330 px 7.04 s.
      await press(page, row, 200);
      await expect
        .poll(async () => (await editor.view(page)).cursor)
        .toBeCloseTo(4 * PX_PER_SECOND, 0);
      await page.mouse.up();
      await expect
        .poll(async () => (await editor.view(page)).cursor)
        .toBeCloseTo(4 * PX_PER_SECOND, 0);

      await press(page, row, 200, 130);
      await page.mouse.up();
      await expect.poll(async () => (await editor.view(page)).range).not.toBeNull();
      const { range } = await editor.view(page);
      expect(range![0]).toBeCloseTo(4 * PX_PER_SECOND, 0);
      expect(range![1]).toBeCloseTo(7 * PX_PER_SECOND, 0);
    });
  });
}

/** A finger that presses at a point and moves `dx` px along the timeline. */
async function swipe(page: Page, x: number, y: number, dx: number) {
  const session = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: at === undefined ? [] : [{ x: at, y }],
    });
  await touch('touchStart', x);
  for (let i = 1; i <= 12; i++) {
    await touch('touchMove', x + (dx * i) / 12);
    await page.waitForTimeout(16);
  }
  await touch('touchEnd');
}

test.describe('a finger in <daw-editor> (#1264)', { tag: '@webcomponents' }, () => {
  test.use({ hasTouch: true });

  test('moves a clip by its header, as in the React editor', async ({ page }) => {
    await DAW_EDITOR.open(page);
    const clip = DAW_EDITOR.clip(page, 1);
    const before = await leftOf(clip);
    const box = await boxOf(clip);
    await swipe(page, box.x + 60, box.y + 8, 60);
    await expect.poll(() => leftOf(clip)).toBe(before + 60);
  });

  test("drags an annotation's edge", { tag: '@annotations' }, async ({ page }) => {
    await openDawcore(page, 'annotations.html');
    // The last annotation, 20 to 28 s: nothing after it stops its end.
    const box = page.locator('daw-editor .annotation-box').last();
    const widthOf = () => box.evaluate((el) => parseFloat(getComputedStyle(el).width));
    const before = await widthOf();
    const edge = page.locator('daw-editor .annotation-boundary[data-edge="end"]').last();
    const at = await boxOf(edge);
    await swipe(page, at.x + at.width / 2, at.y + at.height / 2, -60);
    await expect.poll(widthOf).toBeLessThan(before - 40);
  });
});
