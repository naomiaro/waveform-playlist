import { test, expect, type Locator, type Page } from '@playwright/test';

/**
 * A drag near an edge scrolls the React editor as fast on a page whose CSS asks
 * for smooth scrolling. dnd-kit scrolls in many small writes, and each one
 * started the smooth scroll anew: about a tenth of the way (Chromium and
 * Firefox). `<daw-editor>`: `dawcore-track-reorder-scroll.spec.ts`.
 */
async function open(page: Page, url: string) {
  await page.setViewportSize({ width: 900, height: 420 });
  await page.goto(url);
  await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
  await page.addStyleTag({
    content: '* { scroll-behavior: smooth; } body { padding-bottom: 3000px; }',
  });
}

/** Presses the middle of what is dragged and moves to `to`. */
async function dragTo(page: Page, handle: Locator, to: { x?: number; y?: number }) {
  await handle.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const box = (await handle.boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  // Sideways first: a clip starts to move by that alone.
  await page.mouse.move(at.x + 20, at.y, { steps: 4 });
  await page.mouse.move(to.x ?? at.x + 20, to.y ?? at.y, { steps: 10 });
}

/** The pixels a frame it scrolls, over 20 frames. Near the edge it is some 20. */
const speedOf = (scroller: Locator, along: 'scrollTop' | 'scrollLeft') =>
  scroller.evaluate(async (el, key) => {
    const frame = () => new Promise(requestAnimationFrame);
    await frame();
    const before = el[key];
    for (let i = 0; i < 20; i++) await frame();
    return (el[key] - before) / 20;
  }, along);

const FAST = 10;

test.describe('A drag near an edge on a page with smooth scrolling', { tag: '@react' }, () => {
  test('a dragged track scrolls the page, which is smooth again afterwards', async ({
    page,
    baseURL,
  }) => {
    await open(page, `${baseURL}/examples/stem-tracks`);
    const root = page.locator('html');
    const inline = () => root.evaluate((el) => el.style.scrollBehavior);
    await dragTo(page, page.locator('button[aria-label^="Drag to reorder track "]').first(), {
      y: 415,
    });
    expect(await speedOf(root, 'scrollTop')).toBeGreaterThan(FAST);
    expect(await inline()).toBe('auto');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect.poll(inline).toBe('');
  });

  const clipHeader = (page: Page) =>
    page.locator('[data-clip-id]:not([data-boundary-edge], .clip-container)').first();

  test('a dragged clip scrolls the page', async ({ page, baseURL }) => {
    await open(page, `${baseURL}/examples/multi-clip`);
    await dragTo(page, clipHeader(page), { y: 415 });
    expect(await speedOf(page.locator('html'), 'scrollTop')).toBeGreaterThan(FAST);
  });

  test('a dragged clip scrolls its timeline sideways', async ({ page, baseURL }) => {
    await open(page, `${baseURL}/examples/multi-clip`);
    const area = page.locator('[data-scroll-container]').first();
    const right = await area.evaluate((el) => el.getBoundingClientRect().right);
    await dragTo(page, clipHeader(page), { x: right - 5 });
    expect(await speedOf(area, 'scrollLeft')).toBeGreaterThan(FAST);
  });
});
