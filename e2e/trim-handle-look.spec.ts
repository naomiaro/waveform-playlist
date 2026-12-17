/**
 * #818: a clip's trim handle looks the same in both editors. Under the
 * pointer it draws a line of core's CLIP_BOUNDARY_LINE_WIDTH on the clip's
 * edge, and once a drag has started (past the drag threshold, not on a bare
 * press) the same line at CLIP_BOUNDARY_DRAG_LINE_WIDTH. Nothing else is
 * drawn (the background stays transparent), and the wider line does not
 * grow the handle's box: its hit area stays the same.
 *
 * The React half runs against the Docusaurus multi-clip page, the dawcore
 * half against the dawcore-native Vite example (see dawcore-spectrogram.spec.ts).
 */
import { test, expect, type Locator, type Page } from '@playwright/test';

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const LINE = '2px';
const DRAG_LINE = '4px';
const TRANSPARENT = 'rgba(0, 0, 0, 0)';

interface Look {
  border: string;
  background: string;
  width: number;
}

function lookOf(handle: Locator): Promise<Look> {
  return handle.evaluate((element) => {
    const style = getComputedStyle(element);
    const edge = element.getAttribute('data-boundary-edge') === 'right' ? 'Right' : 'Left';
    return {
      border: style[`border${edge}Width` as 'borderLeftWidth'],
      background: style.backgroundColor,
      width: element.getBoundingClientRect().width,
    };
  });
}

/** Hover, press, drag and release one handle; checks each state's look. */
async function checkHandle(page: Page, handle: Locator) {
  await handle.scrollIntoViewIfNeeded();
  const box = (await handle.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  await page.mouse.move(x, y);
  await expect
    .poll(() => lookOf(handle))
    .toEqual({
      border: LINE,
      background: TRANSPARENT,
      width: box.width,
    });

  // A press that has not started a drag keeps the hover look.
  await page.mouse.down();
  await page.waitForTimeout(200);
  expect(await lookOf(handle)).toEqual({ border: LINE, background: TRANSPARENT, width: box.width });

  // Past the drag threshold: the wider line, the same box.
  await page.mouse.move(x - 16, y, { steps: 8 });
  await expect
    .poll(() => lookOf(handle))
    .toEqual({
      border: DRAG_LINE,
      background: TRANSPARENT,
      width: box.width,
    });

  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.mouse.move(0, 0);
  await expect.poll(async () => (await lookOf(handle)).border).not.toBe(DRAG_LINE);
}

test.describe('React: the trim handle look (#818)', { tag: '@react' }, () => {
  test('a line on hover and on a press, a wider line once dragged, no band, the same box', async ({
    page,
    baseURL,
  }) => {
    await page.goto(`${baseURL}/examples/multi-clip`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
    // A left handle of a clip that does not start at 0, so it can move left.
    const handle = page.locator('[data-boundary-edge="left"]').nth(1);
    await expect(handle).toBeVisible();
    await checkHandle(page, handle);
  });
});

test.describe('dawcore: the trim handle look (#818)', { tag: '@webcomponents' }, () => {
  test('a line on hover and on a press, a wider line once dragged, no band, the same box', async ({
    page,
  }) => {
    await page.goto(`${DAWCORE_BASE}/multiclip.html`);
    const handle = page.locator('daw-editor .clip-boundary[data-boundary-edge="left"]').nth(1);
    await expect(handle).toBeVisible({ timeout: 30000 });
    await page.waitForFunction(
      () =>
        !(
          document.querySelector('daw-editor') as unknown as {
            _arrangement?: { sources: { getSnapshot(): { isLoading: boolean } } };
          } | null
        )?._arrangement?.sources.getSnapshot().isLoading,
      undefined,
      { timeout: 30000 }
    );
    await checkHandle(page, handle);
  });
});
