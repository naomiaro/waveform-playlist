/**
 * A clip that is dragged while the timeline scrolls is dropped where it is drawn, keeps
 * its waveform, and stops at the clip it meets there. What scrolls it: dnd-kit near an
 * edge of the view, a wheel, the page. A track that is dragged scrolls up and down only.
 */
import { expect, test, type Page } from '@playwright/test';

const VIEW = '[data-scroll-container]';

/** Clips of the multi-clip example, 46.875 px a second: 12 s, 4 s and 8 s long. */
const HIHAT = 'hihat-0';
const CLAPS = 'claps-1';
const KICK = 'kick-0';
/** Where `kick-0` touches `kick-1`. */
const KICK_LIMIT = 187.5;

const box = (page: Page) => page.locator(VIEW).first().boundingBox();

/** The clip against its row, in pixels of the timeline, and what of it can be seen. */
const clipAt = (page: Page, id: string) =>
  page.evaluate(
    ({ id, view }) => {
      const clip = document.querySelector(`[data-clip-option="${id}"]`)!;
      const own = clip.getBoundingClientRect();
      // dnd-kit lifts the clip out of the layout, not out of its row.
      const row = clip.closest('[data-track-row]')!.getBoundingClientRect();
      const scroller = document.querySelector(view)!;
      const shown = scroller.getBoundingClientRect();
      const [left, right] = [Math.max(own.left, shown.left), Math.min(own.right, shown.right)];
      // How much of the part in view has a canvas over it.
      const drawn = [...clip.querySelectorAll('canvas')]
        .map((canvas) => canvas.getBoundingClientRect())
        .map((canvas) => Math.min(canvas.right, right) - Math.max(canvas.left, left))
        .reduce((most, width) => Math.max(most, width), 0);
      return {
        left: own.left - row.left,
        down: own.top - row.top,
        drawn,
        shown: right - left,
        scrolled: scroller.scrollLeft,
      };
    },
    { id, view: VIEW }
  );

/** Presses the header of the clip, `dx` from its left end in the view. */
async function press(page: Page, id: string, dx = 60) {
  const header = page.locator(`[data-clip-option="${id}"] [data-clip-id]`).first();
  await header.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
  const { x: left, y: top, height } = (await header.boundingBox())!;
  const at = { x: Math.max(left, (await box(page))!.x) + dx, y: top + height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  return at;
}

/** Scrolls by a wheel, and waits until the clip has been drawn for it. */
async function wheel(page: Page, dx: number, dy = 0) {
  await page.mouse.wheel(dx, dy);
  await page.waitForTimeout(400);
}

/** Lets go, and expects the clip where it was. */
async function expectDroppedWhereDrawn(page: Page, id: string) {
  const held = await clipAt(page, id);
  await page.mouse.up();
  await expect
    .poll(async () => Math.abs((await clipAt(page, id)).left - held.left))
    .toBeLessThanOrEqual(1.5);
  // It stays there once dnd-kit has given its element back.
  await page.waitForTimeout(300);
  const dropped = await clipAt(page, id);
  expect(Math.abs(dropped.left - held.left)).toBeLessThanOrEqual(1.5);
  return held;
}

test.describe('a clip dragged while the timeline scrolls', { tag: '@react' }, () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/multi-clip`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
  });

  test('at the right edge lands where it is drawn', async ({ page }) => {
    const { left } = await clipAt(page, HIHAT);
    const { x, y } = await press(page, HIHAT);
    const view = (await box(page))!;
    await page.mouse.move(view.x + view.width - 5, y, { steps: 10 });
    await expect
      .poll(async () => (await clipAt(page, HIHAT)).scrolled, { timeout: 10_000 })
      .toBeGreaterThan(600);
    // Into the middle, where nothing scrolls on.
    await page.mouse.move(view.x + view.width / 2, y, { steps: 4 });
    await page.waitForTimeout(200);
    const held = await expectDroppedWhereDrawn(page, HIHAT);
    const way = view.x + view.width / 2 - x + held.scrolled;
    expect(Math.abs(held.left - left - way)).toBeLessThanOrEqual(1.5);
  });

  test('let go at the edge, while it scrolls, lands there too', async ({ page }) => {
    const { left } = await clipAt(page, HIHAT);
    const { x, y } = await press(page, HIHAT);
    const view = (await box(page))!;
    await page.mouse.move(view.x + view.width - 5, y, { steps: 10 });
    await expect
      .poll(async () => (await clipAt(page, HIHAT)).scrolled, { timeout: 10_000 })
      .toBeGreaterThan(600);
    // dnd-kit scrolls on for a step or two after it.
    const atRelease = page.evaluate(
      (query) =>
        new Promise<number>((resolve) =>
          window.addEventListener(
            'pointerup',
            () => resolve(document.querySelector(query)!.scrollLeft),
            { capture: true, once: true }
          )
        ),
      VIEW
    );
    await page.mouse.up();
    const way = view.x + view.width - 5 - x + (await atRelease);
    await page.waitForTimeout(300);
    const dropped = await clipAt(page, HIHAT);
    expect(Math.abs(dropped.left - left - way)).toBeLessThanOrEqual(1.5);
  });

  test('at the left edge lands where it is drawn, and never before zero', async ({ page }) => {
    await page
      .locator(VIEW)
      .first()
      .evaluate((el) => (el.scrollLeft = 600));
    await page.waitForTimeout(200);
    const from = await clipAt(page, CLAPS);
    const { y } = await press(page, CLAPS);
    const view = (await box(page))!;
    await page.mouse.move(view.x + 20, y, { steps: 10 });
    await expect
      .poll(async () => (await clipAt(page, CLAPS)).scrolled, { timeout: 10_000 })
      .toBe(0);
    const held = await expectDroppedWhereDrawn(page, CLAPS);
    expect(held.left).toBeLessThan(from.left - 100);
    expect(held.left).toBeGreaterThanOrEqual(-0.5);
  });

  test('by a wheel goes on with it, with no move of the pointer', async ({ page }) => {
    const { left } = await clipAt(page, HIHAT);
    const { x, y } = await press(page, HIHAT);
    await page.mouse.move(x + 200, y, { steps: 6 });
    await wheel(page, 300);
    const held = await expectDroppedWhereDrawn(page, HIHAT);
    expect(held.scrolled).toBe(300);
    expect(Math.abs(held.left - left - 500)).toBeLessThanOrEqual(1.5);
  });

  test('stops at the clip it is scrolled against', async ({ page }) => {
    const { x, y } = await press(page, KICK);
    await page.mouse.move(x + 100, y, { steps: 6 });
    await wheel(page, 300);
    expect(Math.abs((await clipAt(page, KICK)).left - KICK_LIMIT)).toBeLessThanOrEqual(1);
    await page.mouse.move(x + 102, y);
    await page.waitForTimeout(100);
    const held = await expectDroppedWhereDrawn(page, KICK);
    expect(Math.abs(held.left - KICK_LIMIT)).toBeLessThanOrEqual(1);
  });

  test('keeps its waveform after a long scroll', async ({ page }) => {
    const { y } = await press(page, HIHAT);
    const view = (await box(page))!;
    await page.mouse.move(view.x + view.width - 5, y, { steps: 10 });
    await expect
      .poll(async () => (await clipAt(page, HIHAT)).scrolled, { timeout: 20_000 })
      .toBeGreaterThan(view.width * 3);
    await page.mouse.move(view.x + view.width / 2, y, { steps: 4 });
    await page.waitForTimeout(300);
    const held = await clipAt(page, HIHAT);
    expect(held.shown).toBeGreaterThan(100);
    expect(held.drawn).toBeGreaterThan(held.shown - 2);
    await expectDroppedWhereDrawn(page, HIHAT);
    const dropped = await clipAt(page, HIHAT);
    expect(dropped.drawn).toBeGreaterThan(dropped.shown - 2);
  });

  test('stays in its row when the page scrolls', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 500 });
    await page.evaluate(() => (document.body.style.paddingBottom = '1500px'));
    const { x, y } = await press(page, CLAPS);
    await page.mouse.move(x + 20, y, { steps: 4 });
    const before = await page.evaluate(() => scrollY);
    await wheel(page, 0, 100);
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(before);
    expect(Math.abs((await clipAt(page, CLAPS)).down)).toBeLessThanOrEqual(1);
    await expectDroppedWhereDrawn(page, CLAPS);
  });

  for (const [name, style] of [
    ['scale(0.5)', { transform: 'scale(0.5)' }],
    ['scale(2)', { transform: 'scale(2)' }],
    ['zoom: 0.5', { zoom: '0.5' }],
    ['zoom: 2', { zoom: '2' }],
  ] as const) {
    test(`in an editor drawn with ${name} stays at the pointer and lands there`, async ({
      page,
    }) => {
      await page
        .locator(VIEW)
        .first()
        .evaluate(
          (view, style) =>
            Object.assign(view.parentElement!.style, { transformOrigin: '0 0', ...style }),
          style
        );
      const scale = Number(/[\d.]+/.exec(name)![0]);
      const from = await clipAt(page, CLAPS);
      const { x, y } = await press(page, CLAPS, 20);
      const { left: pressed, scrolled } = await clipAt(page, CLAPS);
      expect(pressed).toBe(from.left);
      await page.mouse.move(x - 50, y, { steps: 6 });
      await wheel(page, 60);
      // `left` is in pixels of the screen, what was scrolled in pixels of the timeline.
      const held = await expectDroppedWhereDrawn(page, CLAPS);
      const way = -50 + (held.scrolled - scrolled) * scale;
      expect(held.scrolled).toBeGreaterThan(scrolled);
      expect(Math.abs(held.left - from.left - way)).toBeLessThanOrEqual(1.5);

      const handle = page.locator(`[data-clip-option="${CLAPS}"] [data-boundary-edge="left"]`);
      const edge = (await handle.boundingBox())!;
      const before = await clipAt(page, CLAPS);
      const [edgeX, edgeY] = [edge.x + edge.width / 2, edge.y + edge.height / 2];
      await page.mouse.move(edgeX, edgeY);
      await page.mouse.down();
      await page.mouse.move(edgeX + 30, edgeY, { steps: 6 });
      await page.waitForTimeout(100);
      await page.mouse.up();
      await expect
        .poll(async () => Math.abs((await clipAt(page, CLAPS)).left - before.left - 30))
        .toBeLessThanOrEqual(1.5);
    });
  }
});

/** A bar at 126 bpm, in pixels; `kick-0` may go up to 187.5. */
const BAR = ((4 * 60) / 126) * 46.875;

test.describe('a snap that is switched on', { tag: '@react' }, () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/beats-and-bars`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
  });
  const snapTo = (page: Page, value: string) =>
    page.getByRole('combobox', { name: 'Snap' }).selectOption(value);

  test('before a drag leaves the clip at its neighbour', async ({ page }) => {
    await snapTo(page, 'off');
    await snapTo(page, 'bar');
    const { x, y } = await press(page, KICK);
    // Nearest to the third bar line, which is past the neighbour.
    await page.mouse.move(x + 240, y, { steps: 6 });
    await page.waitForTimeout(100);
    const held = await expectDroppedWhereDrawn(page, KICK);
    expect(Math.abs(held.left - KICK_LIMIT)).toBeLessThanOrEqual(1);
  });

  test('during one counts from the next move', async ({ page }) => {
    await snapTo(page, 'off');
    const { x, y } = await press(page, KICK);
    await page.mouse.move(x + 70, y, { steps: 6 });
    await snapTo(page, 'bar');
    await page.waitForTimeout(100);
    expect((await clipAt(page, KICK)).left).toBeCloseTo(70, 0);
    await page.mouse.move(x + 71, y);
    await page.waitForTimeout(100);
    const held = await expectDroppedWhereDrawn(page, KICK);
    expect(Math.abs(held.left - BAR)).toBeLessThanOrEqual(1);
  });
});

test.describe('a dragged track', { tag: '@react' }, () => {
  /** How far the view and the page went while the track was held at the last point. */
  async function holdTrackAt(page: Page, ...path: [number, number][]) {
    const view = page.locator(VIEW).first();
    await view.evaluate((el) => (el.scrollLeft = 200));
    const grip = page.getByRole('button', { name: /^Drag to reorder track/ }).first();
    await grip.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const { x, y } = (await grip.boundingBox())!;
    await page.mouse.move(x + 5, y + 5);
    await page.mouse.down();
    await page.mouse.move(x + 5, y + 20, { steps: 4 });
    for (const point of path) await page.mouse.move(...point, { steps: 6 });
    await expect(page.locator('[data-dnd-dragging]')).toHaveCount(1);
    const before = await page.evaluate(() => scrollY);
    await page.waitForTimeout(700);
    const down = (await page.evaluate(() => scrollY)) - before;
    const along = (await view.evaluate((el) => el.scrollLeft)) - 200;
    await page.keyboard.press('Escape');
    await page.mouse.up();
    return { along, down };
  }

  test('scrolls up and down, and never the timeline sideways', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto(`${baseURL}/examples/stem-tracks`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
    await page.evaluate(() => (document.body.style.paddingBottom = '2000px'));
    const { x, width } = (await box(page))!;
    const [left, middle, right] = [x + 15, x + 300, x + width - 15];
    expect((await holdTrackAt(page, [right, 300])).along).toBe(0);
    expect((await holdTrackAt(page, [middle, 300], [left, 302])).along).toBe(0);
    const atBottom = await holdTrackAt(page, [middle, 590]);
    expect(atBottom.along).toBe(0);
    expect(atBottom.down).toBeGreaterThan(100);
  });
});
