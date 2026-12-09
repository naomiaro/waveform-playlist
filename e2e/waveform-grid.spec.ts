/**
 * The timeline grid of both editors, switched by each example's "Grid"
 * checkbox, in both scale modes.
 *
 * React (`/examples/beats-and-bars`): `<WaveformGrid />` inside
 * `<WaveformTracks>` draws line elements under the rows in
 * `[data-waveform-grid]`; the checkbox renders the marker or leaves it out.
 *
 * dawcore (`beats-grid.html`): the checkbox sets the editor's `grid`
 * property; while the grid is drawn the shadow root holds a `<daw-grid>` with
 * line elements and the timeline carries the class `grid-drawn`.
 */
import { test, expect, type Page } from '@playwright/test';

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

type ScaleMode = 'beats' | 'temporal';
const SCALE_MODES: readonly ScaleMode[] = ['beats', 'temporal'];

// --- React ---------------------------------------------------------------

async function openReact(page: Page, baseURL: string | undefined) {
  await page.goto(`${baseURL}/examples/beats-and-bars`);
  await expect(page.locator('[data-waveform-state="ready"]')).toBeVisible({ timeout: 60_000 });
}

/**
 * How many grid lines are painted: a 1 px left border as tall as the grid,
 * in a colour that is not transparent.
 */
async function paintedGridLines(page: Page): Promise<number> {
  return page.evaluate(() => {
    const grid = document.querySelector('[data-waveform-grid]');
    if (!grid) return 0;
    const height = grid.getBoundingClientRect().height;
    return [...grid.querySelectorAll('[data-grid-line]')].filter((line) => {
      const style = getComputedStyle(line);
      return (
        line.getBoundingClientRect().height === height &&
        height > 0 &&
        style.borderLeftWidth === '1px' &&
        style.borderLeftStyle === 'solid' &&
        style.borderLeftColor !== 'rgba(0, 0, 0, 0)'
      );
    }).length;
  });
}

test.describe('React timeline grid', { tag: '@react' }, () => {
  for (const mode of SCALE_MODES) {
    test(`the Grid checkbox draws and removes the grid, ${mode} scale`, async ({
      page,
      baseURL,
    }) => {
      await openReact(page, baseURL);
      await page.getByRole('combobox', { name: 'Scale' }).selectOption(mode);
      const checkbox = page.getByRole('checkbox', { name: 'Grid', exact: true });
      const grid = page.locator('[data-waveform-grid]');

      // On by default: a grid with painted lines.
      await expect(checkbox).toBeChecked();
      await expect(grid).toHaveCount(1);
      await expect.poll(() => paintedGridLines(page)).toBeGreaterThan(0);

      await checkbox.uncheck();
      await expect(grid).toHaveCount(0);
      await expect(page.locator('[data-grid-line]')).toHaveCount(0);

      await checkbox.check();
      await expect(grid).toHaveCount(1);
      await expect.poll(() => paintedGridLines(page)).toBeGreaterThan(0);
    });
  }
});

// --- dawcore ---------------------------------------------------------------

interface EditorProbe extends HTMLElement {
  engine: unknown;
  grid: boolean;
  scaleMode: ScaleMode;
  arrangement: {
    getTracks(): { id: string }[];
    sources: { getSnapshot(): { isLoading: boolean } };
  };
}

async function openDawcore(page: Page) {
  await page.goto(`${DAWCORE_BASE}/beats-grid.html`);
  await page.waitForFunction(
    () => {
      const editor = document.querySelector('daw-editor') as EditorProbe | null;
      if (!editor?.engine || !editor.arrangement) return false;
      const ids = new Set(editor.arrangement.getTracks().map((t) => t.id));
      const declared = [...editor.querySelectorAll('daw-track')] as unknown as {
        trackId: string;
      }[];
      return (
        declared.every((t) => ids.has(t.trackId)) &&
        !editor.arrangement.sources.getSnapshot().isLoading
      );
    },
    null,
    { timeout: 60_000 }
  );
}

/** What the editor's shadow root shows of the grid. */
async function dawcoreGridState(page: Page) {
  return page.evaluate(() => {
    const editor = document.querySelector('daw-editor') as EditorProbe;
    const root = editor.shadowRoot;
    return {
      property: editor.grid,
      gridElements: root?.querySelectorAll('daw-grid').length ?? 0,
      hasLines:
        (root?.querySelector('daw-grid')?.shadowRoot?.querySelectorAll('.line').length ?? 0) > 0,
      gridDrawnClass: root?.querySelector('.timeline')?.classList.contains('grid-drawn') ?? false,
    };
  });
}

test.describe('dawcore timeline grid', { tag: '@webcomponents' }, () => {
  for (const mode of SCALE_MODES) {
    test(`the Grid checkbox adds and removes daw-grid, ${mode} scale`, async ({ page }) => {
      await openDawcore(page);
      await page.getByRole('combobox', { name: 'Scale' }).selectOption(mode);
      await expect
        .poll(() =>
          page.evaluate(() => (document.querySelector('daw-editor') as EditorProbe).scaleMode)
        )
        .toBe(mode);
      const checkbox = page.getByRole('checkbox', { name: 'Grid', exact: true });

      await expect(checkbox).toBeChecked();
      await expect
        .poll(() => dawcoreGridState(page))
        .toEqual({ property: true, gridElements: 1, hasLines: true, gridDrawnClass: true });

      await checkbox.uncheck();
      await expect
        .poll(() => dawcoreGridState(page))
        .toEqual({ property: false, gridElements: 0, hasLines: false, gridDrawnClass: false });

      await checkbox.check();
      await expect
        .poll(() => dawcoreGridState(page))
        .toEqual({ property: true, gridElements: 1, hasLines: true, gridDrawnClass: true });
    });
  }
});
