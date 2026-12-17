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

/** A rest look and the handle's left edge, to compare before and after. */
function restOf(handle: Locator) {
  return handle.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      borderColor: style.borderLeftColor,
      borderWidth: style.borderLeftWidth,
      x: Math.round(element.getBoundingClientRect().x),
    };
  });
}

/**
 * A touch press of another pointer on another handle while the mouse presses
 * or drags the first: one gesture at a time, as dnd-kit runs one drag. The
 * second pointer starts nothing and moves nothing, the first gesture ends on
 * its own release, and neither handle keeps a pressed or dragged look.
 */
async function checkSecondPointer(page: Page, first: Locator, second: Locator, drag: boolean) {
  await page.mouse.move(0, 0);
  const restFirst = await restOf(first);
  const restSecond = await restOf(second);
  await first.scrollIntoViewIfNeeded();
  const box = (await first.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const box2 = (await second.boundingBox())!;
  const x2 = box2.x + box2.width / 2;
  const y2 = box2.y + box2.height / 2;
  const touch = (type: string, cx: number) =>
    second.evaluate(
      (element, [kind, px, py]) => {
        const init = {
          pointerId: 7,
          isPrimary: false,
          pointerType: 'touch',
          bubbles: true,
          composed: true,
          clientX: px as number,
          clientY: py as number,
          button: 0,
          buttons: kind === 'pointerup' ? 0 : 1,
        };
        element.dispatchEvent(new PointerEvent(kind as string, init));
        if (kind !== 'pointerdown') {
          // where each editor listens during a gesture: dawcore's timeline
          // (it captures the pointer), dnd-kit's document listeners
          const editor = document.querySelector('daw-editor');
          editor?.shadowRoot
            ?.querySelector('.timeline')
            ?.dispatchEvent(new PointerEvent(kind as string, init));
          document.dispatchEvent(new PointerEvent(kind as string, init));
        }
      },
      [type, cx, y2]
    );

  await page.mouse.move(x, y);
  await page.mouse.down();
  if (drag) await page.mouse.move(x - 16, y, { steps: 8 });
  await touch('pointerdown', x2);
  await touch('pointermove', x2 - 30);
  await page.mouse.move(x - 24, y, { steps: 4 });
  await page.mouse.up();
  await touch('pointerup', x2 - 30);
  await page.mouse.move(0, 0);

  // The first handle was trimmed by the mouse alone; the second did not move.
  await expect.poll(async () => (await restOf(first)).x).toBe(restFirst.x - 24);
  expect(await restOf(second)).toEqual(restSecond);
  // Neither keeps a pressed or dragged look (polled: the colour transitions).
  await expect
    .poll(async () => ({ ...(await restOf(first)), x: 0 }))
    .toEqual({ ...restFirst, x: 0 });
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

  for (const drag of [false, true]) {
    test(`a second pointer during a ${drag ? 'drag' : 'press'} starts nothing and leaves nothing pressed`, async ({
      page,
      baseURL,
    }) => {
      await page.goto(`${baseURL}/examples/multi-clip`);
      await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
      const handles = page.locator('[data-boundary-edge="left"]');
      await expect(handles.nth(2)).toBeVisible();
      await checkSecondPointer(page, handles.nth(1), handles.nth(2), drag);
    });
  }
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

  for (const drag of [false, true]) {
    test(`a second pointer during a ${drag ? 'drag' : 'press'} starts nothing and leaves nothing pressed`, async ({
      page,
    }) => {
      await page.goto(`${DAWCORE_BASE}/multiclip.html`);
      const handles = page.locator('daw-editor .clip-boundary[data-boundary-edge="left"]');
      await expect(handles.nth(2)).toBeVisible({ timeout: 30000 });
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
      await checkSecondPointer(page, handles.nth(1), handles.nth(2), drag);
      await expect(
        page.locator('daw-editor .clip-boundary.pressed, daw-editor .clip-boundary.dragging')
      ).toHaveCount(0);
    });
  }
});
