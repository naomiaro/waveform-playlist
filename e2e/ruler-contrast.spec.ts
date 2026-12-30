/**
 * The rulers of both editors in the browser: the rendered contrast of each
 * tier, forced colours, a timeline at the clip-time limit, and labels at 200 % text size.
 *
 * Contrast is measured on the rendered pixels (skill `accessibility`): a
 * screenshot of the ruler is drawn into a canvas in the page and read with
 * `getImageData`. The minor ticks and minor labels are faded by opacity by
 * default, so their colour exists only once composited over the ruler's
 * background. A tick is a column that differs from the background in the
 * ruler's lower rows: a major tick also crosses the rows above a minor tick's
 * half height, a minorMinor tick does not reach the rows a minor tick
 * reaches. A label's colour is the pixel inside its box (in the upper half
 * of the ruler, off any tick) with the most contrast against the background, the
 * core of a glyph's stroke.
 *
 * WCAG 1.4.11 asks 3:1 for the ticks and 1.4.3 asks 4.5:1 for the labels.
 *
 * Forced colours (`forced-colors: active`): the browser replaces the ruler's
 * background and the labels' colour with the forced palette, but not what a
 * canvas draws. Run in headless Chromium before the rulers handled it: the
 * ticks kept their own colours (dawcore's #c49a6c on the forced white was
 * 2.57:1 for major ticks and 1.7:1 for minor ones; the React dark theme's
 * ticks stayed #d8c0a8 on the forced black, beside white labels). A canvas
 * `fillStyle` or `strokeStyle` of `CanvasText` resolves to the forced
 * palette there (#000000 in the light scheme, #ffffff in the dark one, as
 * the labels' forced colour), so both rulers draw every tier in `CanvasText`,
 * solid, while `(forced-colors: active)` matches, and a minor React label is
 * no longer faded. The test checks each tier is drawn in the forced text
 * colour (the ruler's own computed `color`) and meets its ratio. In the
 * React case where the site's theme (dark) disagrees with the forced palette
 * (light), the old ticks were 1.75:1 (major) and 1.38:1 (minor).
 *
 * 200 % text (a 32 px root): the check is of the result, labels that do
 * not overlap. Each ruler estimates a label's width from the root font size.
 * At most zooms near the start of the timeline the labels are short and the
 * 48 px spacing keeps them apart whatever the estimate, so the walks over
 * the zoom levels do not tell the font-size rule apart. Long labels do: hour
 * labels ("1:00:00") at 0.08 px a second, four-digit bars at bar 1000, and
 * "100.2"-style beats at bar 100. Run with the estimate held at its 16 px
 * value (the served code rewritten so the root font reads 16), every
 * long-label test fails, counting overlapping pairs among all drawn labels:
 * dawcore hours 36, dawcore bar 1000 at 12 px a beat (2000 samples per pixel) 57, React bar 100 at 100 BPM and 512 samples per pixel 28, React
 * bar 1000 at 108 BPM and 2048 samples per pixel 34. With the real estimate
 * each has none.
 *
 * A change of the root font size alone (no scroll, zoom or resize) spaces
 * the labels again: each editor follows it through core's
 * `observeRootFontSize`. The states are the long-label ones above, where the
 * label width sets the spacing; at the pages' starting zooms the 48 px
 * spacing does, and the label set does not change. The docs site's layout is
 * sized in rem, so the React test holds the scroll area at its size, which
 * would otherwise resize and render the scale again by itself. Run with the
 * observation disabled (a `ResizeObserver` that ignores the 1rem probe,
 * injected before load), both tests fail: 80 React labels and 42 dawcore
 * labels stay as they were at 16 px.
 */
import { test, expect, type Page } from '@playwright/test';

const REACT_TAGS = { tag: ['@react', '@accessibility'] };
const WEBCOMPONENTS_TAGS = { tag: ['@webcomponents', '@accessibility'] };

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/** WCAG 1.4.11, non-text contrast. */
const TICK_MIN_RATIO = 3;
/** WCAG 1.4.3, text contrast. */
const LABEL_MIN_RATIO = 4.5;
/** Twice the browser's default root font size: WCAG 1.4.4's 200 % text. */
const LARGE_ROOT_PX = '32px';
const LARGE_ROOT_FONT = `html { font-size: ${LARGE_ROOT_PX} }`;
/** Largest difference in a channel between a rendered tier and the forced text colour. */
const FORCED_CHANNEL_TOLERANCE = 8;
/** A zoom of the dawcore 200 % test that draws hour labels: 0.08 px a second. */
const HOURS_PIXELS_PER_SECOND = 0.08;
/** A dawcore label at the 32 px root: 0.7rem. */
const LARGE_DAWCORE_LABEL = '22.4px';
/** A label of each ruler at the 32 px root: 0.75rem (React), 0.7rem (dawcore). */
const LARGE_LABEL: Record<Surface, string> = { react: '24px', dawcore: LARGE_DAWCORE_LABEL };
/** The dawcore bar of four digits the 200 % test scrolls to, and its zoom: 12 px a beat. */
const LONG_BAR = 1000;
const LONG_BAR_PIXELS_PER_BEAT = 12;
/** Even bars are as wide as at this tempo (bpm), whatever the song's. */
const ZOOM_TEMPO = 120;

type Surface = 'react' | 'dawcore';
type Tier = 'major' | 'minor' | 'minorMinor';
type Rgb = readonly [number, number, number];

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface LabelBox extends Box {
  text: string;
  major: boolean;
  fontSize: string;
}

/** Where the ruler is on screen: its canvas rows, clipped to what is visible. */
interface RulerGeometry {
  /** The visible part of the canvas rows, in whole CSS pixels. */
  clip: Box;
  canvasCount: number;
  /** Whether the element holding the canvases and labels is `aria-hidden`. */
  hidden: boolean;
  /** The computed text colour of that element, `rgb(…)`: the forced text colour in forced colours. */
  textColor: string;
  /** The left edge of that element on screen: a label's place in the timeline is its x minus this. */
  originX: number;
  labels: LabelBox[];
}

interface Measured {
  background: Rgb;
  ticks: { x: number; tier: Tier; rgb: Rgb }[];
  labels: { text: string; major: boolean; ink: Rgb }[];
}

function luminance([r, g, b]: Rgb): number {
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const hex = (rgb: Rgb) => `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;

/** The ruler's canvases and labels, found through the shadow roots for dawcore. */
async function rulerGeometry(page: Page, surface: Surface): Promise<RulerGeometry> {
  return page.evaluate((surface) => {
    let wrapper: Element | null;
    let labels: Element[];
    if (surface === 'react') {
      wrapper = document.querySelector('[aria-hidden="true"]:has(> canvas[data-index])');
      labels = wrapper ? [...wrapper.querySelectorAll(':scope > div')] : [];
    } else {
      const ruler = document.querySelector('daw-editor')?.shadowRoot?.querySelector('daw-ruler');
      wrapper = ruler?.shadowRoot?.querySelector('.container') ?? null;
      labels = wrapper ? [...wrapper.querySelectorAll('.label')] : [];
    }
    if (!wrapper) throw new Error(`no ${surface} ruler on the page`);
    const canvases = [...wrapper.querySelectorAll('canvas')].map((c) => c.getBoundingClientRect());
    // What every clipping ancestor (the scroll area among them) leaves
    // visible, across shadow roots, and the viewport.
    let left = Math.max(0, Math.min(...canvases.map((c) => c.left)));
    let right = Math.min(innerWidth, Math.max(...canvases.map((c) => c.right)));
    const up = (el: Element) =>
      el.parentElement ?? ((el.getRootNode() as ShadowRoot).host as Element | undefined) ?? null;
    for (let el = up(wrapper); el; el = up(el)) {
      if (getComputedStyle(el).overflowX === 'visible') continue;
      const r = el.getBoundingClientRect();
      left = Math.max(left, r.left);
      right = Math.min(right, r.right);
    }
    left = Math.ceil(left);
    right = Math.floor(right);
    const top = Math.round(canvases[0].top);
    return {
      clip: { x: left, y: top, width: right - left, height: Math.round(canvases[0].height) },
      canvasCount: canvases.length,
      hidden: wrapper.getAttribute('aria-hidden') === 'true',
      textColor: getComputedStyle(wrapper).color,
      originX: wrapper.getBoundingClientRect().x,
      labels: labels.map((label) => {
        const r = label.getBoundingClientRect();
        const style = getComputedStyle(label);
        return {
          x: r.x,
          y: r.y,
          width: r.width,
          height: r.height,
          text: label.textContent ?? '',
          major:
            surface === 'react'
              ? Number(style.fontWeight) >= 700
              : label.classList.contains('major'),
          fontSize: style.fontSize,
        };
      }),
    };
  }, surface);
}

/** Screenshot of the ruler's canvas rows, read back in the page: background, ticks and label ink. */
async function measureRuler(page: Page, geometry: RulerGeometry): Promise<Measured> {
  const { clip } = geometry;
  const png = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(
    async ({ png, clip, labels }): Promise<Measured> => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, img.width, img.height).data;
      const at = (x: number, y: number): Rgb => {
        const i = (y * img.width + x) * 4;
        return [data[i], data[i + 1], data[i + 2]];
      };
      const lum = ([r, g, b]: Rgb) => {
        const ch = (v: number) => {
          const c = v / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
      };
      const ratio = (a: Rgb, b: Rgb) => {
        const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
      };

      const h = img.height;
      // Rows from the top of the canvases: the bottom row a tick of every
      // tier reaches, a row only a minor or major tick reaches (above a
      // minorMinor tick's quarter of the height), a row above every minor
      // tick (half the height), below the labels, which only a major tick
      // reaches, and the last row of the upper half.
      const bottomRow = h - 3;
      const minorRow = h - Math.floor((h * 3) / 8);
      // On the default 30 px ruler the labels' ink ends by row 12 (row 24 of
      // 60 at 2x), above majorRow; on a ruler under about 28 px it would not.
      const majorRow = Math.floor(h / 2) - 2;
      const halfRow = Math.floor(h / 2);

      // The background: the most frequent colour of the major row.
      const counts = new Map<string, number>();
      for (let x = 0; x < img.width; x++) {
        const key = at(x, majorRow).join(',');
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      const bgKey = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const [r, g, b] = bgKey.split(',').map(Number);
      const background: Rgb = [r, g, b];
      // Below 1.15:1 a pixel is background (antialiasing, noise).
      const drawn = (x: number, y: number) => ratio(at(x, y), background) > 1.15;

      const ticks: Measured['ticks'] = [];
      const majorColumns = new Set<number>();
      for (let x = 0; x < img.width; x++) {
        if (!drawn(x, bottomRow)) continue;
        const tier: Tier = drawn(x, majorRow)
          ? 'major'
          : drawn(x, minorRow)
            ? 'minor'
            : 'minorMinor';
        if (tier === 'major') majorColumns.add(x);
        ticks.push({ x: x + clip.x, tier, rgb: at(x, bottomRow) });
      }

      // Labels wholly inside the visible part only: the rest is cut by the scroll area.
      const visible = labels.filter(
        (l) => l.x >= clip.x && l.x + l.width <= clip.x + clip.width && l.y >= clip.y
      );
      const inks = visible.flatMap((label) => {
        const x0 = Math.max(0, Math.ceil(label.x - clip.x));
        const x1 = Math.min(img.width, Math.floor(label.x + label.width - clip.x));
        const y0 = Math.max(0, Math.ceil(label.y - clip.y));
        const y1 = Math.min(halfRow - 1, Math.floor(label.y + label.height - clip.y));
        let best: Rgb | null = null;
        let bestRatio = 0;
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            if (majorColumns.has(x)) continue;
            const r = ratio(at(x, y), background);
            if (r > bestRatio) {
              bestRatio = r;
              best = at(x, y);
            }
          }
        }
        return best ? [{ text: label.text, major: label.major, ink: best }] : [];
      });
      return { background, ticks, labels: inks };
    },
    { png, clip, labels: geometry.labels }
  );
}

interface TierReport {
  tier: string;
  count: number;
  minRatio: number;
  colour: string;
  at: string;
  /** Every item's colour, to compare with the forced text colour. */
  colours: Rgb[];
}

/** The lowest ratio of each tier against the background, and where it was found. */
function report(measured: Measured): TierReport[] {
  const { background } = measured;
  const rows: TierReport[] = [];
  const add = (tier: string, items: { rgb: Rgb; at: string }[]) => {
    if (items.length === 0) {
      rows.push({ tier, count: 0, minRatio: 0, colour: '-', at: '-', colours: [] });
      return;
    }
    const worst = items.reduce((a, b) =>
      contrast(a.rgb, background) <= contrast(b.rgb, background) ? a : b
    );
    rows.push({
      tier,
      count: items.length,
      minRatio: Math.round(contrast(worst.rgb, background) * 100) / 100,
      colour: hex(worst.rgb),
      at: worst.at,
      colours: items.map((item) => item.rgb),
    });
  };
  for (const tier of ['major', 'minor', 'minorMinor'] as const) {
    add(
      `${tier} ticks`,
      measured.ticks.filter((t) => t.tier === tier).map((t) => ({ rgb: t.rgb, at: `x=${t.x}` }))
    );
  }
  for (const major of [true, false]) {
    add(
      `${major ? 'major' : 'minor'} labels`,
      measured.labels
        .filter((l) => l.major === major)
        .map((l) => ({ rgb: l.ink, at: `"${l.text}"` }))
    );
  }
  return rows;
}

/**
 * Checks every tier is drawn and meets its ratio, and in forced colours that
 * it is drawn in the forced text colour; records the measurements on the test.
 */
async function expectRulerContrast(page: Page, surface: Surface, what: string, forced = false) {
  const geometry = await rulerGeometry(page, surface);
  const measured = await measureRuler(page, geometry);
  const rows = report(measured);
  test.info().annotations.push({
    type: 'ruler contrast',
    description: `${what}: background ${hex(measured.background)}, clip ${JSON.stringify(geometry.clip)}; ${rows
      .map((r) => `${r.tier}: ${r.count}, min ${r.minRatio}:1 (${r.colour} at ${r.at})`)
      .join('; ')}`,
  });
  for (const row of rows) {
    expect.soft(row.count, `${what}: ${row.tier} drawn`).toBeGreaterThan(0);
    const min = row.tier.endsWith('labels') ? LABEL_MIN_RATIO : TICK_MIN_RATIO;
    expect.soft(row.minRatio, `${what}: ${row.tier} contrast`).toBeGreaterThanOrEqual(min);
  }
  if (!forced) return;
  const text = (geometry.textColor.match(/\d+/g) ?? []).slice(0, 3).map(Number) as unknown as Rgb;
  for (const row of rows) {
    const off = row.colours.filter((rgb) =>
      rgb.some((c, i) => Math.abs(c - text[i]) > FORCED_CHANNEL_TOLERANCE)
    );
    expect
      .soft(off.map(hex), `${what}: ${row.tier} in the forced text colour ${hex(text)}`)
      .toEqual([]);
  }
}

/** No two drawn labels' boxes intersect. */
async function expectNoLabelOverlap(page: Page, surface: Surface, what: string, fontSize: string) {
  const { labels } = await rulerGeometry(page, surface);
  expect(labels.length, `${what}: labels drawn`).toBeGreaterThan(1);
  for (const label of labels) {
    expect(label.fontSize, `${what}: "${label.text}" at 200 % text`).toBe(fontSize);
  }
  const sorted = [...labels].sort((a, b) => a.x - b.x);
  const overlaps = sorted.flatMap((a, i) =>
    sorted
      .slice(i + 1)
      .filter((b) => b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height)
      .map((b) => `"${a.text}" [${a.x}, ${a.x + a.width}) and "${b.text}" at ${b.x}`)
  );
  test.info().annotations.push({
    type: 'labels at 200 % text',
    description: `${what}: ${labels.length} labels (${labels.map((l) => l.text).join(' ')}), ${overlaps.length} overlaps`,
  });
  expect(overlaps, `${what}: overlapping labels`).toEqual([]);
}

/** The drawn labels' texts, in timeline order. */
async function labelTexts(page: Page, surface: Surface): Promise<string[]> {
  const { labels } = await rulerGeometry(page, surface);
  return [...labels].sort((a, b) => a.x - b.x).map((l) => l.text);
}

/**
 * On a page at rest, changes only the root font size (no scroll, zoom or
 * resize, so nothing else renders the ruler again) and waits for the ruler
 * to space its labels for the new size: fewer of them, none overlapping.
 */
async function expectRespacedForRootFont(page: Page, surface: Surface, what: string) {
  // At rest: two reads a while apart agree.
  let before: string[] = [];
  await expect(async () => {
    before = await labelTexts(page, surface);
    await page.waitForTimeout(300);
    expect(await labelTexts(page, surface)).toEqual(before);
  }).toPass({ timeout: 10_000 });
  expect(before.length, `${what}: labels at rest`).toBeGreaterThan(2);
  await page.evaluate((px) => {
    document.documentElement.style.fontSize = px;
  }, LARGE_ROOT_PX);
  await expect
    .poll(async () => (await labelTexts(page, surface)).length, {
      message: `${what}: fewer labels after the root font size doubled (${before.length} before)`,
      timeout: 3_000,
    })
    .toBeLessThan(before.length);
  test.info().annotations.push({
    type: 'root font size 16 px to 32 px',
    description: `${what}: ${before.join(' ')} -> ${(await labelTexts(page, surface)).join(' ')}`,
  });
  await expectNoLabelOverlap(page, surface, what, LARGE_LABEL[surface]);
}

// --- React ---------------------------------------------------------------

/** The beats-and-bars example, drawn, in the scale mode asked for. */
async function openReact(page: Page, baseURL: string | undefined, mode: 'temporal' | 'beats') {
  await page.goto(`${baseURL}/examples/beats-and-bars`);
  await expect(page.locator('[data-waveform-state="ready"]')).toBeVisible({ timeout: 60_000 });
  await setReactMode(page, mode);
}

async function setReactMode(page: Page, mode: 'temporal' | 'beats') {
  await page.getByRole('combobox', { name: 'Scale' }).selectOption(mode);
  // The labels of the new mode: bars are whole numbers, time labels hold a colon.
  const pattern = mode === 'beats' ? /^\d+$/ : /:/;
  await expect(async () => {
    const { labels } = await rulerGeometry(page, 'react');
    expect(labels.some((l) => pattern.test(l.text))).toBe(true);
  }).toPass({ timeout: 10_000 });
}

/**
 * The example's zoom: it starts at 1024 samples per pixel, among the default
 * levels 256 to 8192, so two steps in reach the closest and five out the farthest.
 */
const ZOOM_IN_STEPS = 2;
const ZOOM_OUT_STEPS = 5;

/** Each label's text and place in the timeline: a scroll does not change it, a zoom does. */
async function labelPlaces(page: Page): Promise<string> {
  const { labels, originX } = await rulerGeometry(page, 'react');
  return labels.map((l) => `${l.text}@${Math.round(l.x - originX)}`).join(' ');
}

/**
 * Presses a zoom button and waits for the zoom: the labels' places in the
 * timeline change, and two reads in a row agree. Places on screen are not
 * enough, since a late scroll adjustment of the previous zoom moves them too.
 */
async function zoomStep(page: Page, button: ReturnType<Page['getByRole']>) {
  const before = await labelPlaces(page);
  await button.click();
  let last = before;
  await expect
    .poll(async () => {
      const now = await labelPlaces(page);
      const settled = now !== before && now === last;
      last = now;
      return settled;
    })
    .toBe(true);
}

/**
 * Scrolls the timeline to a pixel and waits until it stays there: the
 * endless timeline grows as it scrolls, so the first frames cannot reach it.
 */
async function scrollTimeline(page: Page, surface: Surface, target: number) {
  const reached = await page.evaluate(
    async ({ surface, target }) => {
      const area =
        surface === 'react'
          ? document.querySelector('[data-scroll-container]')
          : document.querySelector('daw-editor')?.shadowRoot?.querySelector('.scroll-area');
      if (!area) throw new Error(`no ${surface} scroll area on the page`);
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      for (let i = 0; i < 400 && Math.abs(area.scrollLeft - target) >= 2; i++) {
        area.scrollLeft = target;
        area.dispatchEvent(new Event('scroll'));
        await frame();
      }
      for (let i = 0; i < 4; i++) await frame();
      return area.scrollLeft;
    },
    { surface, target }
  );
  expect(Math.abs(reached - target), `scrolled to ${target} px`).toBeLessThan(2);
}

/** The lowest bar number wholly inside the visible part of the ruler, or Infinity with none. */
async function firstBarOnScreen(page: Page): Promise<number> {
  const { labels, clip } = await rulerGeometry(page, 'dawcore');
  const shown = labels
    .filter((l) => l.x >= clip.x && l.x + l.width <= clip.x + clip.width && /^\d+$/.test(l.text))
    .map((l) => Number(l.text));
  return Math.min(...shown);
}

/** The pixel where a bar starts in the React timeline, from the bar numbers the ruler shows now. */
async function barPixel(page: Page, bar: number): Promise<number> {
  const { labels, originX } = await rulerGeometry(page, 'react');
  const bars = labels
    .filter((l) => /^\d+$/.test(l.text))
    .map((l) => ({ bar: Number(l.text), x: l.x - originX }))
    .sort((a, b) => a.bar - b.bar);
  expect(bars.length, 'two bar numbers to measure a bar from').toBeGreaterThan(1);
  const [first, second] = bars;
  const barWidth = (second.x - first.x) / (second.bar - first.bar);
  return Math.round(first.x + (bar - first.bar) * barWidth);
}

/** Chooses the site's theme with its toggle, which goes from the system's to light to dark. */
async function chooseSiteTheme(page: Page, theme: 'light' | 'dark') {
  const toggle = page.getByRole('button', { name: /Switch between dark and light mode/ });
  for (let i = 0; i < 3; i++) {
    if ((await toggle.getAttribute('aria-label'))?.includes(`(currently ${theme} mode)`)) return;
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute('aria-label', new RegExp(`currently ${theme} mode`));
}

test.describe('React ruler in the browser', REACT_TAGS, () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`every tier meets its contrast, ${scheme} theme`, async ({ page, baseURL }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openReact(page, baseURL, 'temporal');
      await expectRulerContrast(page, 'react', `React ${scheme}, temporal`);
    });
  }

  // The site follows the colour scheme unless a theme was chosen: the last
  // case is an app theme that disagrees with the forced palette.
  const FORCED_CASES = [
    { scheme: 'light', theme: null },
    { scheme: 'dark', theme: null },
    { scheme: 'light', theme: 'dark' },
  ] as const;
  for (const { scheme, theme } of FORCED_CASES) {
    const name = `${scheme} scheme${theme ? `, ${theme} site theme` : ''}`;
    test(`forced colours: every tier draws in the forced text colour, ${name}`, async ({
      page,
      baseURL,
    }) => {
      await page.emulateMedia({ colorScheme: scheme, forcedColors: 'active' });
      await openReact(page, baseURL, 'temporal');
      if (theme) await chooseSiteTheme(page, theme);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme ?? scheme);
      await page.screenshot({
        path: test.info().outputPath(`react-forced-${scheme}${theme ? `-${theme}-theme` : ''}.png`),
      });
      await expectRulerContrast(page, 'react', `React forced colours, ${name}`, true);
    });
  }

  test('the drawing and the labels are hidden from assistive technology', async ({
    page,
    baseURL,
  }) => {
    await openReact(page, baseURL, 'temporal');
    expect((await rulerGeometry(page, 'react')).hidden).toBe(true);
  });

  test('labels do not overlap at 200 % text size, in time and beats mode', async ({
    page,
    baseURL,
  }) => {
    await openReact(page, baseURL, 'beats');
    await page.addStyleTag({ content: LARGE_ROOT_FONT });
    // 0.75rem at a 32 px root. A change of mode or zoom renders the scale
    // again, which reads the root font size.
    const fontSize = '24px';
    const zoomIn = page.getByRole('button', { name: 'Zoom In' });
    const zoomOut = page.getByRole('button', { name: 'Zoom Out' });
    const checkBothModes = async (zoom: string) => {
      for (const mode of ['temporal', 'beats'] as const) {
        await setReactMode(page, mode);
        await expectNoLabelOverlap(page, 'react', `React ${mode}, ${zoom}`, fontSize);
      }
    };
    // Every zoom level of the example, from the closest out.
    for (let i = 0; i < ZOOM_IN_STEPS; i++) await zoomStep(page, zoomIn);
    await expect(zoomIn).toHaveAttribute('aria-disabled', 'true');
    await checkBothModes('closest zoom');
    for (let step = 1; step <= ZOOM_OUT_STEPS; step++) {
      await zoomStep(page, zoomOut);
      await checkBothModes(`${step} steps out`);
    }
    await expect(zoomOut).toHaveAttribute('aria-disabled', 'true');
  });

  // Long bar numbers far into the timeline, at zooms where a label width
  // estimate made at a 16 px root lets them overlap at a 32 px root (see the
  // header). One zoom step from the example's 1024 samples per pixel.
  const LONG_LABEL_CASES = [
    { bpm: '100', zoom: 'Zoom In', bar: 100, labels: /^\d{3}(\.\d+)?$/ },
    { bpm: '108', zoom: 'Zoom Out', bar: 1000, labels: /^\d{4}(\.\d+)?$/ },
  ] as const;
  for (const { bpm, zoom, bar, labels } of LONG_LABEL_CASES) {
    test(`labels do not overlap at 200 % text size at bar ${bar}, ${bpm} BPM, one ${zoom}`, async ({
      page,
      baseURL,
    }) => {
      await openReact(page, baseURL, 'beats');
      await page.addStyleTag({ content: LARGE_ROOT_FONT });
      await page.getByRole('spinbutton', { name: 'BPM' }).fill(bpm);
      await zoomStep(page, page.getByRole('button', { name: zoom }));
      await scrollTimeline(page, 'react', await barPixel(page, bar));
      await expect
        .poll(async () =>
          (await rulerGeometry(page, 'react')).labels.some((l) => labels.test(l.text))
        )
        .toBe(true);
      await expectNoLabelOverlap(page, 'react', `React beats, ${bpm} BPM, bar ${bar}`, '24px');
    });
  }

  test('labels are spaced again when only the root font size changes', async ({
    page,
    baseURL,
  }) => {
    // Three-digit bars, where the label width sets the spacing (see the header).
    const { bpm, zoom, bar, labels } = LONG_LABEL_CASES[0];
    await openReact(page, baseURL, 'beats');
    await page.getByRole('spinbutton', { name: 'BPM' }).fill(bpm);
    await zoomStep(page, page.getByRole('button', { name: zoom }));
    await scrollTimeline(page, 'react', await barPixel(page, bar));
    await expect
      .poll(async () =>
        (await rulerGeometry(page, 'react')).labels.some((l) => labels.test(l.text))
      )
      .toBe(true);
    // The site's layout is sized in rem, so a new root font size also
    // resizes the scroll area, which renders the scale again by itself.
    // Held at its size, nothing but the root font size changes.
    const held = await page.evaluate(() => {
      const area = document.querySelector<HTMLElement>('[data-scroll-container]')!;
      const { width, height } = area.getBoundingClientRect();
      Object.assign(area.style, { width: `${width}px`, height: `${height}px`, flex: 'none' });
      return `${area.clientWidth}x${area.clientHeight}`;
    });
    await expectRespacedForRootFont(page, 'react', `React beats, ${bpm} BPM, bar ${bar}`);
    const area = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('[data-scroll-container]')!;
      return `${el.clientWidth}x${el.clientHeight}`;
    });
    expect(area, 'the scroll area kept its size').toBe(held);
  });
});

// --- dawcore -------------------------------------------------------------

interface EditorProbe extends HTMLElement {
  engine: unknown;
  scaleMode: 'temporal' | 'beats';
  samplesPerPixel: number;
  timelineAxis: 'time' | 'beats';
  arrangement: {
    getTracks(): { id: string }[];
    sources: { getSnapshot(): { isLoading: boolean } };
  };
}

interface RulerProbe extends HTMLElement {
  totalWidth: number;
  updateComplete: Promise<boolean>;
}

/** A dawcore-native page with every declared track loaded. */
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

/** Sets editor properties and waits for the ruler to have rendered them. */
async function setEditor(
  page: Page,
  props: Partial<Pick<EditorProbe, 'scaleMode' | 'samplesPerPixel' | 'timelineAxis'>>
) {
  await page.evaluate(async (props) => {
    const editor = document.querySelector('daw-editor') as unknown as Record<string, unknown> & {
      updateComplete: Promise<boolean>;
      shadowRoot: ShadowRoot;
    };
    Object.assign(editor, props);
    await editor.updateComplete;
    const ruler = editor.shadowRoot.querySelector('daw-ruler') as unknown as RulerProbe;
    await ruler.updateComplete;
  }, props);
}

test.describe('dawcore ruler in the browser', WEBCOMPONENTS_TAGS, () => {
  test('every tier meets its contrast', async ({ page }) => {
    await openDawcore(page, 'basic.html');
    await expectRulerContrast(page, 'dawcore', 'dawcore basic.html, temporal');
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`forced colours: every tier draws in the forced text colour, ${scheme} scheme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme, forcedColors: 'active' });
      await openDawcore(page, 'basic.html');
      await page.screenshot({ path: test.info().outputPath(`dawcore-forced-${scheme}.png`) });
      await expectRulerContrast(page, 'dawcore', `dawcore forced colours, ${scheme} scheme`, true);
    });
  }

  test('the drawing and the labels are hidden from assistive technology', async ({ page }) => {
    await openDawcore(page, 'basic.html');
    expect((await rulerGeometry(page, 'dawcore')).hidden).toBe(true);
  });

  test('a timeline at the clip-time limit renders its ruler within 2 s, with at most 3 canvases', async ({
    page,
  }) => {
    await openDawcore(page, 'annotations.html');
    // The timeline reaches the end of the last annotation (temporal mode): an
    // end a second below 2^22 s, the clip-time limit the annotation store holds
    // every time under (#1141).
    const END = 2 ** 22 - 1;
    const result = await page.evaluate(
      async ({ end }) => {
        const editor = document.querySelector('daw-editor')!;
        const { audioContext, samplesPerPixel } = editor as unknown as {
          audioContext: AudioContext;
          samplesPerPixel: number;
        };
        const width = Math.floor((end * audioContext.sampleRate) / samplesPerPixel);
        const ruler = editor.shadowRoot!.querySelector('daw-ruler') as unknown as RulerProbe;
        const annotations = document.querySelectorAll('daw-annotation');
        const start = performance.now();
        annotations[annotations.length - 1].setAttribute('end', String(end));
        while (ruler.totalWidth < width && performance.now() - start < 5000) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
        await ruler.updateComplete;
        await new Promise((resolve) => requestAnimationFrame(resolve));
        return {
          ms: performance.now() - start,
          width,
          totalWidth: ruler.totalWidth,
          canvases: ruler.shadowRoot!.querySelectorAll('canvas').length,
          labels: ruler.shadowRoot!.querySelectorAll('.label').length,
        };
      },
      { end: END }
    );
    test.info().annotations.push({ type: `${END} s`, description: JSON.stringify(result) });
    expect(result.width).toBeGreaterThan(1e8);
    expect(result.totalWidth).toBeGreaterThanOrEqual(result.width);
    expect(result.ms).toBeLessThan(2000);
    expect(result.canvases).toBeGreaterThan(0);
    expect(result.canvases).toBeLessThanOrEqual(3);
    expect(result.labels).toBeGreaterThan(0);
  });

  test('labels do not overlap at 200 % text size, in time and beats mode', async ({ page }) => {
    await openDawcore(page, 'beats-grid.html');
    await page.addStyleTag({ content: LARGE_ROOT_FONT });
    // 0.7rem at a 32 px root. Each change renders the ruler again, which
    // reads the root font size. Zoom levels from close to far.
    const fontSize = '22.4px';
    for (const samplesPerPixel of [128, 256, 512, 1024, 2048, 4096, 8192, 16384, 44100]) {
      await setEditor(page, { scaleMode: 'temporal', timelineAxis: 'time', samplesPerPixel });
      const what = `dawcore temporal, ${samplesPerPixel} samples per pixel`;
      await expectNoLabelOverlap(page, 'dawcore', what, fontSize);
    }
    for (const samplesPerPixel of [75, 150, 300, 600, 1200, 2400, 4800, 9600]) {
      await setEditor(page, { scaleMode: 'beats', timelineAxis: 'beats', samplesPerPixel });
      const what = `dawcore beats, ${samplesPerPixel} samples per pixel`;
      await expectNoLabelOverlap(page, 'dawcore', what, fontSize);
    }
  });

  // Long labels, at zooms where a label width estimate made at a 16 px root
  // lets them overlap at a 32 px root (see the header).
  test('labels do not overlap at 200 % text size where hours are labelled', async ({ page }) => {
    await openDawcore(page, 'beats-grid.html');
    await page.addStyleTag({ content: LARGE_ROOT_FONT });
    // Hours: 0.08 px a second, where the ruler steps by 15 minutes if its
    // labels ("1:00:00") are taken for their 16 px width.
    const sampleRate = await page.evaluate(
      () =>
        (document.querySelector('daw-editor') as unknown as { audioContext: AudioContext })
          .audioContext.sampleRate
    );
    const samplesPerPixel = Math.round(sampleRate / HOURS_PIXELS_PER_SECOND);
    await setEditor(page, { scaleMode: 'temporal', timelineAxis: 'time', samplesPerPixel });
    await expect
      .poll(async () => (await rulerGeometry(page, 'dawcore')).labels.map((l) => l.text))
      .toContain('1:00:00');
    await expectNoLabelOverlap(
      page,
      'dawcore',
      `dawcore temporal, ${samplesPerPixel} samples per pixel`,
      LARGE_DAWCORE_LABEL
    );
  });

  test('labels do not overlap at 200 % text size at four-digit bars', async ({ page }) => {
    await openDawcore(page, 'beats-grid.html');
    await page.addStyleTag({ content: LARGE_ROOT_FONT });
    // 12 px a beat, scrolled to the start of bar 1000.
    const { signature, sampleRate } = await page.evaluate(() => {
      const editor = document.querySelector('daw-editor') as unknown as {
        timeSignature: [number, number];
        audioContext: AudioContext;
      };
      return { signature: editor.timeSignature, sampleRate: editor.audioContext.sampleRate };
    });
    const [beats, unit] = signature;
    const samplesPerPixel = (sampleRate * 60) / ZOOM_TEMPO / LONG_BAR_PIXELS_PER_BEAT;
    const barPixels = beats * (4 / unit) * LONG_BAR_PIXELS_PER_BEAT;
    await setEditor(page, { scaleMode: 'beats', timelineAxis: 'beats', samplesPerPixel });
    await scrollTimeline(page, 'dawcore', Math.round((LONG_BAR - 1) * barPixels));
    // The state meant: the first bar labelled on screen is bar 1000, or
    // 1001 where the ruler labels every other bar.
    await expect.poll(() => firstBarOnScreen(page)).toBeGreaterThanOrEqual(LONG_BAR);
    expect(await firstBarOnScreen(page), 'the first bar labelled on screen').toBeLessThanOrEqual(
      LONG_BAR + 1
    );
    await expectNoLabelOverlap(
      page,
      'dawcore',
      `dawcore beats, ${samplesPerPixel} samples per pixel, bar ${LONG_BAR}`,
      LARGE_DAWCORE_LABEL
    );
  });

  test('labels are spaced again when only the root font size changes', async ({ page }) => {
    await openDawcore(page, 'beats-grid.html');
    // Hour labels, where the label width sets the spacing (see the header).
    const sampleRate = await page.evaluate(
      () =>
        (document.querySelector('daw-editor') as unknown as { audioContext: AudioContext })
          .audioContext.sampleRate
    );
    const samplesPerPixel = Math.round(sampleRate / HOURS_PIXELS_PER_SECOND);
    await setEditor(page, { scaleMode: 'temporal', timelineAxis: 'time', samplesPerPixel });
    await expect
      .poll(async () => (await rulerGeometry(page, 'dawcore')).labels.map((l) => l.text))
      .toContain('1:00:00');
    await expectRespacedForRootFont(
      page,
      'dawcore',
      `dawcore temporal, ${samplesPerPixel} samples per pixel`
    );
  });
});
