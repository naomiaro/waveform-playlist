import { test, expect, type Locator, type Page } from '@playwright/test';

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/**
 * A finger on a slider (#1293), in both editors: a vertical scroll that starts
 * on it scrolls and leaves the value, a horizontal drag and a tap set it.
 * Chromium with an emulated touch: it sets the value where the finger lands,
 * before it knows that the finger scrolls. Core's `followSliderTouch` keeps
 * that value from the page.
 */

/**
 * Scrolls `slider` to the middle and waits until it stays there. The scroll of
 * a swipe can reach the page after the swipe has ended: a place measured
 * before that can be another track's slider by the time the finger lands.
 */
async function scrollToRest(slider: Locator): Promise<void> {
  await slider.evaluate(
    (el) =>
      new Promise<void>((resolve) => {
        let rest = NaN;
        let still = 0;
        const frame = () => {
          still = window.scrollY === rest ? still + 1 : 0;
          el.scrollIntoView({ block: 'center' });
          rest = window.scrollY;
          if (still < 10) requestAnimationFrame(frame);
          else resolve();
        };
        frame();
      })
  );
}

/** A finger lands at `from` of the width of `slider`, moves by `dx`, `dy` in 12 steps and lifts. */
async function finger(
  page: Page,
  slider: Locator,
  dx: number,
  dy: number,
  from = 0.2
): Promise<void> {
  await scrollToRest(slider);
  const box = (await slider.boundingBox())!;
  const [x, y] = [box.x + box.width * from, box.y + box.height / 2];
  const client = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: object[]) =>
    client.send('Input.dispatchTouchEvent', { type, touchPoints: touchPoints as never });
  await send('touchStart', [{ x, y }]);
  for (let i = 1; i <= 12 && (dx !== 0 || dy !== 0); i++) {
    await send('touchMove', [{ x: x + (dx * i) / 12, y: y + (dy * i) / 12 }]);
  }
  await send('touchEnd', []);
  await client.detach();
}

/** Swipes up from `slider`: the page scrolls. */
async function swipeUp(page: Page, slider: Locator, dx = 0, from = 0.2): Promise<void> {
  await slider.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const top = await page.evaluate(() => window.scrollY);
  await finger(page, slider, dx, -110, from);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(top + 20);
}

const valueOf = async (slider: Locator) => Number(await slider.inputValue());

/** Every value the page hears of from `slider`, in order. */
async function countInputs(slider: Locator): Promise<() => Promise<number>> {
  await slider.evaluate((el) => {
    const counted = el as unknown as { heard: number };
    counted.heard = 0;
    el.addEventListener('input', () => counted.heard++);
  });
  return () => slider.evaluate((el) => (el as unknown as { heard: number }).heard);
}

async function scrollsOrSets(page: Page, slider: Locator): Promise<void> {
  const before = await valueOf(slider);
  const heard = await countInputs(slider);
  await swipeUp(page, slider);
  await swipeUp(page, slider, 40);
  expect(await valueOf(slider)).toBe(before);
  expect(await heard()).toBe(0);

  await finger(page, slider, 0, 0);
  await expect.poll(() => valueOf(slider)).toBeLessThan(before);
  expect(await heard()).toBe(1);
  const tapped = await valueOf(slider);
  await finger(page, slider, 60, 0);
  await expect.poll(() => valueOf(slider)).toBeGreaterThan(tapped);
}

/** A swipe, from another place than the tap, makes no undo step and keeps what can be redone. */
async function swipeIsNoEdit(page: Page, slider: Locator): Promise<void> {
  await finger(page, slider, 0, 0);
  await expect.poll(() => valueOf(slider)).toBeLessThan(0.5);
  const tapped = await valueOf(slider);
  await swipeUp(page, slider, 0, 0.6);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => valueOf(slider)).toBe(1);
  await swipeUp(page, slider, 0, 0.6);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(() => valueOf(slider)).toBe(tapped);
}

/** On a page zoomed to 3x: a finger lands at `from` and moves along `path` (CSS px). */
async function zoomedFinger(
  page: Page,
  slider: Locator,
  from: number,
  path: [number, number][]
): Promise<void> {
  await slider.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  const client = await page.context().newCDPSession(page);
  await client.send('Emulation.setPageScaleFactor', { pageScaleFactor: 3 });
  await expect.poll(() => page.evaluate(() => window.visualViewport!.scale)).toBe(3);
  const point = await slider.evaluate((el, at) => {
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const { left, top, width, height } = el.getBoundingClientRect();
    const zoom = window.visualViewport!;
    return {
      // As the protocol takes them: CSS px from the corner of what is seen.
      x: left + width * at - zoom.offsetLeft,
      y: top + height / 2 - zoom.offsetTop,
    };
  }, from);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: object[]) =>
    client.send('Input.dispatchTouchEvent', { type, touchPoints: touchPoints as never });
  await send('touchStart', [point]);
  let [dx, dy] = [0, 0];
  for (const [toX, toY] of path) {
    const [stepX, stepY] = [(toX - dx) / 6, (toY - dy) / 6];
    for (let i = 0; i < 6; i++) {
      dx += stepX;
      dy += stepY;
      await send('touchMove', [{ x: point.x + dx, y: point.y + dy }]);
    }
  }
  await send('touchEnd', []);
  await client.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
  await client.detach();
}

/** 7 CSS px are 21 of the screen on this page: a drag. */
async function zoomedDrag(page: Page, slider: Locator): Promise<void> {
  await finger(page, slider, 0, 0, 0.16);
  await expect.poll(() => valueOf(slider)).toBeLessThan(0.3);
  await zoomedFinger(page, slider, 0.6, [
    [7, 0],
    [7, 12],
  ]);
  expect(await valueOf(slider)).toBeGreaterThan(0.5);
}

test.describe('A finger on a slider in React', { tag: '@react' }, () => {
  test.use({ hasTouch: true });

  test.beforeEach(async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/multi-clip`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
  });

  for (const name of ['Volume, Kick', 'Pan, Kick', 'Master Volume']) {
    test(`${name}: a scroll leaves the value, a tap and a drag set it`, async ({ page }) => {
      await scrollsOrSets(page, page.getByRole('slider', { name, exact: true }));
    });
  }

  test('a scroll on it makes no undo step', async ({ page }) => {
    await swipeIsNoEdit(page, page.getByRole('slider', { name: 'Volume, Kick' }));
  });

  test('a short drag on a zoomed page sets the value', async ({ page }) => {
    await zoomedDrag(page, page.getByRole('slider', { name: 'Volume, Kick' }));
  });
});

test.describe('A finger on a slider in <daw-editor>', { tag: '@webcomponents' }, () => {
  test.use({ hasTouch: true });

  test.beforeEach(async ({ page }) => {
    await page.goto(`${DAWCORE_BASE}/multiclip.html`);
    // Every track in: a track that enters is drawn into the strips.
    await expect(page.locator('daw-editor daw-track-controls')).toHaveCount(7, { timeout: 30000 });
  });

  for (const name of ['Volume, Kick', 'Pan, Kick']) {
    test(`${name}: a scroll leaves the value, a tap and a drag set it`, async ({ page }) => {
      await scrollsOrSets(page, page.getByRole('slider', { name, exact: true }));
    });
  }

  test('a scroll on it makes no undo step', async ({ page }) => {
    await swipeIsNoEdit(page, page.getByRole('slider', { name: 'Volume, Kick' }));
  });

  test('a short drag on a zoomed page sets the value', async ({ page }) => {
    await zoomedDrag(page, page.getByRole('slider', { name: 'Volume, Kick' }));
  });
});
