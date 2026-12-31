import { test, expect, type Page } from '@playwright/test';

// Area tags (e2e/areas.ts), named here where the line would not fit.
const SPECTROGRAM = { tag: '@spectrogram' };

/**
 * Two views under one provider (#803), on /examples/multiple-views: view 1
 * is composed from the view parts, view 2 is built from the ui entry's parts
 * and registers its scrolling element itself. View 2 is narrower, so "each
 * view centres the playhead in its own width" gives two different scroll
 * positions.
 */

const SAMPLE_RATE = 48000;
const COMPOSED = '[data-view="composed"]';
const HAND_BUILT = '[data-view="hand-built"]';

const scroller = (page: Page, view: string) => page.locator(`${view} [data-scroll-container]`);

async function open(page: Page, baseURL: string | undefined) {
  await page.goto(`${baseURL}/examples/multiple-views`);
  await expect(scroller(page, COMPOSED)).toBeVisible({ timeout: 30000 });
  await expect(scroller(page, HAND_BUILT)).toBeVisible({ timeout: 30000 });
  // The tracks have loaded when the Play button is available.
  await expect(page.getByRole('button', { name: /^(Play|Pause)$/ })).toBeEnabled({
    timeout: 30000,
  });
}

/** Zooms in by `steps` zoom levels and waits for view 2's width to follow. */
async function zoomIn(page: Page, steps: number) {
  const view2 = scroller(page, HAND_BUILT);
  for (let step = 0; step < steps; step++) {
    const before = await view2.evaluate((el) => el.scrollWidth);
    await page.getByRole('button', { name: 'Zoom In' }).click();
    await expect(async () => {
      expect(await view2.evaluate((el) => el.scrollWidth)).toBeGreaterThan(before * 1.5);
    }).toPass({ timeout: 5000 });
  }
}

/** Seconds shown by the position readout, and each view's scroll, read together. */
async function readFollow(page: Page) {
  return page.evaluate(
    ([composed, handBuilt]) => {
      const text = document.querySelector('[aria-label="Audio position"]')?.textContent ?? '';
      const [h, m, s] = text.split(':').map(Number);
      const view = (selector: string) => {
        const el = document.querySelector<HTMLElement>(`${selector} [data-scroll-container]`)!;
        return { scrollLeft: el.scrollLeft, clientWidth: el.clientWidth };
      };
      return { time: h * 3600 + m * 60 + s, composed: view(composed), handBuilt: view(handBuilt) };
    },
    [COMPOSED, HAND_BUILT]
  );
}

/**
 * Number of distinct colours in a canvas of the view, each channel cut to 16
 * levels. A drawn spectrogram has dozens; a canvas left undrawn shows the
 * one background colour behind it (black in view 2, the track background in
 * view 1), so brightness alone cannot tell the two apart.
 */
async function colourCount(page: Page, view: string, rowHeight: number): Promise<number> {
  const canvases = page.locator(`${view} [data-scroll-container] canvas`);
  const index = await canvases.evaluateAll(
    (list, height) =>
      list.findIndex((c) => Math.round(c.getBoundingClientRect().height) === height),
    rowHeight
  );
  expect(index).toBeGreaterThanOrEqual(0);
  const shot = (await canvases.nth(index).screenshot()).toString('base64');
  return page.evaluate(async (base64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${base64}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, img.width, img.height).data;
    const colours = new Set<number>();
    for (let i = 0; i < data.length; i += 4) {
      colours.add(((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4));
    }
    return colours.size;
  }, shot);
}

test.describe('Multiple views under one provider', { tag: '@react' }, () => {
  test('a click in view 2 while stopped moves its playhead to the press', async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL);
    const view2 = scroller(page, HAND_BUILT);
    await view2.scrollIntoViewIfNeeded();
    const box = (await view2.boundingBox())!;
    await page.mouse.click(box.x + 100, box.y + box.height - 30);
    // The line is the last part of the timeline; its container is at its left edge.
    const lineAt = () =>
      view2.evaluate((el) => {
        const line = [...el.querySelectorAll<HTMLElement>('[style*="translate3d"]')].pop()!;
        return line.getBoundingClientRect().left - el.getBoundingClientRect().left;
      });
    await expect.poll(async () => Math.abs((await lineAt()) - 100)).toBeLessThanOrEqual(1);
  });

  test('both views follow the playhead, each centring it in its own width', async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL);
    await zoomIn(page, 2); // 256 samples per pixel
    const { composed, handBuilt } = await readFollow(page);
    expect(handBuilt.clientWidth).toBeLessThan(composed.clientWidth - 100);

    await page.getByRole('button', { name: /^(Play|Pause)$/ }).click();
    // Both have scrolled once the playhead is past the narrower view's centre.
    await expect(async () => {
      const now = await readFollow(page);
      expect(now.composed.scrollLeft).toBeGreaterThan(100);
      expect(now.handBuilt.scrollLeft).toBeGreaterThan(100);
    }).toPass({ timeout: 15000 });

    // One frame scrolls both views to the same playhead time, each to put it
    // at its own centre: the scrolls differ by half the difference in width
    // (each rounded to a pixel). The readout shows the scheduling time, a
    // little ahead of the audible time the views scroll to (the look-ahead
    // and the output latency), so the time is checked loosely: 0.25 s is
    // about 47 px at 187.5 px per second.
    await expect(async () => {
      const now = await readFollow(page);
      const halfWidthDifference = (now.composed.clientWidth - now.handBuilt.clientWidth) / 2;
      expect(
        Math.abs(now.handBuilt.scrollLeft - now.composed.scrollLeft - halfWidthDifference)
      ).toBeLessThanOrEqual(1);
      const playheadPx = (now.time * SAMPLE_RATE) / 256;
      expect(
        Math.abs(now.composed.scrollLeft - (playheadPx - now.composed.clientWidth / 2))
      ).toBeLessThan(47);
    }).toPass({ timeout: 5000 });
    await page.getByRole('button', { name: 'Stop' }).click();
  });

  test('removing view 1 leaves view 2 following; restoring it adds it back', async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL);
    await zoomIn(page, 2);
    await page.getByRole('button', { name: 'Remove view 1' }).click();
    await expect(scroller(page, COMPOSED)).toHaveCount(0);

    const play = page.getByRole('button', { name: /^(Play|Pause)$/ });
    await play.click();
    await expect(async () => {
      expect(await scroller(page, HAND_BUILT).evaluate((el) => el.scrollLeft)).toBeGreaterThan(100);
    }).toPass({ timeout: 15000 });
    await page.getByRole('button', { name: 'Stop' }).click();

    // Restored, view 1 follows the next play too.
    await page.getByRole('button', { name: 'Restore view 1' }).click();
    await expect(scroller(page, COMPOSED)).toBeVisible();
    await play.click();
    await expect(async () => {
      expect(await scroller(page, COMPOSED).evaluate((el) => el.scrollLeft)).toBeGreaterThan(100);
    }).toPass({ timeout: 15000 });
    await page.getByRole('button', { name: 'Stop' }).click();
  });

  test(
    'both views draw the spectrogram, each at its own row height',
    SPECTROGRAM,
    async ({ page, baseURL }) => {
      await open(page, baseURL);
      // Row heights: 100 in view 1, 50 in view 2.
      await expect(async () => {
        expect(await colourCount(page, COMPOSED, 100)).toBeGreaterThan(20);
        expect(await colourCount(page, HAND_BUILT, 50)).toBeGreaterThan(20);
      }).toPass({ timeout: 30000 });
    }
  );

  test('a zoom keeps the time under the pointer in view 2 and the cursor in view 1', async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL);
    await zoomIn(page, 1); // 512 samples per pixel: both views scroll
    const view1 = scroller(page, COMPOSED);
    const view2 = scroller(page, HAND_BUILT);
    await view2.scrollIntoViewIfNeeded();
    // Scroll both a little, so neither anchor is at the start.
    await view1.evaluate((el) => (el.scrollLeft = 150));
    await view2.evaluate((el) => (el.scrollLeft = 100));

    // A click in view 2 puts the cursor there (content x 300); then the
    // pointer rests at another place in view 2 (screen x 500 in the view).
    const box = (await view2.boundingBox())!;
    const y = box.y + box.height - 20;
    await page.mouse.click(box.x + 200, y);
    const cursorPx = 100 + 200;
    await page.mouse.move(box.x + 500, y);

    const before = {
      view1: await view1.evaluate((el) => el.scrollLeft),
      view2: await view2.evaluate((el) => el.scrollLeft),
    };
    // Zoom In from the keyboard, so the pointer stays over view 2.
    await page.getByRole('button', { name: 'Zoom In' }).focus();
    await page.keyboard.press('Enter');

    // Twice the pixels per second. View 2 keeps the time under the pointer:
    // content (scroll + 500) becomes 2 * (scroll + 500), still at screen 500.
    // View 1 keeps the cursor where it was on its screen: cursorPx - scroll.
    await expect(async () => {
      const after2 = await view2.evaluate((el) => el.scrollLeft);
      const after1 = await view1.evaluate((el) => el.scrollLeft);
      expect(Math.abs(after2 - (2 * (before.view2 + 500) - 500))).toBeLessThanOrEqual(2);
      expect(Math.abs(after1 - (2 * cursorPx - (cursorPx - before.view1)))).toBeLessThanOrEqual(2);
    }).toPass({ timeout: 5000 });
  });
});
