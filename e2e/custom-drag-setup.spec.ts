import { test, expect, type Locator, type Page } from '@playwright/test';

/**
 * /examples/custom-drag-setup (#690): clip editing with the app's own
 * DragDropProvider instead of ClipInteractionProvider. The clips learn what
 * they may do from `ClipInteractionOptions` alone; `Waveform` has no prop for
 * it. Two checkboxes on the page drive its `enabled` and `touchOptimized`.
 *
 * Layout: 1024 samples per pixel at 48 kHz is 46.875 px per second.
 *   Kick   0-6 s and 10-16 s   (clips 0 and 1)
 *   Claps  4-8 s and 12-16 s   (clips 2 and 3)
 *   Bass   2-14 s              (clip 4)
 */

const PX_PER_SECOND = 48000 / 1024;
const HANDLE = '[data-boundary-edge]';

const clip = (page: Page, index: number) => page.locator('[data-clip-container]').nth(index);

/** Left and width of a clip on the timeline, in px, from its inline style. */
async function geometry(locator: Locator) {
  return locator.evaluate((el) => {
    const style = window.getComputedStyle(el);
    return { left: parseFloat(style.left), width: parseFloat(style.width) };
  });
}

async function box(locator: Locator) {
  await expect(locator).toBeVisible();
  let result: { x: number; y: number; width: number; height: number } | null = null;
  await expect(async () => {
    result = await locator.boundingBox();
    expect(result).toBeTruthy();
  }).toPass({ timeout: 5000 });
  return result!;
}

/** Press at a point, move horizontally in small steps (dnd-kit samples per frame), release. */
async function dragBy(page: Page, x: number, y: number, dx: number) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  const steps = 12;
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(x + (dx * i) / steps, y);
    await page.waitForTimeout(20);
  }
  await page.mouse.up();
}

/** Drags a clip by its header: the strip at the top of the clip container. */
async function dragHeader(page: Page, index: number, dx: number) {
  const b = await box(clip(page, index));
  await dragBy(page, b.x + 40, b.y + 8, dx);
}

async function handleWidths(page: Page) {
  return page
    .locator(HANDLE)
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
}

const interactiveBox = (page: Page) =>
  page.getByRole('checkbox', { name: 'Clips can be dragged and trimmed' });
const touchBox = (page: Page) => page.getByRole('checkbox', { name: /Touch-optimized/ });

test.describe('Custom Drag Setup Example', { tag: '@react' }, () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/custom-drag-setup`);
    await page.waitForSelector('h1:has-text("Custom Drag Setup")', { timeout: 30000 });
    // Ready first: it fires once, when an engine is attached and no audio is
    // pending, so the five clips are loaded by then (#812). A placeholder clip
    // is a `[data-clip-container]` too: none may be left.
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
    await expect(page.locator('[data-clip-container]')).toHaveCount(5, { timeout: 30000 });
    await expect(page.locator('[data-clip-placeholder="true"]')).toHaveCount(0);
    // Two trim handles per clip once the clips are interactive.
    await expect(page.locator(HANDLE)).toHaveCount(10);
  });

  test('clips start where the page puts them, with 8px trim handles', async ({ page }) => {
    await expect(async () => {
      const second = await geometry(clip(page, 1));
      // Positions are whole pixels: within 1 px of the exact value.
      expect(Math.abs(second.left - 10 * PX_PER_SECOND)).toBeLessThanOrEqual(1);
      expect(Math.abs(second.width - 6 * PX_PER_SECOND)).toBeLessThanOrEqual(1);
      expect(new Set(await handleWidths(page))).toEqual(new Set([8]));
    }).toPass({ timeout: 5000 });
  });

  test('dragging a clip header moves the clip by the distance dragged', async ({ page }) => {
    const before = await geometry(clip(page, 1));

    await dragHeader(page, 1, -60);

    await expect(async () => {
      const after = await geometry(clip(page, 1));
      expect(Math.abs(after.left - (before.left - 60))).toBeLessThanOrEqual(2);
      expect(after.width).toBeCloseTo(before.width, 0);
    }).toPass({ timeout: 5000 });
  });

  test('a dragged clip stops at its neighbour (collision modifier)', async ({ page }) => {
    const first = await geometry(clip(page, 0));

    // 4 s of free space (187.5 px) between the two Kick clips; drag much further.
    await dragHeader(page, 1, -400);

    await expect(async () => {
      const after = await geometry(clip(page, 1));
      expect(Math.abs(after.left - (first.left + first.width))).toBeLessThanOrEqual(1);
    }).toPass({ timeout: 5000 });
  });

  test('dragging a right trim handle shortens the clip and leaves its start alone', async ({
    page,
  }) => {
    const before = await geometry(clip(page, 0));
    const handle = clip(page, 0).locator('[data-boundary-edge="right"]');
    const b = await box(handle);

    await dragBy(page, b.x + b.width / 2, b.y + b.height / 2, -40);

    await expect(async () => {
      const after = await geometry(clip(page, 0));
      expect(Math.abs(after.width - (before.width - 40))).toBeLessThanOrEqual(2);
      expect(after.left).toBeCloseTo(before.left, 0);
    }).toPass({ timeout: 5000 });
  });

  test('dragging a left trim handle moves the start and keeps the end', async ({ page }) => {
    const before = await geometry(clip(page, 1));
    const handle = clip(page, 1).locator('[data-boundary-edge="left"]');
    const b = await box(handle);

    await dragBy(page, b.x + b.width / 2, b.y + b.height / 2, 30);

    await expect(async () => {
      const after = await geometry(clip(page, 1));
      expect(Math.abs(after.left - (before.left + 30))).toBeLessThanOrEqual(2);
      expect(Math.abs(after.left + after.width - (before.left + before.width))).toBeLessThanOrEqual(
        2
      );
    }).toPass({ timeout: 5000 });
  });

  test('with interaction switched off there are no trim handles and a header drag moves nothing', async ({
    page,
  }) => {
    await interactiveBox(page).uncheck();
    await expect(page.locator(HANDLE)).toHaveCount(0);
    const before = await geometry(clip(page, 1));

    await dragHeader(page, 1, -60);
    // Give a move that should not happen the time a real one takes.
    await page.waitForTimeout(500);

    const after = await geometry(clip(page, 1));
    expect(after.left).toBeCloseTo(before.left, 0);
    expect(after.width).toBeCloseTo(before.width, 0);
  });

  test('switching interaction back on restores handles and dragging', async ({ page }) => {
    await interactiveBox(page).uncheck();
    await expect(page.locator(HANDLE)).toHaveCount(0);
    await interactiveBox(page).check();
    await expect(page.locator(HANDLE)).toHaveCount(10);
    const before = await geometry(clip(page, 1));

    await dragHeader(page, 1, -60);

    await expect(async () => {
      const after = await geometry(clip(page, 1));
      expect(Math.abs(after.left - (before.left - 60))).toBeLessThanOrEqual(2);
    }).toPass({ timeout: 5000 });
  });

  test('touch-optimized widens every trim handle to 24px, and back to 8px', async ({ page }) => {
    await touchBox(page).check();
    await expect(async () => {
      const widths = await handleWidths(page);
      expect(widths).toHaveLength(10);
      expect(new Set(widths)).toEqual(new Set([24]));
    }).toPass({ timeout: 5000 });

    await touchBox(page).uncheck();
    await expect(async () => {
      expect(new Set(await handleWidths(page))).toEqual(new Set([8]));
    }).toPass({ timeout: 5000 });
  });

  test('with touch-optimized on, a mouse still drags and trims', async ({ page }) => {
    await touchBox(page).check();
    await expect(async () => {
      expect(new Set(await handleWidths(page))).toEqual(new Set([24]));
    }).toPass({ timeout: 5000 });
    const before = await geometry(clip(page, 1));

    await dragHeader(page, 1, -60);
    await expect(async () => {
      const moved = await geometry(clip(page, 1));
      expect(Math.abs(moved.left - (before.left - 60))).toBeLessThanOrEqual(2);
    }).toPass({ timeout: 5000 });

    const moved = await geometry(clip(page, 1));
    const handle = clip(page, 1).locator('[data-boundary-edge="right"]');
    const b = await box(handle);
    await dragBy(page, b.x + b.width / 2, b.y + b.height / 2, -40);
    await expect(async () => {
      const trimmed = await geometry(clip(page, 1));
      expect(Math.abs(trimmed.width - (moved.width - 40))).toBeLessThanOrEqual(2);
    }).toPass({ timeout: 5000 });
  });

  test('touch-optimized without interaction shows no handles', async ({ page }) => {
    await interactiveBox(page).uncheck();
    await touchBox(page).check();
    await expect(page.locator(HANDLE)).toHaveCount(0);
  });

  // The page's provider has handlers for the clips only: the grip carries out its
  // own drag.
  for (const end of ['dropped', 'cancelled'] as const) {
    test(`a track dragged by its grip past the next one is ${end}`, async ({ page }) => {
      const names = () => page.locator('[data-track-name]').allTextContents();
      /** The waveform rows from the top down. */
      const rows = () =>
        page.evaluate(() =>
          [...document.querySelectorAll('[data-track-row]')]
            .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
            .map((row) => row.getAttribute('data-track-id'))
        );
      expect(await names()).toEqual(['Kick', 'Claps', 'Bass']);
      const [kick, claps, bass] = await rows();
      const grip = page.getByRole('button', { name: 'Drag to reorder track Kick' });
      // The middle of the viewport: dnd-kit scrolls the page near its edges.
      await grip.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const { x, y, width, height } = await box(grip);
      const rowHeight = (await box(page.locator('[data-track-row]').first())).height;
      const from = { x: x + width / 2, y: y + height / 2 };
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x, from.y + rowHeight * 1.2, { steps: 8 });
      await expect.poll(rows).toEqual([claps, kick, bass]);
      if (end === 'cancelled') await page.keyboard.press('Escape');
      await page.mouse.up();

      const isDropped = end === 'dropped';
      await expect(page.locator('[data-dnd-dragging]')).toHaveCount(0);
      await expect
        .poll(names)
        .toEqual(isDropped ? ['Claps', 'Kick', 'Bass'] : ['Kick', 'Claps', 'Bass']);
      await expect.poll(rows).toEqual(isDropped ? [claps, kick, bass] : [kick, claps, bass]);
      await expect(page.locator('[data-track-drag-source]')).toHaveCount(0);
      // The drag has selected the track.
      const selected = page.locator('[role="group"][aria-current="true"]');
      await expect(selected).toHaveCount(1);
      await expect(selected).toHaveAccessibleName('Kick');
    });
  }

  test('after a clip is moved, playback starts and time advances', async ({ page }) => {
    const before = await geometry(clip(page, 1));
    await dragHeader(page, 1, -60);
    await expect(async () => {
      const after = await geometry(clip(page, 1));
      expect(Math.abs(after.left - (before.left - 60))).toBeLessThanOrEqual(2);
    }).toPass({ timeout: 5000 });

    await page.getByRole('button', { name: 'Play', exact: true }).click();
    // The position display is the only text of this shape in the controls.
    const time = page.getByText(/^\d\d:\d\d:\d\d\.\d{3}$/).first();
    await expect(async () => {
      expect(await time.textContent()).not.toBe('00:00:00.000');
    }).toPass({ timeout: 10000 });
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
  });
});
