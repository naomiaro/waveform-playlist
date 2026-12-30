/**
 * While the pointer holds a trim handle or an annotation's edge, automatic
 * scroll waits (maintainer, 2026-12-29): the timeline moved on under a pointer
 * that was held still, and took the edge away from it. Both providers share the loop that asks (providerPlayback.test.ts).
 */
import { expect, test, type Page } from '@playwright/test';

const TRIM = { tag: ['@react'] };
const ANNOTATION = { tag: ['@react', '@annotations'] };

const scrollLeft = (page: Page) =>
  page
    .locator('[data-scroll-container]')
    .first()
    .evaluate((el) => el.scrollLeft);

/** Plays from past the middle of the view, so that the timeline moves at once. */
async function followPlayback(page: Page) {
  const row = page.locator('[data-track-row]').first();
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const view = (await page.locator('[data-scroll-container]').first().boundingBox())!;
  const { y, height } = (await row.boundingBox())!;
  await page.mouse.click(view.x + view.width * 0.52, y + height - 10);
  await expect(page.getByLabel('Audio position')).not.toHaveText('00:00:00.000');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  // Moving, not only moved: with a still view nothing is there to hold.
  const moved = async () => {
    const before = await scrollLeft(page);
    await page.waitForTimeout(200);
    return (await scrollLeft(page)) - before;
  };
  await expect.poll(moved, { timeout: 15000 }).toBeGreaterThan(3);
}

/** Waits for an edge in the right half of the view, and gives its middle and a way to find it. */
async function edgeInView(page: Page, selector: string) {
  const find = () =>
    page.evaluate((query) => {
      const view = document.querySelector('[data-scroll-container]')!.getBoundingClientRect();
      const edges = [...document.querySelectorAll<HTMLElement>(query)];
      return edges.findIndex((edge) => {
        const { left, top, width, height } = edge.getBoundingClientRect();
        const x = left + width / 2;
        const isInView = x > view.left + view.width * 0.55 && x < view.right - 60;
        return isInView && document.elementFromPoint(x, top + height / 2) === edge;
      });
    }, selector);
  let index = -1;
  await expect
    .poll(async () => (index = await find()), { timeout: 15000, intervals: [50] })
    .toBeGreaterThanOrEqual(0);
  return page.locator(selector).nth(index);
}

async function expectHeldStill(page: Page, selector: string) {
  const edge = await edgeInView(page, selector);
  const middle = () =>
    edge.evaluate((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      return { x: left + width / 2, y: top + height / 2 };
    });
  await edge.evaluate((el) =>
    el.addEventListener('pointerdown', () => el.setAttribute('data-pressed', ''), { once: true })
  );
  const { x: at, y } = await middle();
  // A little ahead of it: the edge moves left until the press.
  const x = at - 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect(edge).toHaveAttribute('data-pressed', '');
  const pressed = await scrollLeft(page);
  const from = (await middle()).x;

  // Held still, nothing dragged yet.
  await page.waitForTimeout(700);
  expect(await scrollLeft(page)).toBe(pressed);

  // Dragged a little, and held still there.
  await page.mouse.move(x - 12, y, { steps: 4 });
  await page.waitForTimeout(700);
  expect(await scrollLeft(page)).toBe(pressed);
  expect(Math.abs((await middle()).x - (from - 12))).toBeLessThanOrEqual(1.5);

  // Near the border of the view, where a clip that is moved scrolls it.
  const view = (await page.locator('[data-scroll-container]').first().boundingBox())!;
  await page.mouse.move(view.x + view.width - 30, y, { steps: 4 });
  await page.waitForTimeout(700);
  expect(await scrollLeft(page)).toBe(pressed);
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();

  await page.mouse.up();
  await expect.poll(() => scrollLeft(page)).toBeGreaterThan(pressed + 30);
}

test(
  'a trim handle stays under the pointer while playback goes on',
  TRIM,
  async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/multi-clip`);
    await expect(page.locator('[data-waveform-state="ready"]')).toBeVisible({ timeout: 30000 });
    await expect(page.getByRole('checkbox', { name: /automatic scroll/i })).toBeChecked();
    // The drag handle on the first clip's header is as wide as the clip.
    const width = async () => (await page.locator('[data-clip-id]').first().boundingBox())!.width;
    const before = await width();
    await page.getByRole('button', { name: 'Zoom In' }).click();
    await expect.poll(width).toBeGreaterThan(before * 1.5);
    await followPlayback(page);
    await expectHeldStill(page, '[data-boundary-edge="right"]');
  }
);

test(
  "an annotation's edge stays under the pointer while playback goes on",
  ANNOTATION,
  async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/annotations`);
    await expect(page.locator('[data-scroll-container] canvas').first()).toBeVisible({
      timeout: 30000,
    });
    await followPlayback(page);
    await expectHeldStill(page, '[data-edge="end"]');
  }
);
