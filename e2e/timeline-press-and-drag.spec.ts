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
  ruler(page: Page): Locator;
  view(page: Page): Promise<View>;
  snapToSeconds(page: Page): Promise<void>;
  /** A page with reorder grips, and its grips. */
  openGrips(page: Page): Promise<Locator>;
  /** A page with annotations, and the end edge of its last one. */
  openEdge(page: Page): Promise<Locator>;
}

const REACT: Editor = {
  async open(page) {
    await page.goto(`${test.info().project.use.baseURL}/examples/multi-clip`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
  },
  row: (page, index) => page.locator('[data-track-row]').nth(index),
  clip: (page, row) =>
    page.locator('[data-track-row]').nth(row).locator('[data-clip-container]').first(),
  ruler: (page) => page.locator('[data-ruler]'),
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
  async openGrips(page) {
    await page.goto(`${test.info().project.use.baseURL}/examples/stem-tracks`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
    return page.getByRole('button', { name: /^Drag to reorder track/ });
  },
  async openEdge(page) {
    await page.goto(`${test.info().project.use.baseURL}/examples/annotations`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
    return page.locator('[data-edge="end"]').last();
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
  ruler: (page) => page.locator('daw-editor .ruler-viewport'),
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
  async openGrips(page) {
    await openDawcore(page, 'multiclip.html');
    return page.locator('daw-editor daw-track-grip');
  },
  async openEdge(page) {
    await openDawcore(page, 'annotations.html');
    return page.locator('daw-editor .annotation-boundary[data-edge="end"]').last();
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
      // Second 4 is at 187.5 px, and React's cursor is read where it is drawn: on a whole pixel.
      const offSecond4 = async () => Math.abs((await editor.view(page)).cursor - 4 * PX_PER_SECOND);
      await press(page, row, 200);
      await expect.poll(offSecond4).toBeLessThanOrEqual(0.5);
      await page.mouse.up();
      await expect.poll(offSecond4).toBeLessThanOrEqual(0.5);

      await press(page, row, 200, 130);
      await page.mouse.up();
      await expect.poll(async () => (await editor.view(page)).range).not.toBeNull();
      const { range } = await editor.view(page);
      expect(range![0]).toBeCloseTo(4 * PX_PER_SECOND, 0);
      expect(range![1]).toBeCloseTo(7 * PX_PER_SECOND, 0);
    });

    test('a press on the ruler seeks and selects as one below it, on no track (#1257)', async ({
      page,
    }) => {
      await editor.open(page);
      await press(page, editor.row(page, 1), 100);
      await page.mouse.up();
      await expect.poll(async () => (await editor.view(page)).selectedRow).toBe(1);

      const strip = await boxOf(editor.ruler(page));
      const y = strip.y + strip.height / 2;
      const row = await boxOf(editor.row(page, 0));
      await page.mouse.click(row.x + 300, y);
      await expect.poll(async () => (await editor.view(page)).cursor).toBeCloseTo(300, 0);

      await page.mouse.move(row.x + 200, y);
      await page.mouse.down();
      // The pointer may leave the ruler.
      await page.mouse.move(row.x + 260, y + 80, { steps: 10 });
      await page.mouse.up();
      await expect
        .poll(() => editor.view(page))
        .toMatchObject({ range: [200, 260], selectedRow: 1 });

      await page.mouse.click(row.x + 400, y, { button: 'right' });
      expect(await editor.view(page)).toMatchObject({ range: [200, 260], selectedRow: 1 });
    });

    test('a right button pressed and released during it changes nothing (#1257)', async ({
      page,
    }) => {
      await editor.open(page);
      const row = editor.row(page, 1);
      const box = await boxOf(row);
      await press(page, row, 100, 60);
      await page.mouse.down({ button: 'right' });
      await page.mouse.up({ button: 'right' });
      // Also outside the timeline.
      await page.mouse.move(box.x + 200, box.y + ON_WAVEFORM, { steps: 5 });
      await page.mouse.move(box.x + 200, 5, { steps: 10 });
      await page.mouse.move(box.x + 220, 5, { steps: 5 });
      await page.mouse.up();
      await expect
        .poll(() => editor.view(page))
        .toMatchObject({ range: [100, 220], selectedRow: 1 });

      const clip = editor.clip(page, 1);
      const before = await leftOf(clip);
      const at = await boxOf(clip);
      await page.mouse.move(at.x + 60, at.y + 8);
      await page.mouse.down();
      await page.mouse.move(at.x + 90, at.y + 8, { steps: 5 });
      await page.mouse.down({ button: 'right' });
      await page.mouse.up({ button: 'right' });
      await page.mouse.move(at.x + 120, at.y + 8, { steps: 5 });
      await page.mouse.up();
      await expect.poll(() => leftOf(clip)).toBe(before + 60);
    });

    test('its own button released while the right one is held ends it there (#1257)', async ({
      page,
    }) => {
      await editor.open(page);
      const row = editor.row(page, 1);
      const box = await boxOf(row);
      await press(page, row, 100, 60);
      await page.mouse.down({ button: 'right' });
      await page.mouse.up();
      await expect
        .poll(() => editor.view(page))
        .toMatchObject({ range: [100, 160], selectedRow: 1 });
      await page.mouse.move(box.x + 300, box.y + ON_WAVEFORM, { steps: 5 });
      await page.mouse.up({ button: 'right' });
      expect(await editor.view(page)).toMatchObject({ range: [100, 160], selectedRow: 1 });
    });

    for (const part of ['header', 'left', 'right', 'edge'] as const) {
      const what = {
        header: 'a clip',
        left: "a clip's start",
        right: "a clip's end",
        edge: "an annotation's edge",
      }[part];
      test(`${what} is dropped where its own button is released, the right one held (#1257)`, async ({
        page,
      }) => {
        let handle: Locator;
        let moved: Locator;
        if (part === 'edge') {
          handle = await editor.openEdge(page);
          moved = handle.locator('..');
        } else {
          await editor.open(page);
          moved = editor.clip(page, 1);
          handle = moved.locator(`[data-boundary-edge="${part}"]`);
        }
        const place = () =>
          moved.evaluate((el) => {
            const { left, width } = getComputedStyle(el);
            return [Math.round(parseFloat(left)), Math.round(parseFloat(width))];
          });
        // Inwards, where nothing stops it.
        const dx = part === 'right' || part === 'edge' ? -30 : 30;
        const after = ([left, width]: number[], by: number) =>
          part === 'header'
            ? [left + by, width]
            : part === 'left'
              ? [left + by, width - by]
              : [left, width + by];
        const grab = async () => {
          const box = await boxOf(part === 'header' ? moved : handle);
          const at =
            part === 'header'
              ? [box.x + 60, box.y + 8]
              : [box.x + box.width / 2, box.y + box.height / 2];
          await page.mouse.move(at[0], at[1]);
          await page.mouse.down();
          await page.mouse.move(at[0] + dx, at[1], { steps: 10 });
          return at;
        };

        const before = await place();
        const [x, y] = await grab();
        await page.mouse.down({ button: 'right' });
        await page.mouse.up();
        await expect.poll(place).toEqual(after(before, dx));
        await page.mouse.move(x + dx * 2, y, { steps: 5 });
        await page.mouse.up({ button: 'right' });
        await page.waitForTimeout(100);
        expect(await place()).toEqual(after(before, dx));

        // The next drag is an ordinary one.
        await grab();
        await page.mouse.up();
        await expect.poll(place).toEqual(after(before, dx * 2));
        await page.mouse.move(x, y, { steps: 5 });
        expect(await place()).toEqual(after(before, dx * 2));
      });
    }

    test("a track is dropped where its grip's own button is released, the right one held (#1257)", async ({
      page,
    }) => {
      const grips = await editor.openGrips(page);
      const grip = grips.nth(1);
      const top = async () =>
        (await grip.boundingBox())!.y - (await grips.first().boundingBox())!.y;
      await boxOf(grip);
      const before = await top();
      const drag = async () => {
        // Read each time: the page scrolls by itself under a drag near its edge.
        const box = await boxOf(grip);
        const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y + 20, { steps: 10 });
        await expect.poll(top).toBeGreaterThan(before + 15);
        return [x, y];
      };
      const [x, y] = await drag();
      await page.mouse.down({ button: 'right' });
      await page.mouse.up();
      // Less than half a row down: back in its place.
      await expect.poll(top).toBeCloseTo(before, 1);
      await page.mouse.move(x, y + 50, { steps: 5 });
      await page.waitForTimeout(100);
      expect(await top()).toBeCloseTo(before, 1);
      await page.mouse.up({ button: 'right' });

      await drag();
      await page.mouse.up();
      await expect.poll(top).toBeCloseTo(before, 1);
    });

    test('a left press while the right button is held is none (#1257)', async ({ page }) => {
      await editor.open(page);
      const row = editor.row(page, 1);
      const box = await boxOf(row);
      await page.mouse.move(box.x + 100, box.y + ON_WAVEFORM);
      await page.mouse.down({ button: 'right' });
      await page.mouse.down();
      await page.mouse.move(box.x + 200, box.y + ON_WAVEFORM, { steps: 10 });
      await page.mouse.up();
      await page.mouse.up({ button: 'right' });
      await page.waitForTimeout(100);
      expect(await editor.view(page)).toMatchObject({ cursor: 0, range: null });
    });

    test('a track moves once its grip is dragged past the threshold (#1264)', async ({ page }) => {
      const grips = await editor.openGrips(page);
      const grip = grips.nth(1);
      const box = await boxOf(grip);
      /** How far below the first track's grip. */
      const top = async () =>
        (await grip.boundingBox())!.y - (await grips.first().boundingBox())!.y;
      const before = await top();
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + DRAG_THRESHOLD, { steps: DRAG_THRESHOLD });
      await page.waitForTimeout(100);
      expect(await top()).toBeCloseTo(before, 1);
      await page.mouse.move(x, y + 20, { steps: 10 });
      await expect.poll(top).toBeGreaterThan(before + 15);
      await page.keyboard.press('Escape');
      await expect.poll(top).toBeCloseTo(before, 1);
      await page.mouse.up();
    });
  });
}

test.describe('a press on the ruler of the React editor (#1257)', { tag: '@react' }, () => {
  test('under MediaElementProvider it seeks too', { tag: '@media-element' }, async ({ page }) => {
    await page.goto(`${test.info().project.use.baseURL}/examples/media-element`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
    const strip = page.locator('[data-ruler]').first();
    const box = await boxOf(strip);
    await page.mouse.click(box.x + 200, box.y + box.height / 2);
    // 200 px at 512 samples per pixel; the page has a view for each of its players.
    await expect(page.getByText('00:00:02.133')).toBeVisible();
  });

  test("with a loop region drawn there it is the loop region's", async ({ page }) => {
    await REACT.open(page);
    const strip = await boxOf(REACT.ruler(page));
    const y = strip.y + strip.height / 2;
    await page.mouse.click(strip.x + 100, y);
    await expect.poll(async () => (await REACT.view(page)).cursor).toBeCloseTo(100, 0);

    await page.getByRole('button', { name: 'Loop', exact: true }).click();
    await expect(page.locator('[data-timescale-loop-creator]')).toBeVisible();
    await page.mouse.move(strip.x + 300, y);
    await page.mouse.down();
    await page.mouse.move(strip.x + 400, y, { steps: 10 });
    await page.mouse.up();
    const region = page.locator('[data-loop-region-timescale]');
    await expect
      .poll(() => region.evaluate((el: HTMLElement) => parseFloat(el.style.left)))
      .toBeCloseTo(300, 0);
    // No seek and no selection.
    const view = await REACT.view(page);
    expect(view.range).toBeNull();
    expect(view.cursor).toBeCloseTo(100, 0);

    // A click beside the region clears it, and does not seek either.
    await page.mouse.click(strip.x + 200, y);
    await expect(region).toHaveCount(0);
    expect((await REACT.view(page)).cursor).toBeCloseTo(100, 0);
  });
});

/**
 * A finger that presses at a point, stays there for `hold` ms, and moves by
 * (`dx`, `dy`). Chromium's emulated touch, which scrolls as a finger does.
 * The hold is counted by the page, from its own `pointerdown`: on a busy
 * machine the page takes the press later than the test sends it.
 */
async function swipe(
  page: Page,
  x: number,
  y: number,
  { dx = 0, dy = 0, hold = 0 }: { dx?: number; dy?: number; hold?: number }
) {
  const session = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
  const step = (i: number) => touch('touchMove', { x: x + (dx * i) / 12, y: y + (dy * i) / 12 });
  if (hold > 0) {
    await page.evaluate((ms) => {
      const state = window as unknown as { hasHeld: boolean };
      state.hasHeld = false;
      const start = () => setTimeout(() => (state.hasHeld = true), ms);
      window.addEventListener('pointerdown', start, { capture: true, once: true });
    }, hold);
    await touch('touchStart', { x, y });
    await page.waitForFunction(() => (window as unknown as { hasHeld: boolean }).hasHeld);
    await step(1);
  } else {
    // At once, so that the page takes no hold for one.
    await Promise.all([touch('touchStart', { x, y }), step(1), step(2), step(3)]);
  }
  for (let i = hold > 0 ? 2 : 4; i <= 12; i++) {
    await step(i);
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
    await swipe(page, box.x + 60, box.y + 8, { dx: 60 });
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
    await swipe(page, at.x + at.width / 2, at.y + at.height / 2, { dx: -60 });
    await expect.poll(widthOf).toBeLessThan(before - 40);
  });
});

/** Longer than core's TOUCH_HOLD_DELAY. */
const HOLD = 400;

interface TouchEditor {
  open(page: Page): Promise<void>;
  openAnnotations(page: Page): Promise<void>;
  view: Editor['view'];
  scroller: string;
  row: string;
  clip: string;
  handle: string;
  edge: string;
}

const switchOn = (page: Page) =>
  page.evaluate(async () => {
    const editor = document.querySelector('daw-editor') as EditorProbe & {
      updateComplete: Promise<boolean>;
    };
    editor.setAttribute('touch-optimized', '');
    await editor.updateComplete;
  });

const TOUCH_REACT: TouchEditor = {
  async open(page) {
    await page.goto(`${test.info().project.use.baseURL}/examples/mobile-multi-clip`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
  },
  async openAnnotations(page) {
    await page.goto(`${test.info().project.use.baseURL}/examples/mobile-annotations`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
  },
  view: REACT.view,
  scroller: '[data-scroll-container]',
  row: '[data-track-row]',
  clip: '[data-clip-container]',
  handle: '[data-boundary-edge="right"]',
  edge: '[data-edge="end"]',
};

const TOUCH_DAW_EDITOR: TouchEditor = {
  async open(page) {
    await openDawcore(page, 'multiclip.html');
    await switchOn(page);
  },
  async openAnnotations(page) {
    await openDawcore(page, 'annotations.html');
    await switchOn(page);
  },
  view: DAW_EDITOR.view,
  scroller: 'daw-editor .scroll-area',
  row: 'daw-editor .track-row',
  clip: 'daw-editor .clip-container',
  handle: 'daw-editor .clip-boundary[data-boundary-edge="right"]',
  edge: 'daw-editor .annotation-boundary[data-edge="end"]',
};

for (const [name, tag, editor] of [
  ['React, touchOptimized', '@react', TOUCH_REACT],
  ['<daw-editor touch-optimized>', '@webcomponents', TOUCH_DAW_EDITOR],
] as const) {
  test.describe(`a finger holds before it drags: ${name} (#1264)`, { tag }, () => {
    test.use({ hasTouch: true, viewport: { width: 420, height: 500 } });

    const scrollLeft = (page: Page) =>
      page.locator(editor.scroller).evaluate((el) => Math.round(el.scrollLeft));
    /** A point on the header of `clip`, in the part of the timeline on screen. */
    const onHeader = async (page: Page, clip: Locator): Promise<[number, number]> => {
      const box = await boxOf(clip);
      const area = (await page.locator(editor.scroller).boundingBox())!;
      return [Math.max(box.x, area.x) + 30, box.y + 8];
    };
    /**
     * The middle of the header of `clip`, brought to the middle of the screen: a clip that
     * is moved near an edge also moves with the scroll (#1427).
     */
    const onHeaderAwayFromEdges = async (clip: Locator): Promise<[number, number]> => {
      await clip.evaluate((el) =>
        el.scrollIntoView({ inline: 'center', block: 'center', behavior: 'instant' })
      );
      const box = await boxOf(clip);
      return [box.x + box.width / 2, box.y + 8];
    };
    const width = (locator: Locator) =>
      locator.evaluate((el) => parseFloat(getComputedStyle(el).width));

    test('a swipe that starts on a clip header scrolls the timeline and the page', async ({
      page,
    }) => {
      await editor.open(page);
      const clip = page.locator(editor.clip).first();
      const before = await leftOf(clip);
      const [x, y] = await onHeader(page, clip);
      await swipe(page, x + 130, y, { dx: -120 });
      await expect.poll(() => scrollLeft(page)).toBeGreaterThan(50);

      const top = await page.evaluate(() => window.scrollY);
      // Down when the page is scrolled already, else up.
      await swipe(page, ...(await onHeader(page, clip)), { dy: top > 150 ? 120 : -120 });
      await expect
        .poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - top))
        .toBeGreaterThan(50);
      expect(await leftOf(clip)).toBe(before);
    });

    test('a second finger while the first is down: no seek (#1257)', async ({ page }) => {
      await editor.open(page);
      const box = await boxOf(page.locator(editor.row).first());
      const area = (await page.locator(editor.scroller).boundingBox())!;
      const [x, y] = [Math.max(box.x, area.x) + 60, box.y + ON_WAVEFORM];
      const cursor = () => editor.view(page).then((view) => view.cursor);
      const session = await page.context().newCDPSession(page);
      const touch = (type: 'touchStart' | 'touchEnd', ...touchPoints: { x: number; y: number }[]) =>
        session.send('Input.dispatchTouchEvent', { type, touchPoints });
      await touch('touchStart', { x, y });
      await touch('touchStart', { x, y }, { x: x + 80, y });
      await touch('touchEnd', { x, y });
      await touch('touchEnd');
      await page.waitForTimeout(400);
      expect(await cursor()).toBe(0);

      await touch('touchStart', { x, y });
      await touch('touchEnd');
      await expect.poll(cursor).toBeGreaterThan(40);
    });

    test('a held clip moves, and nothing scrolls', async ({ page }) => {
      await editor.open(page);
      const clip = page.locator(editor.clip).last();
      const at = await onHeader(page, clip);
      const before = await leftOf(clip);
      const scrolled = await scrollLeft(page);
      await swipe(page, ...at, { dx: 60, dy: 40, hold: HOLD });
      await expect.poll(() => leftOf(clip)).toBeGreaterThan(before + 50);
      expect(await scrollLeft(page)).toBe(scrolled);
    });

    test('a clip that is held and lifted moves neither itself nor the cursor (#1257)', async ({
      page,
    }) => {
      await editor.open(page);
      const clip = page.locator(editor.clip).first();
      const [x, y] = await onHeader(page, clip);
      const before = await leftOf(clip);
      const session = await page.context().newCDPSession(page);
      // Up to the browser's own long press, which sends no mouse press after it.
      for (const hold of [270, 300, 330, 270, 300, 330]) {
        await session.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x, y }],
        });
        await page.waitForTimeout(hold);
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await page.waitForTimeout(100);
      }
      expect((await editor.view(page)).cursor).toBe(0);
      expect(await leftOf(clip)).toBe(before);
      // The next tap on the timeline is one (clear of the trim handle, which
      // Chromium gives a tap close to it).
      await page.touchscreen.tap(x + 60, y + ON_WAVEFORM - 8);
      await expect.poll(async () => (await editor.view(page)).cursor).toBeGreaterThan(20);
    });

    for (const part of ['clip', 'handle', 'edge'] as const) {
      const what = { clip: 'a clip', handle: 'a trim handle', edge: "an annotation's edge" }[part];
      test(`${what} that is held moves with the finger past the drag threshold only (#1264)`, async ({
        page,
      }) => {
        await (part === 'edge' ? editor.openAnnotations(page) : editor.open(page));
        const target = page.locator(editor[part]).last();
        const moved = part === 'clip' ? target : target.locator('..');
        const place = () =>
          (part === 'handle' ? page.locator(editor.clip).last() : moved).evaluate((el) => {
            const { left, width } = getComputedStyle(el);
            return [Math.round(parseFloat(left)), Math.round(parseFloat(width))];
          });
        const point = async () => {
          if (part === 'clip') return onHeaderAwayFromEdges(target);
          const box = await boxOf(target);
          return [box.x + box.width / 2, box.y + box.height / 2] as const;
        };
        const session = await page.context().newCDPSession(page);
        const touch = (
          type: 'touchStart' | 'touchMove' | 'touchEnd',
          ...touchPoints: { x: number; y: number }[]
        ) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
        /** Holds, moves to each of `path` (px from the press) and lifts. */
        const holdAndMove = async (...path: number[]) => {
          const [x, y] = await point();
          await touch('touchStart', { x, y });
          await page.waitForTimeout(HOLD);
          for (const dx of path) {
            await touch('touchMove', { x: x + dx, y });
            await page.waitForTimeout(30);
          }
          await touch('touchEnd');
          await page.waitForTimeout(100);
        };

        const [left, width] = await place();
        if (part === 'clip') await point();
        const scrolled = await scrollLeft(page);
        await holdAndMove(-1, -DRAG_THRESHOLD, 1, -DRAG_THRESHOLD);
        expect(await place()).toEqual([left, width]);
        // Past it, the item is where the finger is, counted from the press.
        const dx = -DRAG_THRESHOLD - 1;
        await holdAndMove(-2, dx);
        await expect.poll(place).toEqual(part === 'clip' ? [left + dx, width] : [left, width + dx]);
        if (part === 'clip') expect(await scrollLeft(page)).toBe(scrolled);
      });
    }

    test('a trim handle is 24 px wide; it trims after the hold only', async ({ page }) => {
      await editor.open(page);
      const clip = page.locator(editor.clip).first();
      const handle = page.locator(editor.handle).first();
      const at = await boxOf(handle);
      expect(at.width).toBe(24);
      const before = await width(clip);
      const middle = () => boxOf(handle).then((b) => [b.x + 12, b.y + b.height / 2] as const);
      await swipe(page, ...(await middle()), { dx: -60 });
      expect(await width(clip)).toBe(before);
      await swipe(page, ...(await middle()), { dx: -60, hold: HOLD });
      await expect.poll(() => width(clip)).toBeLessThan(before - 40);
    });

    test(
      "an annotation's edge is dragged after the hold only",
      { tag: '@annotations' },
      async ({ page }) => {
        await editor.openAnnotations(page);
        const edge = page.locator(editor.edge).last();
        await expect(edge).toHaveCSS('touch-action', 'manipulation');
        const box = edge.locator('..');
        const before = await width(box);
        const middle = () =>
          boxOf(edge).then((b) => [b.x + b.width / 2, b.y + b.height / 2] as const);
        await swipe(page, ...(await middle()), { dx: -40 });
        expect(await width(box)).toBe(before);
        await swipe(page, ...(await middle()), { dx: -40, hold: HOLD });
        await expect.poll(() => width(box)).toBeLessThan(before - 20);
      }
    );
  });
}
