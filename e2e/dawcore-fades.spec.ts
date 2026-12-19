/**
 * #1267: `<daw-editor fades>` draws each clip's fades, as React's
 * `<WaveformFades />` does: an SVG per fade inside the clip, the fade-in on
 * its left edge and the fade-out on its right edge, below the header, a
 * see-through fill above the curve and a 1 px line along it. A trim
 * shorter than the fades draws them shortened while it is dragged, and the
 * fade-out stays on the clip's edge.
 *
 * Runs against the dawcore-native Vite example (multiclip.html: its Bass
 * clip has a 2 s fade-in and a 3 s sCurve fade-out).
 */
import { test, expect, type Page } from '@playwright/test';

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

async function openMulticlip(page: Page) {
  await page.goto(`${DAWCORE_BASE}/multiclip.html`);
  await page.waitForFunction(
    () => {
      const editor = document.querySelector('daw-editor') as unknown as {
        shadowRoot: ShadowRoot | null;
        arrangement?: { sources: { getSnapshot(): { isLoading: boolean } } };
      } | null;
      return (
        !!editor?.arrangement &&
        !editor.arrangement.sources.getSnapshot().isLoading &&
        (editor.shadowRoot?.querySelectorAll('svg.clip-fade').length ?? 0) >= 2
      );
    },
    undefined,
    { timeout: 60_000 }
  );
}

/** Each fade drawing of the Bass clip: its box against the clip's, and what it draws. */
function bassFades(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector('daw-editor')!.shadowRoot!;
    const row = [...root.querySelectorAll<HTMLElement>('.track-row')].find((r) =>
      r.querySelector('svg.clip-fade[data-fade="out"]')
    )!;
    const clip = row.querySelector<HTMLElement>('.clip-container')!;
    const header = clip.querySelector<HTMLElement>('.clip-header')!;
    const c = clip.getBoundingClientRect();
    return [...clip.querySelectorAll<SVGSVGElement>('svg.clip-fade')].map((svg) => {
      const r = svg.getBoundingClientRect();
      const curve = svg.querySelector('.fade-curve')!;
      return {
        side: svg.dataset.fade,
        fromLeft: Math.round(r.left - c.left),
        fromRight: Math.round(c.right - r.right),
        belowHeader: Math.round(r.top - header.getBoundingClientRect().bottom),
        width: r.width,
        clipWidth: c.width,
        hidden: svg.getAttribute('aria-hidden'),
        curvePoints: (curve.getAttribute('d') ?? '').split(' L ').length,
        stroke: getComputedStyle(curve).stroke,
        strokeWidth: getComputedStyle(curve).strokeWidth,
        fill: getComputedStyle(svg.querySelector('.fade-area')!).fill,
      };
    });
  });
}

test.describe('dawcore: fade drawings (#1267)', { tag: '@webcomponents' }, () => {
  test('each fade is drawn on its edge of the clip, below the header, with a fill and a line', async ({
    page,
  }) => {
    await openMulticlip(page);
    const [fadeIn, fadeOut] = await bassFades(page);
    expect(fadeIn.side).toBe('in');
    expect(fadeOut.side).toBe('out');
    expect(fadeIn.fromLeft).toBe(0);
    expect(fadeOut.fromRight).toBe(0);
    for (const fade of [fadeIn, fadeOut]) {
      // At the header's height, as the channels: its 1 px border is drawn over it.
      expect(Math.abs(fade.belowHeader)).toBeLessThanOrEqual(1);
      expect(fade.hidden).toBe('true');
      expect(fade.curvePoints).toBeGreaterThan(20);
      // The default line is the trim handle's colour, the fill see-through.
      expect(fade.stroke).toBe('rgb(173, 96, 32)');
      expect(fade.strokeWidth).toBe('1px');
      expect(fade.fill).toBe('rgba(200, 100, 80, 0.5)');
    }
    // 3 s against 2 s.
    expect(fadeOut.width / fadeIn.width).toBeCloseTo(1.5, 1);
  });

  test('a trim shorter than both fades draws them shortened, the fade-out on the edge', async ({
    page,
  }) => {
    await openMulticlip(page);
    const [fadeIn, fadeOut] = await bassFades(page);
    const handle = page
      .locator('daw-editor .clip-container')
      .filter({ has: page.locator('svg.clip-fade[data-fade="out"]') })
      .first()
      .locator('.clip-boundary[data-boundary-edge="right"]');
    await handle.scrollIntoViewIfNeeded();
    const box = (await handle.boundingBox())!;
    const y = box.y + box.height / 2;
    // Leave about 3 s of the clip: under the 5 s of the two fades together.
    const pxPerSecond = (fadeIn.width + fadeOut.width) / 5;
    const target = box.x + box.width - (fadeIn.clipWidth - 3 * pxPerSecond);
    await page.mouse.move(box.x + box.width - 2, y);
    await page.mouse.down();
    await page.mouse.move(target, y, { steps: 10 });
    await expect(async () => {
      const [during, duringOut] = await bassFades(page);
      expect(during.width).toBeLessThan(fadeIn.width - 5);
      expect(duringOut.width).toBeLessThan(fadeOut.width - 5);
      expect(duringOut.fromRight).toBe(0);
      expect(during.width + duringOut.width).toBeLessThanOrEqual(during.clipWidth + 1);
    }).toPass({ timeout: 5_000 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
  });
});
