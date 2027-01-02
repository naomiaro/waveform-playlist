import { test, expect, type Locator, type Page } from '@playwright/test';

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/**
 * Where the focus is after a drag (#1256): on what had it when the drag began,
 * never lost to <body>. In React the dragged element is moved in the DOM, a clip
 * by dnd-kit, which takes the focus out of it. A press on a clip, its header or a trim
 * handle, puts the focus on that clip in both editors (#1113).
 */

/**
 * Presses `handle`, in the middle of the view (a clip that is moved near an edge goes on with
 * the scroll too), and moves the pointer by `dx`, `dy`, slowly enough for dnd-kit.
 */
async function dragBy(page: Page, handle: Locator, dx: number, dy = 0): Promise<void> {
  await handle.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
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
    const header = (page: Page) => clip(page).locator('[data-clip-id]:not([data-boundary-edge])');
    const left = (page: Page) => clip(page).evaluate((el) => parseFloat(el.style.left));

    for (const end of ['dropped', 'cancelled with Escape']) {
      test(`stays on a clip that is ${end}`, async ({ page }) => {
        const start = await left(page);
        await dragBy(page, header(page), 40);
        await expect(clip(page)).toBeFocused();
        if (end !== 'dropped') await page.keyboard.press('Escape');
        await page.mouse.up();
        await expect(page.locator('[data-dnd-placeholder]')).toHaveCount(0);
        await expect.poll(() => left(page)).toBe(end === 'dropped' ? start + 40 : start);
        await expect(clip(page)).toBeFocused();
      });
    }

    test('a trim leaves it on the clip', async ({ page }) => {
      await page.getByRole('button', { name: 'Play', exact: true }).focus();
      await dragBy(page, clip(page).locator('[data-boundary-edge="right"]'), -30);
      await page.mouse.up();
      await page.waitForTimeout(300);
      await expect(clip(page)).toBeFocused();
    });
  });

  // Not in WebKit, where a press with the mouse gives the grip, a button, no focus.
  test.describe('of a track', () => {
    // React's reorder at the drop moves one of the two slots in the DOM: the
    // dragged one on the way down, the other on the way up.
    for (const { way, from, to } of [
      { way: 'down', from: 0, to: 1 },
      { way: 'up', from: 1, to: 0 },
    ]) {
      for (const end of ['dropped', 'cancelled with Escape']) {
        test(`stays on the grip of a track that is dragged ${way} and ${end}`, async ({
          page,
          baseURL,
        }) => {
          await page.goto(`${baseURL}/examples/stem-tracks`);
          await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
          const names = () => page.locator('[data-track-name]').allTextContents();
          const before = await names();
          const swapped = [before[1], before[0], ...before.slice(2)];
          const grip = page.getByRole('button', { name: `Drag to reorder track ${before[from]}` });
          const row = (await page.locator('[data-track-controls]').first().boundingBox())!;
          const draggedRow = page.locator('[data-track-drag-source]');
          const otherRow = page.locator('[data-track-row]').nth(to);
          await dragBy(page, grip, 0, (row.height + 10) * (to - from));
          // The preview has them the other way round.
          await expect
            .poll(async () => {
              const [dragged, other] = [
                await draggedRow.boundingBox(),
                await otherRow.boundingBox(),
              ];
              return Math.sign(dragged!.y - other!.y);
            })
            .toBe(to - from);
          if (end !== 'dropped') await page.keyboard.press('Escape');
          await page.mouse.up();
          await expect(page.locator('[data-dnd-dragging]')).toHaveCount(0);
          await expect.poll(names).toEqual(end === 'dropped' ? swapped : before);
          await expect(grip).toBeFocused();
        });
      }
    }
  });
});

test.describe(
  'The focus after a drag in <daw-editor>',
  { tag: ['@webcomponents', '@accessibility'] },
  () => {
    test('a clip move leaves it on the clip', async ({ page }) => {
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
      await page.getByRole('slider', { name: 'Pan, Kick' }).focus();
      await dragBy(page, header, 30);
      await page.mouse.up();
      await expect(page.getByRole('option').last()).toBeFocused();
    });
  }
);
