/**
 * dawcore annotation lane height (#975): <daw-annotation-track height> sets
 * the height of its lane and of its controls-column row, and the tracks and
 * the beats grid start below the sum of the lanes. A change after the track
 * connected redraws at once (the editor does not observe the attributes).
 *
 * Geometry, so it runs in a browser: happy-dom has no layout, and the unit
 * tests (daw-editor-annotation-lane-height.test.ts) check inline styles only.
 *
 * Runs against the dawcore-native Vite example (started by
 * `playwright.config.ts`, port 5273 by default; see dawcore-spectrogram.spec.ts).
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/** The page's <daw-track> count (examples/dawcore-native/beats-grid.html). */
const TRACK_COUNT = 7;

interface EditorProbe extends HTMLElement {
  engine?: { getState(): { tracks: unknown[] } };
  _arrangement: { sources: { getSnapshot(): { isLoading: boolean } } };
  update(changed: unknown): void;
}

/**
 * Wait until every track entered, every source settled and the editor has
 * rendered nothing for 300 ms. A render left from loading would draw an
 * attribute change on its own, so a test of "the change redraws" needs a
 * quiet editor to be able to fail.
 */
async function waitForQuietEditor(page: Page): Promise<void> {
  await page.waitForFunction(
    (count) => {
      const editor = document.getElementById('editor') as EditorProbe | null;
      return (
        !!editor?.engine &&
        editor.engine.getState().tracks.length === count &&
        !editor._arrangement.sources.getSnapshot().isLoading
      );
    },
    TRACK_COUNT,
    { timeout: 30000 }
  );
  await page.evaluate(() => {
    const editor = document.getElementById('editor') as EditorProbe;
    const w = window as unknown as { __lastEditorRender: number };
    w.__lastEditorRender = performance.now();
    const update = editor.update.bind(editor);
    editor.update = (changed) => {
      w.__lastEditorRender = performance.now();
      update(changed);
    };
  });
  await page.waitForFunction(
    () =>
      performance.now() - (window as unknown as { __lastEditorRender: number }).__lastEditorRender >
      300,
    undefined,
    { timeout: 30000 }
  );
}

interface Geometry {
  lanes: number[];
  spacers: number[];
  gridTop: number;
  firstTrackRowTop: number;
  firstControlsRowTop: number;
}

/** Heights and offsets (px, rounded) measured from the timeline's and the controls column's tops. */
function measure(page: Page): Promise<Geometry> {
  return page.evaluate(() => {
    const root = document.getElementById('editor')!.shadowRoot!;
    const height = (el: Element) => Math.round(el.getBoundingClientRect().height);
    const timelineTop = root.querySelector('.timeline')!.getBoundingClientRect().top;
    const columnTop = root.querySelector('.controls-column')!.getBoundingClientRect().top;
    const topIn = (selector: string, from: number) =>
      Math.round(root.querySelector(selector)!.getBoundingClientRect().top - from);
    return {
      lanes: [...root.querySelectorAll('.annotation-lane')].map(height),
      spacers: [...root.querySelectorAll('.annotation-lane-spacer')].map(height),
      gridTop: topIn('daw-grid', timelineTop),
      firstTrackRowTop: topIn('.track-row', timelineTop),
      firstControlsRowTop: topIn('.controls-row', columnTop),
    };
  });
}

/** Every row below the lanes starts at `top`. */
function below(top: number) {
  return { gridTop: top, firstTrackRowTop: top, firstControlsRowTop: top };
}

test.describe('dawcore annotation lane height', { tag: ['@webcomponents', '@annotations'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${BASE}/beats-grid.html`);
    await page.waitForFunction(() => {
      const root = document.getElementById('editor')?.shadowRoot;
      return Boolean(
        root?.querySelector('.annotation-lane') &&
          root.querySelector('.track-row') &&
          root.querySelector('.controls-row') &&
          root.querySelector('daw-grid')
      );
    });
    await waitForQuietEditor(page);
  });

  test('a lane is 32 px without the attribute, and the default is not written', async ({
    page,
  }) => {
    expect(await measure(page)).toEqual({ lanes: [32], spacers: [32], ...below(32) });
    const attribute = await page.evaluate(() =>
      document.querySelector('daw-annotation-track')!.getAttribute('height')
    );
    expect(attribute).toBeNull();
  });

  test('a height set after load moves the lane, its row and everything below it', async ({
    page,
  }) => {
    await page.evaluate(() =>
      document.querySelector('daw-annotation-track')!.setAttribute('height', '60')
    );
    await expect.poll(() => measure(page)).toEqual({ lanes: [60], spacers: [60], ...below(60) });
  });

  test('each lane has its own height; the rows below start at their sum', async ({ page }) => {
    await page.evaluate(() => {
      const second = document.createElement('daw-annotation-track');
      second.setAttribute('height', '44');
      second.innerHTML = '<daw-annotation start="0" end="2">B</daw-annotation>';
      const first = document.querySelector('daw-annotation-track')!;
      first.setAttribute('height', '20');
      first.after(second);
    });
    await expect
      .poll(() => measure(page))
      .toEqual({ lanes: [20, 44], spacers: [20, 44], ...below(64) });
  });

  test('a height that is not a number above 0 draws 32 and warns', async ({ page }) => {
    const warnings: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'warning' && m.text().includes('daw-annotation-track: height')) {
        warnings.push(m.text());
      }
    });
    await page.evaluate(() =>
      document.querySelector('daw-annotation-track')!.setAttribute('height', '60')
    );
    await expect.poll(() => measure(page)).toEqual({ lanes: [60], spacers: [60], ...below(60) });
    await page.evaluate(() =>
      document.querySelector('daw-annotation-track')!.setAttribute('height', 'abc')
    );
    await expect.poll(() => measure(page)).toEqual({ lanes: [32], spacers: [32], ...below(32) });
    expect(warnings).toHaveLength(1);
  });

  test('an empty editor does not scroll by the height of its lanes', async ({ page }) => {
    await page.evaluate(() => {
      document.querySelectorAll('daw-track').forEach((track) => track.remove());
      document.querySelector('daw-annotation-track')!.setAttribute('height', '120');
    });
    const overflow = () =>
      page.evaluate(() => {
        const root = document.getElementById('editor')!.shadowRoot!;
        const area = root.querySelector('.scroll-area')!;
        return {
          rows: root.querySelectorAll('.track-row').length,
          lane: Math.round(root.querySelector('.annotation-lane')!.getBoundingClientRect().height),
          overflow: area.scrollHeight - area.clientHeight,
        };
      });
    await expect.poll(overflow).toEqual({ rows: 0, lane: 120, overflow: 0 });
    // Taller than the area (which grows with it), then shorter again: the
    // area shrinks back after the render, and the grid must follow it.
    await page.evaluate(() =>
      document.querySelector('daw-annotation-track')!.setAttribute('height', '300')
    );
    await expect.poll(overflow).toEqual({ rows: 0, lane: 300, overflow: 0 });
    await page.evaluate(() =>
      document.querySelector('daw-annotation-track')!.setAttribute('height', '32')
    );
    await expect.poll(overflow).toEqual({ rows: 0, lane: 32, overflow: 0 });
  });

  test('a lane that grows and shrinks before the next frame leaves no overflow', async ({
    page,
  }) => {
    await page.evaluate(() => {
      document.querySelectorAll('daw-track').forEach((track) => track.remove());
    });
    const state = () =>
      page.evaluate(() => {
        const root = document.getElementById('editor')!.shadowRoot!;
        const area = root.querySelector('.scroll-area')!;
        return {
          rows: root.querySelectorAll('.track-row').length,
          lane: Math.round(root.querySelector('.annotation-lane')!.getBoundingClientRect().height),
          overflow: area.scrollHeight - area.clientHeight,
        };
      });
    await expect.poll(state).toEqual({ rows: 0, lane: 32, overflow: 0 });
    // Both changes in one task, each rendered and laid out, with no frame in
    // between: no ResizeObserver callback runs between the two renders, so the
    // editor never hears of the 300 px area the second render was drawn in.
    await page.evaluate(async () => {
      const editor = document.getElementById('editor') as HTMLElement & {
        updateComplete: Promise<boolean>;
      };
      const track = document.querySelector('daw-annotation-track') as HTMLElement & {
        updateComplete: Promise<boolean>;
      };
      const area = editor.shadowRoot!.querySelector('.scroll-area')!;
      for (const height of ['300', '32']) {
        track.setAttribute('height', height);
        await track.updateComplete;
        await editor.updateComplete;
        void area.clientHeight;
      }
    });
    await expect.poll(state).toEqual({ rows: 0, lane: 32, overflow: 0 });
    // The overflowing state is stable once reached: look again after the
    // frames in which a late render would have run.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    );
    expect(await state()).toEqual({ rows: 0, lane: 32, overflow: 0 });
  });

  test('a name changed after load shows in the controls-column row', async ({ page }) => {
    await page.evaluate(() =>
      document.querySelector('daw-annotation-track')!.setAttribute('name', 'Renamed')
    );
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.getElementById('editor')!.shadowRoot!.querySelector('.annotation-lane-name')!
              .textContent
        )
      )
      .toBe('Renamed');
  });
});
