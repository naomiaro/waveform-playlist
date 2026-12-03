/**
 * dawcore: `<daw-track-grip>` (#484). Real pointer input in Chromium; the
 * unit tests (daw-track-action-buttons.test.ts) drive the handlers directly.
 *
 * - A grip anywhere on the page drags its track's row: the target follows
 *   the pointer's movement, not the pointer's place.
 * - A grip removed while its drag is in progress (a framework re-render)
 *   gets no pointerup: it cancels the drag, and the next grab works.
 *
 * Runs against the dawcore-native Vite example (see dawcore-spectrogram.spec.ts);
 * multiclip.html is the example with `track-reordering`.
 */
import { test, expect, type Page, type Locator } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const TRACK_COUNT = 7;
/** Past the next row's midpoint by this much: the drop lands one row down. */
const MARGIN = 8;

interface EditorProbe {
  shadowRoot: ShadowRoot | null;
  tracks: Array<{ trackId: string; name: string }>;
  engine: { getState(): { tracks: ReadonlyArray<unknown> } } | null;
}

type Box = { x: number; y: number; width: number; height: number };

const trackNames = (page: Page) =>
  page.evaluate(() =>
    (document.querySelector('daw-editor') as unknown as EditorProbe).tracks.map((t) => t.name)
  );

/**
 * The editor's controls rows (locators pierce its shadow root), in the
 * arrangement's order: the `.controls-row` wrappers, which a drag translates.
 */
const rows = (page: Page) => page.locator('daw-editor .controls-row');

async function boxOf(el: Locator): Promise<Box> {
  await expect(el).toBeVisible();
  let box: Box | null = null;
  await expect(async () => {
    box = await el.boundingBox();
    expect(box).toBeTruthy();
  }).toPass({ timeout: 5000 });
  return box!;
}

/**
 * Press `grip`'s centre and move the held pointer down until the dragged
 * row's anchor is past the next row's midpoint. The anchor is the press
 * point when it lies in the dragged row, else the row's centre (a grip
 * outside the controls column): `TrackReorderHandler`.
 */
async function dragDownOneRow(page: Page, grip: Locator, rowIndex: number): Promise<void> {
  // page.mouse does not scroll: read every box after the last scroll.
  await grip.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const g = await boxOf(grip);
  const dragged = await boxOf(rows(page).nth(rowIndex));
  const next = await boxOf(rows(page).nth(rowIndex + 1));
  const x = g.x + g.width / 2;
  const y = g.y + g.height / 2;
  const inRow = y >= dragged.y && y <= dragged.y + dragged.height;
  const anchor = inRow ? y : dragged.y + dragged.height / 2;
  const dy = next.y + next.height / 2 + MARGIN - anchor;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy, { steps: 10 });
}

test.describe('dawcore: <daw-track-grip> (#484)', { tag: '@webcomponents' }, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${BASE}/multiclip.html`);
    await page.waitForFunction(
      (count) => {
        const editor = document.querySelector('daw-editor') as unknown as EditorProbe | null;
        return (
          !!editor?.engine &&
          editor.engine.getState().tracks.length === count &&
          (editor.shadowRoot?.querySelectorAll('daw-track-controls').length ?? 0) === count
        );
      },
      TRACK_COUNT,
      { timeout: 30000 }
    );
  });

  test('a grip on the page, outside the editor, drags its track down one row', async ({ page }) => {
    const order = await trackNames(page);
    await page.evaluate(() => {
      const editor = document.querySelector('daw-editor') as unknown as EditorProbe & Element;
      const grip = document.createElement('daw-track-grip') as HTMLElement & {
        trackId: string;
        editor: Element;
      };
      grip.id = 'page-grip';
      grip.trackId = editor.tracks[0].trackId;
      grip.editor = editor;
      // Fixed, not in the page flow: the example's event log (#log, below the
      // editor) keeps growing while tracks load, and pushed a grip appended to
      // <body> down between its measurement and the press (missed in about 1
      // run in 5 with 8 workers). The rows' distances do not change with a scroll.
      // At the top of the viewport, far from row 0's centre: a target taken
      // from the press point instead of the row's centre lands on another row.
      grip.style.cssText = 'position: fixed; left: 24px; top: 0;';
      document.body.append(grip);
    });
    const grip = page.locator('#page-grip');
    await expect(grip.locator('button')).toBeEnabled();

    await dragDownOneRow(page, grip, 0);
    await page.mouse.up();

    await expect.poll(() => trackNames(page)).toEqual([order[1], order[0], ...order.slice(2)]);
  });

  test('the strip grip removed mid-drag: the release moves nothing, and the next drag works', async ({
    page,
  }) => {
    const order = await trackNames(page);
    await dragDownOneRow(page, rows(page).nth(0).locator('daw-track-grip'), 0);
    // A framework re-render: the captured grip leaves the page with the button held.
    await page.evaluate(() => {
      const editor = document.querySelector('daw-editor') as unknown as EditorProbe;
      const strip = editor.shadowRoot!.querySelector('daw-track-controls')!;
      strip.shadowRoot!.querySelector('daw-track-grip')!.remove();
    });
    await page.mouse.up();
    // The drag was cancelled: the row is back in place (a wedged drag keeps it moved).
    await expect
      .poll(() =>
        rows(page)
          .nth(0)
          .evaluate((el) => (el as HTMLElement).style.transform)
      )
      .toBe('');
    await page.waitForTimeout(300);
    expect(await trackNames(page)).toEqual(order);

    await dragDownOneRow(page, rows(page).nth(1).locator('daw-track-grip'), 1);
    await page.mouse.up();
    await expect
      .poll(() => trackNames(page))
      .toEqual([order[0], order[2], order[1], ...order.slice(3)]);
  });
});
