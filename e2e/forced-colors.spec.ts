/**
 * #1140: in forced colours (a high-contrast theme) the browser replaces the
 * colours of elements but not what a canvas draws, and it gives an element's
 * background the page colour. Before, the React waveform was white bars on the
 * forced white page, dawcore's bars were 2.57:1, the beats grid was invisible,
 * and the playhead, the selection and React's loop region disappeared.
 *
 * Both editors now draw in core's `FORCED_SYSTEM_COLORS`: the bars and notes
 * in CanvasText, the grid's line elements in GrayText (minor dashed), the playhead, the selection and the
 * loop region in Highlight, the selection's edges solid and the loop region's
 * dashed. The fades of both editors (SVG, whose fill Chromium does not
 * force) take a see-through GrayText fill and a GrayText line along the
 * curve. The expected
 * colours are resolved in the page (a probe element per system colour), so
 * the test holds in either palette.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';

const REACT_TAGS = { tag: ['@react', '@accessibility'] };
const WEBCOMPONENTS_TAGS = { tag: ['@webcomponents', '@accessibility'] };

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

const SCHEMES = ['light', 'dark'] as const;

/** Share of a canvas's drawn pixels that must be the expected colour (edges may blend). */
const MIN_SHARE = 0.99;

/** The computed colour of a system colour keyword, as an element in forced colours gets it. */
async function systemColor(page: Page, keyword: string): Promise<string> {
  return page.evaluate((kw) => {
    const probe = document.createElement('div');
    probe.style.cssText = `forced-color-adjust: none; color: ${kw}`;
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, keyword);
}

/** `rgb(…)`/`rgba(…)` to its three channels. */
const rgbOf = (css: string) => (css.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number).join(',');

/**
 * Where the canvases are: `selector` in the document, or, with `editorPart`,
 * the canvases in the shadow root of each such element inside `<daw-editor>`.
 */
type CanvasPlace = { selector: string } | { editorPart: string };

/**
 * The share of the drawn pixels (alpha at least `minAlpha`, by default any
 * above 0) of the canvases that are `rgb`.
 */
async function drawnShare(page: Page, place: CanvasPlace, rgb: string, minAlpha = 1) {
  return page.evaluate(
    ({ place, rgb, minAlpha }) => {
      const canvases: HTMLCanvasElement[] =
        'selector' in place
          ? [...document.querySelectorAll<HTMLCanvasElement>(place.selector)]
          : [
              ...document
                .querySelector('daw-editor')!
                .shadowRoot!.querySelectorAll(place.editorPart),
            ].flatMap((el) => [...el.shadowRoot!.querySelectorAll('canvas')]);
      let drawn = 0;
      let match = 0;
      for (const canvas of canvases) {
        if (!canvas.width || !canvas.height) continue;
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < minAlpha) continue;
          drawn++;
          if (`${data[i]},${data[i + 1]},${data[i + 2]}` === rgb) match++;
        }
      }
      return { drawn, share: drawn ? match / drawn : 0 };
    },
    { place, rgb, minAlpha }
  );
}

/**
 * How the grid's line and stripe elements are painted: React's under
 * `[data-waveform-grid]`, dawcore's in the shadow root of `<daw-grid>` inside
 * `<daw-editor>`. Each line's left border colour, style and width, by kind,
 * and the number of stripes that are displayed.
 */
async function gridLook(page: Page, editor: 'react' | 'dawcore') {
  return page.evaluate((editor) => {
    const root: ParentNode | null | undefined =
      editor === 'react'
        ? document.querySelector('[data-waveform-grid]')
        : document.querySelector('daw-editor')?.shadowRoot?.querySelector('daw-grid')?.shadowRoot;
    const lines = [...(root?.querySelectorAll<HTMLElement>('[data-grid-line], .line') ?? [])];
    const stripes = [...(root?.querySelectorAll<HTMLElement>('[data-grid-stripe], .stripe') ?? [])];
    const look = (major: boolean) =>
      lines
        .filter(
          (l) => (l.getAttribute('data-grid-line') ?? l.className).includes('major') === major
        )
        .map((l) => {
          const s = getComputedStyle(l);
          return `${s.borderLeftColor} ${s.borderLeftStyle} ${s.borderLeftWidth}`;
        });
    return {
      major: look(true),
      minor: look(false),
      stripesShown: stripes.filter((s) => getComputedStyle(s).display !== 'none').length,
    };
  }, editor);
}

/** Every major line GrayText solid and every other one GrayText dashed, 1 px, no stripe shown. */
async function expectForcedGrid(page: Page, editor: 'react' | 'dawcore', grayText: string) {
  await expect(async () => {
    const { major, minor, stripesShown } = await gridLook(page, editor);
    expect(major.length).toBeGreaterThan(0);
    expect(minor.length).toBeGreaterThan(0);
    expect(new Set(major)).toEqual(new Set([`${grayText} solid 1px`]));
    expect(new Set(minor)).toEqual(new Set([`${grayText} dashed 1px`]));
    expect(stripesShown).toBe(0);
  }).toPass({ timeout: 10_000 });
}

async function forcedPage(page: Page, scheme: (typeof SCHEMES)[number]) {
  await page.emulateMedia({ colorScheme: scheme, forcedColors: 'active' });
}

test.describe('Forced colours: React editor', REACT_TAGS, () => {
  for (const scheme of SCHEMES) {
    test(`waveform, grid, playhead, selection and loop region take system colours, ${scheme} palette`, async ({
      page,
      baseURL,
    }) => {
      await forcedPage(page, scheme);
      await page.goto(`${baseURL}/examples/beats-and-bars`);
      await expect(page.locator('[data-waveform-state="ready"]')).toBeVisible({ timeout: 60_000 });
      const canvasText = await systemColor(page, 'CanvasText');
      const grayText = await systemColor(page, 'GrayText');
      const highlight = await systemColor(page, 'Highlight');

      // The waveform canvases: every drawn pixel is the text colour.
      await expect(async () => {
        const { drawn, share } = await drawnShare(
          page,
          { selector: '[data-scroll-container] canvas[data-index]' },
          rgbOf(canvasText)
        );
        expect(drawn).toBeGreaterThan(1000);
        expect(share).toBeGreaterThanOrEqual(MIN_SHARE);
      }).toPass({ timeout: 10_000 });

      // The grid (the example's Grid checkbox is on): GrayText lines, the
      // major ones solid and the others dashed, and no stripes.
      await expectForcedGrid(page, 'react', grayText);

      // The resting playhead.
      await expect(page.locator('[data-playhead]').first()).toHaveCSS(
        'background-color',
        highlight
      );

      // A selection dragged over the tracks: solid edges of the selection colour.
      const track = page.locator('[data-clip-container]').first();
      await track.scrollIntoViewIfNeeded();
      const box = (await track.boundingBox())!;
      const y = box.y + box.height / 2;
      await page.mouse.move(box.x + 50, y);
      await page.mouse.down();
      await page.mouse.move(box.x + 200, y, { steps: 5 });
      await page.mouse.up();
      const selection = page.locator('[data-selection]');
      await expect(selection).toHaveCSS('border-left-style', 'solid');
      await expect(selection).toHaveCSS('border-left-color', highlight);
      await expect(selection).toHaveCSS('border-right-style', 'solid');

      // A loop region: the same colour, dashed edges, so the shape tells it apart.
      await page.getByRole('button', { name: /^Loop/ }).click();
      const creator = page.locator('[data-timescale-loop-creator]');
      const strip = (await creator.boundingBox())!;
      const stripY = strip.y + strip.height / 2;
      await page.mouse.move(strip.x + 300, stripY);
      await page.mouse.down();
      await page.mouse.move(strip.x + 500, stripY, { steps: 5 });
      await page.mouse.up();
      await expect(page.locator('[data-loop-region-timescale]')).toBeVisible();
      for (const edge of ['start', 'end']) {
        await expect(async () => {
          const line = await page.locator(`[data-loop-marker-handle="${edge}"]`).evaluate((el) => {
            const cs = getComputedStyle(el, '::before');
            return { style: cs.borderLeftStyle, color: cs.borderLeftColor };
          });
          expect(line).toEqual({ style: 'dashed', color: highlight });
        }).toPass({ timeout: 5_000 });
      }
    });
  }
});

// The fades are SVG paths, whose `fill` Chromium does not force: a stylesheet
// rule gives the faded part a see-through GrayText fill and the curve a solid
// 1 px GrayText line.
test.describe('Forced colours: React fades', REACT_TAGS, () => {
  for (const scheme of SCHEMES) {
    test(`fades take a see-through fill and a line along the curve, ${scheme} palette`, async ({
      page,
      baseURL,
    }) => {
      await forcedPage(page, scheme);
      await page.goto(`${baseURL}/examples/fades`);
      const area = page.locator('[data-fade-area]').first();
      const curve = page.locator('[data-fade-curve]').first();
      await expect(area).toBeAttached({ timeout: 60_000 });
      const grayText = await systemColor(page, 'GrayText');

      await expect(area).toHaveCSS('fill', grayText);
      await expect(area).toHaveCSS('fill-opacity', '0.3');
      await expect(curve).toHaveCSS('stroke', grayText);
      await expect(curve).toHaveCSS('stroke-width', '1px');
      await expect(curve).toHaveCSS('vector-effect', 'non-scaling-stroke');
      await expect(curve).toHaveCSS('fill', 'none');
    });
  }
});

interface EditorProbe extends HTMLElement {
  engine?: unknown;
  arrangement?: {
    getTracks(): { id: string }[];
    sources: { getSnapshot(): { isLoading: boolean } };
  };
  setSelection(start: number, end: number): void;
}

async function openDawcore(page: Page, file: string) {
  await page.goto(`${DAWCORE_BASE}/${file}`);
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

test.describe('Forced colours: dawcore editor', WEBCOMPONENTS_TAGS, () => {
  for (const scheme of SCHEMES) {
    test(`waveform, grid, playhead and selection take system colours, ${scheme} palette`, async ({
      page,
    }) => {
      await forcedPage(page, scheme);
      await openDawcore(page, 'beats-grid.html');
      const canvasText = await systemColor(page, 'CanvasText');
      const grayText = await systemColor(page, 'GrayText');
      const highlight = await systemColor(page, 'Highlight');

      await expect(async () => {
        const waves = await drawnShare(page, { editorPart: 'daw-waveform' }, rgbOf(canvasText));
        expect(waves.drawn).toBeGreaterThan(1000);
        expect(waves.share).toBeGreaterThanOrEqual(MIN_SHARE);
      }).toPass({ timeout: 10_000 });
      await expectForcedGrid(page, 'dawcore', grayText);

      await page.evaluate(() =>
        (document.querySelector('daw-editor') as EditorProbe).setSelection(1, 3)
      );
      await expect(async () => {
        const parts = await page.evaluate(() => {
          const root = document.querySelector('daw-editor')!.shadowRoot!;
          const div = (tag: string) => root.querySelector(tag)?.shadowRoot?.querySelector('div');
          const playhead = div('daw-playhead');
          const selection = div('daw-selection');
          return {
            playhead: playhead ? getComputedStyle(playhead).backgroundColor : null,
            selectionEdge: selection
              ? [
                  getComputedStyle(selection).borderLeftStyle,
                  getComputedStyle(selection).borderLeftColor,
                ]
              : null,
          };
        });
        expect(parts).toEqual({ playhead: highlight, selectionEdge: ['solid', highlight] });
      }).toPass({ timeout: 5_000 });
    });
  }
});

// #1267: dawcore's fades are SVG too: the same see-through GrayText fill and
// GrayText line as React's.
test.describe('Forced colours: dawcore fades', WEBCOMPONENTS_TAGS, () => {
  for (const scheme of SCHEMES) {
    test(`fades take a see-through fill and a line along the curve, ${scheme} palette`, async ({
      page,
    }) => {
      await forcedPage(page, scheme);
      await openDawcore(page, 'multiclip.html');
      const grayText = await systemColor(page, 'GrayText');
      await expect(async () => {
        const look = await page.evaluate(() => {
          const svg = document
            .querySelector('daw-editor')!
            .shadowRoot!.querySelector('svg.clip-fade');
          if (!svg) return null;
          const area = getComputedStyle(svg.querySelector('.fade-area')!);
          const curve = getComputedStyle(svg.querySelector('.fade-curve')!);
          return {
            fill: area.fill,
            fillOpacity: area.fillOpacity,
            stroke: curve.stroke,
            strokeWidth: curve.strokeWidth,
            vectorEffect: curve.vectorEffect,
            curveFill: curve.fill,
          };
        });
        expect(look).toEqual({
          fill: grayText,
          fillOpacity: '0.3',
          stroke: grayText,
          strokeWidth: '1px',
          vectorEffect: 'non-scaling-stroke',
          curveFill: 'none',
        });
      }).toPass({ timeout: 10_000 });
    });
  }
});

/**
 * #1149: a range input drawn with `appearance: none` has its track and thumb
 * as backgrounds, which forced colours paint in the page colour: the track
 * controls' sliders disappeared, in both editors. Both now opt out and draw
 * the track in GrayText and the thumb in CanvasText (core's
 * `FORCED_SYSTEM_COLORS`), the thumb ringed with Canvas.
 *
 * Counted on a screenshot of the input's box with 8 px around it (the thumb
 * is taller than the track, and at either end reaches past the box): the
 * number of pixels exactly in each colour.
 */
async function sliderPixels(
  page: Page,
  box: { x: number; y: number; width: number; height: number },
  colours: string[]
) {
  const png = await page.screenshot({
    clip: { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: box.height + 16 },
  });
  return page.evaluate(
    async ({ src, colours }) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, img.width, img.height).data;
      const counts = colours.map(() => 0);
      for (let i = 0; i < data.length; i += 4) {
        const rgb = `${data[i]},${data[i + 1]},${data[i + 2]}`;
        const at = colours.indexOf(rgb);
        if (at >= 0) counts[at]++;
      }
      return counts;
    },
    { src: `data:image/png;base64,${png.toString('base64')}`, colours }
  );
}

/** Enough pixels of a colour to be a drawn track or thumb (a 12 px thumb has over 100). */
const MIN_SLIDER_PIXELS = 40;

test.describe('Forced colours: React sliders', REACT_TAGS, () => {
  for (const scheme of SCHEMES) {
    test(`the track controls' volume and pan sliders draw their track and thumb, ${scheme} palette`, async ({
      page,
      baseURL,
    }) => {
      await forcedPage(page, scheme);
      await page.goto(`${baseURL}/examples/beats-and-bars`);
      await expect(page.locator('[data-waveform-state="ready"]')).toBeVisible({ timeout: 60_000 });
      const colours = [
        rgbOf(await systemColor(page, 'GrayText')),
        rgbOf(await systemColor(page, 'CanvasText')),
      ];
      for (const word of ['Volume', 'Pan']) {
        const slider = page.getByRole('slider', { name: new RegExp(`^${word}, `) }).first();
        const box = (await slider.boundingBox())!;
        const [track, thumb] = await sliderPixels(page, box, colours);
        expect(track, `${word} track`).toBeGreaterThan(MIN_SLIDER_PIXELS);
        expect(thumb, `${word} thumb`).toBeGreaterThan(MIN_SLIDER_PIXELS);
      }
    });
  }
});

/** The example pages' own controls whose fill is what shows them. */
test.describe('Forced colours: controls of the React example pages', REACT_TAGS, () => {
  for (const scheme of SCHEMES) {
    test(`the MIDI page's switches show their edge, thumb and state, ${scheme} palette`, async ({
      page,
      baseURL,
    }) => {
      await forcedPage(page, scheme);
      await page.goto(`${baseURL}/examples/midi`);
      const control = page.getByRole('switch', { name: 'Auto-scroll' });
      await expect(control).toBeChecked();
      const [text, highlight, highlightText] = [
        rgbOf(await systemColor(page, 'CanvasText')),
        await highlightOver(page, 'Canvas'),
        rgbOf(await systemColor(page, 'HighlightText')),
      ];
      const pixels = async (colours: string[]) =>
        sliderPixels(page, (await control.boundingBox())!, colours);

      const [onTrack, onThumb] = await pixels([highlight, highlightText]);
      expect(onTrack, 'track, on').toBeGreaterThan(MIN_SLIDER_PIXELS);
      expect(onThumb, 'thumb, on').toBeGreaterThan(MIN_SLIDER_PIXELS);

      await control.click();
      await expect(control).not.toBeChecked();
      // Polled: the thumb slides to its other end.
      await expect.poll(async () => (await pixels([text]))[0]).toBeGreaterThan(MIN_SLIDER_PIXELS);
      expect((await pixels([highlight]))[0], 'track, off').toBe(0);
    });

    test(`the effects dialog has an edge, and its sliders a track and thumb, ${scheme} palette`, async ({
      page,
      baseURL,
    }) => {
      await forcedPage(page, scheme);
      await page.goto(`${baseURL}/examples/effects`);
      await expect(page.locator('[data-waveform-state="ready"]')).toBeVisible({ timeout: 60_000 });
      const colours = [
        rgbOf(await systemColor(page, 'GrayText')),
        rgbOf(await systemColor(page, 'CanvasText')),
      ];
      const expectDrawn = async (slider: Locator) => {
        await slider.scrollIntoViewIfNeeded();
        const [track, thumb] = await sliderPixels(page, (await slider.boundingBox())!, colours);
        expect(track, 'track').toBeGreaterThan(MIN_SLIDER_PIXELS);
        expect(thumb, 'thumb').toBeGreaterThan(MIN_SLIDER_PIXELS);
      };
      await expectDrawn(page.getByRole('slider', { name: 'Reverb Mix' }));

      await page.getByRole('button', { name: 'FX 1' }).first().click();
      const dialog = page.getByRole('dialog');
      await expectDrawn(dialog.getByRole('slider').first());
      const box = (await dialog.boundingBox())!;
      const edge = { x: box.x + 20, y: box.y - 4, width: 100, height: 4 };
      const [, line] = await sliderPixels(page, edge, colours);
      expect(line, 'edge').toBeGreaterThanOrEqual(100);
    });
  }
});

/**
 * #1110: BaseSelect draws its arrow with gradients in the theme's text colour
 * (an image could not follow a var() theme), and forced colours drop a
 * background image that is not a url(): the select opts out and draws the
 * arrow in CanvasText. Counted on a screenshot of the arrow's area, inside the
 * border and right of the text (BaseSelectSmall's 1.75rem right padding; the
 * arrow is 10 x 5 px, its right edge 0.75rem + 1px inside the border).
 */
const MIN_ARROW_PIXELS = 8;

test.describe('Forced colours: React select', REACT_TAGS, () => {
  for (const scheme of SCHEMES) {
    test(`a select and its arrow take system colours, focused and disabled, ${scheme} palette`, async ({
      page,
      baseURL,
    }) => {
      await forcedPage(page, scheme);
      await page.goto(`${baseURL}/examples/beats-and-bars`);
      const select = page.getByRole('combobox', { name: 'Scale', exact: true });
      await expect(select).toBeVisible({ timeout: 60_000 });
      await select.scrollIntoViewIfNeeded();
      const box = (await select.boundingBox())!;
      const area = { x: box.x + box.width - 26, y: box.y + 3, width: 16, height: box.height - 6 };
      // sliderPixels screenshots the box it is given with 8 px around it.
      const inner = {
        x: area.x + 8,
        y: area.y + 8,
        width: area.width - 16,
        height: area.height - 16,
      };
      const [arrow] = await sliderPixels(page, inner, [
        rgbOf(await systemColor(page, 'CanvasText')),
      ]);
      expect(arrow).toBeGreaterThan(MIN_ARROW_PIXELS);

      // Focused: a CanvasText border and a Highlight outline, no theme colour.
      const [canvasText, highlight, grayText] = await Promise.all(
        ['CanvasText', 'Highlight', 'GrayText'].map((kw) => systemColor(page, kw))
      );
      await select.focus();
      await expect
        .poll(() =>
          select.evaluate((el) => {
            const style = getComputedStyle(el);
            return [style.borderTopColor, style.outlineColor, style.outlineStyle];
          })
        )
        .toEqual([canvasText, highlight, 'solid']);

      // Disabled (set here; the page has no disabled select): GrayText, as a native control.
      await select.evaluate((el) => {
        (el as HTMLSelectElement).blur();
        (el as HTMLSelectElement).disabled = true;
      });
      await expect
        .poll(() =>
          select.evaluate((el) => {
            const style = getComputedStyle(el);
            return [style.color, style.borderTopColor, style.opacity];
          })
        )
        .toEqual([grayText, grayText, '1']);
      const [disabledArrow] = await sliderPixels(page, inner, [rgbOf(grayText)]);
      expect(disabledArrow).toBeGreaterThan(MIN_ARROW_PIXELS);
    });
  }
});

test.describe('Forced colours: dawcore sliders', WEBCOMPONENTS_TAGS, () => {
  for (const scheme of SCHEMES) {
    test(`<daw-volume-slider> and <daw-pan-slider> draw their track and thumb, ${scheme} palette`, async ({
      page,
    }) => {
      await forcedPage(page, scheme);
      await openDawcore(page, 'mixer.html');
      const colours = [
        rgbOf(await systemColor(page, 'GrayText')),
        rgbOf(await systemColor(page, 'CanvasText')),
      ];
      for (const tag of ['daw-volume-slider', 'daw-pan-slider']) {
        const box = (await page.locator(tag).first().locator('input').boundingBox())!;
        const [track, thumb] = await sliderPixels(page, box, colours);
        expect(track, `${tag} track`).toBeGreaterThan(MIN_SLIDER_PIXELS);
        expect(thumb, `${tag} thumb`).toBeGreaterThan(MIN_SLIDER_PIXELS);
      }
    });
  }
});

/**
 * What Highlight looks like over another system colour. Chromium paints it at
 * an alpha below 1 in its emulation, so the colour to count is read from a
 * reference element painted the same way (a Highlight border over that
 * background). The focused thumb's ring (both editors, #1109 review) is over
 * the thumb's CanvasText, and the unfocused slider has none of it.
 */
async function highlightOver(page: Page, under: 'Canvas' | 'CanvasText'): Promise<string> {
  await page.evaluate((under) => {
    const el = document.createElement('div');
    el.id = 'highlight-reference';
    el.style.cssText =
      'position:fixed;left:0;top:0;width:20px;height:20px;box-sizing:border-box;' +
      `forced-color-adjust:none;background:${under};border:8px solid Highlight;` +
      'z-index:2147483647';
    document.body.append(el);
  }, under);
  const png = await page.screenshot({ clip: { x: 2, y: 2, width: 1, height: 1 } });
  await page.evaluate(() => document.getElementById('highlight-reference')?.remove());
  return page.evaluate(
    async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      return `${r},${g},${b}`;
    },
    `data:image/png;base64,${png.toString('base64')}`
  );
}

/** Enough pixels of the ring's colour to be a ring (about 40 are drawn around a 12 px thumb). */
const MIN_RING_PIXELS = 20;

async function expectFocusRing(page: Page, slider: Locator, what: string) {
  const highlight = await highlightOver(page, 'CanvasText');
  const box = (await slider.boundingBox())!;
  const [before] = await sliderPixels(page, box, [highlight]);
  await slider.focus();
  await expect
    .poll(async () => (await sliderPixels(page, box, [highlight]))[0], { message: what })
    .toBeGreaterThan(before + MIN_RING_PIXELS);
}

test.describe('Forced colours: focused slider thumbs', () => {
  for (const scheme of SCHEMES) {
    test(
      `React: the track sliders and the master volume ring the focused thumb in Highlight, ${scheme} palette`,
      REACT_TAGS,
      async ({ page, baseURL }) => {
        await forcedPage(page, scheme);
        await page.goto(`${baseURL}/examples/beats-and-bars`);
        await expect(page.locator('[data-waveform-state="ready"]')).toBeVisible({
          timeout: 60_000,
        });
        await expectFocusRing(
          page,
          page.getByRole('slider', { name: /^Volume, / }).first(),
          'track volume'
        );
        await expectFocusRing(
          page,
          page.getByRole('slider', { name: 'Master Volume' }),
          'master volume'
        );
      }
    );

    test(
      `dawcore: <daw-volume-slider> rings the focused thumb in Highlight, ${scheme} palette`,
      WEBCOMPONENTS_TAGS,
      async ({ page }) => {
        await forcedPage(page, scheme);
        await openDawcore(page, 'mixer.html');
        await expectFocusRing(
          page,
          page.locator('daw-volume-slider').first().locator('input'),
          'daw-volume-slider'
        );
      }
    );
  }
});

/**
 * #481: a take was shown by the button's colour alone, and forced colours
 * replaced that colour. Record is pressed and filled during a take.
 */
test.describe('Forced colours: Record during a take', WEBCOMPONENTS_TAGS, () => {
  for (const scheme of SCHEMES) {
    test(`<daw-record-button> is filled, ${scheme} palette`, async ({ page }) => {
      await page.emulateMedia({ forcedColors: 'active', colorScheme: scheme });
      await page.goto(`${DAWCORE_BASE}/record.html`);
      const button = page.locator('daw-record-button').first().locator('button');
      await expect(button).toHaveAttribute('aria-pressed', 'false', { timeout: 30000 });
      const look = () =>
        button.evaluate((el) => {
          const { backgroundColor, color } = getComputedStyle(el);
          return { backgroundColor, color };
        });
      const rest = await look();
      // A take the page adds itself: the button reads the arrangement's.
      await page
        .locator('daw-transport')
        .first()
        .evaluate((transport) => {
          const editor = document.getElementById(
            transport.getAttribute('for')!
          ) as unknown as HTMLElement & {
            arrangement: { addTake(take: object): () => void };
          };
          const phase = { getSnapshot: () => 'recording', subscribe: () => () => {} };
          const release = editor.arrangement.addTake({
            trackId: 'take',
            phase,
            captureStart: () => null,
            stop: async () => {},
          });
          window.addEventListener('end-take', release, { once: true });
        });
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      const take = await look();
      expect(rgbOf(take.backgroundColor)).toBe(rgbOf(await systemColor(page, 'Highlight')));
      expect(rgbOf(take.color)).toBe(rgbOf(await systemColor(page, 'HighlightText')));
      expect(take.backgroundColor).not.toBe(rest.backgroundColor);
      // A page's own colours do not hide it.
      const style = await page.addStyleTag({
        content:
          'daw-record-button::part(button) { background: rgb(7, 8, 9); color: rgb(4, 5, 6); }',
      });
      expect(await look()).toEqual(take);
      await style.evaluate((el) => (el as HTMLStyleElement).remove());
      await page.evaluate(() => window.dispatchEvent(new Event('end-take')));
      await expect(button).toHaveAttribute('aria-pressed', 'false');
      expect(await look()).toEqual(rest);
    });
  }
});

/**
 * An app's own colours (a class, a page's `::part()` rule) do not replace the
 * system's: after an opt-out they would show, and on an unavailable button
 * the browser would force them to the colours of an available one.
 */
test.describe('Forced colours: an app that colours the controls itself', () => {
  /** The colours of the control at rest, then its ring while it has the focus. */
  const lookOf = async (page: Page, control: Locator) => {
    const read = () =>
      control.evaluate((el) => {
        (el as HTMLElement).style.transition = 'none';
        const style = getComputedStyle(el);
        const fill = [style.backgroundColor, style.backgroundImage];
        // A slider has no text, and its border tells no state.
        return el.matches('[type="range"]') ? fill : [...fill, style.borderTopColor, style.color];
      });
    await page.mouse.move(0, 0);
    await page.keyboard.press('Shift');
    const rest = await read();
    await control.focus();
    const ring = await control.evaluate((el) => {
      const { outlineColor, outlineStyle, outlineWidth, forcedColorAdjust } = getComputedStyle(
        el
      ) as CSSStyleDeclaration & { forcedColorAdjust: string };
      // The ring of a control that does not opt out is the app's to draw.
      return forcedColorAdjust === 'none' ? [outlineColor, outlineStyle, outlineWidth] : [];
    });
    await control.evaluate((el) => (el as HTMLElement).blur());
    return { rest, ring };
  };
  /** The app's background: a gradient lies over a background colour that holds. */
  const BACKGROUNDS = {
    'a colour': 'rgb(200, 30, 30)',
    'a gradient': 'linear-gradient(rgb(200, 30, 30), rgb(120, 10, 10))',
  };
  const coloursWith = (background: string) =>
    `background: ${background}; color: rgb(250, 240, 20); border-color: rgb(200, 30, 30);`;
  const RING = 'outline: 1px dotted rgb(200, 30, 30);';

  test(
    'React: Mute, an unavailable button, a select and the sliders',
    REACT_TAGS,
    async ({ page, baseURL }) => {
      await forcedPage(page, 'light');
      await page.goto(`${baseURL}/examples/beats-and-bars`);
      const mute = page.getByRole('button', { name: 'Mute, Kick', exact: true });
      await expect(mute).toBeVisible({ timeout: 60_000 });
      await mute.click();
      await expect(mute).toHaveAttribute('aria-pressed', 'true');
      const stop = page.getByRole('button', { name: 'Stop', exact: true });
      await expect(stop).toHaveAttribute('aria-disabled', 'true');
      const controls = {
        Mute: mute,
        Stop: stop,
        select: page.getByRole('combobox', { name: 'Scale', exact: true }),
        'track slider': page.getByRole('slider', { name: 'Volume, Kick', exact: true }),
        'master slider': page.getByRole('slider', { name: 'Master Volume' }),
      };
      const before: Record<string, unknown> = {};
      for (const [name, control] of Object.entries(controls)) {
        before[name] = await lookOf(page, control);
        await control.evaluate((el) => el.classList.add('app-look'));
      }
      for (const [what, background] of Object.entries(BACKGROUNDS)) {
        await page.addStyleTag({
          content: `body .app-look.app-look.app-look { ${coloursWith(background)} }
          body .app-look.app-look.app-look:focus-visible { ${RING} }`,
        });
        for (const [name, control] of Object.entries(controls)) {
          const after = await lookOf(page, control);
          if (name === 'Stop') {
            // Its word: a button that does not opt out keeps the app's gradient.
            expect(rgbOf(after.rest.at(-1)!), `${name}, ${what}`).toBe(
              rgbOf(await systemColor(page, 'GrayText'))
            );
          } else expect(after, `${name}, ${what}`).toEqual(before[name]);
        }
      }
    }
  );

  test(
    'dawcore: Mute, an unavailable button and a slider',
    WEBCOMPONENTS_TAGS,
    async ({ page }) => {
      await forcedPage(page, 'light');
      await page.goto(`${DAWCORE_BASE}/basic.html`);
      const mute = page.locator('daw-editor daw-track-controls daw-mute-button button').first();
      await expect(mute).toBeVisible({ timeout: 30_000 });
      await expect(mute).not.toHaveAttribute('aria-disabled');
      await mute.click();
      await expect(mute).toHaveAttribute('aria-pressed', 'true');
      const stop = page.locator('daw-stop-button button').first();
      await expect(stop).toHaveAttribute('aria-disabled', 'true');
      const slider = page.locator('daw-editor daw-volume-slider input').first();
      const before = [await lookOf(page, mute), await lookOf(page, slider)];
      const part = (states = '') =>
        [
          'daw-editor::part(track-controls-mute-control)',
          'daw-editor::part(track-controls-volume-control)',
          'daw-stop-button::part(button)',
        ]
          .map((selector) => selector + states)
          .join(', ');
      for (const [what, background] of Object.entries(BACKGROUNDS)) {
        await page.addStyleTag({
          content: `${part()} { ${coloursWith(background)} } ${part(':focus-visible')} { ${RING} }`,
        });
        expect([await lookOf(page, mute), await lookOf(page, slider)], what).toEqual(before);
        const { rest } = await lookOf(page, stop);
        expect(rgbOf(rest.at(-1)!), what).toBe(rgbOf(await systemColor(page, 'GrayText')));
      }
    }
  );
});
