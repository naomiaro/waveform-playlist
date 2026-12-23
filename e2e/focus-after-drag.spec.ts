import { test, expect, type Locator, type Page } from '@playwright/test';

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/**
 * Where the focus is after a drag (#1256): on what had it when the drag began,
 * never lost to <body>. In React dnd-kit moves the dragged element in the DOM,
 * which takes the focus out of it. Whether a press on a clip header takes the
 * focus at all is another matter (#1113): it does in React, and not in
 * <daw-editor>, whose header cannot have it.
 */

/** Presses `handle` and moves the pointer by `dx`, `dy`, slowly enough for dnd-kit. */
async function dragBy(page: Page, handle: Locator, dx: number, dy = 0): Promise<void> {
  await handle.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = (await handle.boundingBox())!;
  const [x, y] = [box.x + Math.min(40, box.width / 2), box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(50);
  for (let i = 1; i <= 15; i++) {
    await page.mouse.move(x + (dx * i) / 15, y + (dy * i) / 15);
    await page.waitForTimeout(40);
  }
}

test.describe('The focus after a drag in React', { tag: ['@react', '@accessibility'] }, () => {
  test.describe('of a clip', () => {
    test.beforeEach(async ({ page, baseURL }) => {
      await page.goto(`${baseURL}/examples/multi-clip`);
      await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
    });

    /** The last clip: room to its right. During a drag dnd-kit's copy of it comes after it. */
    const clip = (page: Page) =>
      page.locator('[data-clip-container]:not([data-dnd-placeholder])').last();
    const header = (page: Page) => clip(page).getByRole('button');
    const left = (page: Page) => clip(page).evaluate((el) => parseFloat(el.style.left));

    for (const end of ['dropped', 'cancelled with Escape']) {
      test(`stays on the header of a clip that is ${end}`, async ({ page }) => {
        const start = await left(page);
        await dragBy(page, header(page), 40);
        await expect(header(page)).toBeFocused();
        if (end !== 'dropped') await page.keyboard.press('Escape');
        await page.mouse.up();
        await expect(page.locator('[data-dnd-placeholder]')).toHaveCount(0);
        await expect.poll(() => left(page)).toBe(end === 'dropped' ? start + 40 : start);
        await expect(header(page)).toBeFocused();
      });
    }

    test('a trim leaves it where it was', async ({ page }) => {
      const play = page.getByRole('button', { name: 'Play', exact: true });
      await play.focus();
      await dragBy(page, clip(page).locator('[data-boundary-edge="right"]'), -30);
      await page.mouse.up();
      await page.waitForTimeout(300);
      await expect(play).toBeFocused();
    });
  });

  test.describe('of a track', () => {
    for (const end of ['dropped', 'cancelled with Escape']) {
      test(`stays on the grip of a track that is ${end}`, async ({ page, baseURL }) => {
        await page.goto(`${baseURL}/examples/stem-tracks`);
        await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
        const names = () => page.locator('[data-track-name]').allTextContents();
        const [first, second, ...rest] = await names();
        const grip = page.getByRole('button', { name: `Drag to reorder track ${first}` });
        const row = (await page.locator('[data-track-controls]').first().boundingBox())!;
        await dragBy(page, grip, 0, row.height + 10);
        // The sorting plugin has moved the slot in the DOM.
        await expect.poll(names).toEqual([second, first, ...rest]);
        if (end !== 'dropped') await page.keyboard.press('Escape');
        await page.mouse.up();
        await expect
          .poll(names)
          .toEqual(end === 'dropped' ? [second, first, ...rest] : [first, second, ...rest]);
        await expect(grip).toBeFocused();
      });
    }
  });
});

test.describe(
  'The focus after a drag in <daw-editor>',
  { tag: ['@webcomponents', '@accessibility'] },
  () => {
    test('a clip move leaves it where it was', async ({ page }) => {
      await page.goto(`${DAWCORE_BASE}/multiclip.html`);
      const header = page.locator('daw-editor .clip-header').last();
      await expect(header).toBeVisible({ timeout: 30000 });
      // The rows move while the tracks load, away from a measured header.
      await page.waitForFunction(() => {
        const editor = document.querySelector('daw-editor') as HTMLElement & {
          canPlay: boolean;
          arrangement: { sources: { getSnapshot(): { isLoading: boolean } } };
        };
        return editor.canPlay && !editor.arrangement.sources.getSnapshot().isLoading;
      });
      const slider = page.getByRole('slider', { name: 'Pan, Kick' });
      await slider.focus();
      await dragBy(page, header, 30);
      await page.mouse.up();
      await expect(slider).toBeFocused();
    });
  }
);
