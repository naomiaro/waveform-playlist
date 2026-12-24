/**
 * The playhead line of both editors in the browser (#1342): its own colour,
 * with a black or white edge on each side, on whole device pixels.
 *
 * The colours are read from the rendered pixels: a screenshot of a few pixels
 * around the line is drawn into a canvas in the page and one row of it read.
 * The zoom tests start a Chromium of their own with
 * `--force-device-scale-factor`: with Playwright's `deviceScaleFactor` the
 * page is painted at 1 and scaled, which blurs edges that a real zoom draws
 * sharp. The suite runs in Chromium only: Firefox blurs one side of an
 * `outline` or a `box-shadow` where Chromium draws both sharp, so a change of
 * how the edge is drawn needs a look at Firefox at 1.1 to 1.75
 * (`layout.css.devPixelsPerPx`), at many positions.
 */
import { test, expect, type Browser, type Page, type PlaywrightWorkerArgs } from '@playwright/test';

const REACT_TAGS = { tag: '@react' };
const WEBCOMPONENTS_TAGS = { tag: '@webcomponents' };

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

const BLACK = '#000000';
const WHITE = '#ffffff';
const DARK_THEME_LINE = '#3a8838';
const LIGHT_THEME_LINE = '#ff0000';
const DAWCORE_LINE = '#d08070';
/** Zooms at which 1 CSS pixel is not a whole number of device pixels. */
const FRACTIONAL_ZOOMS = [1.25, 1.5];
/** CSS pixels read on each side of the line. */
const MARGIN = 4;
/** Rows below the top of the line at which a row of pixels is read: in the first track. */
const ROW = 70;

/** beats-grid.html: 126 beats a minute of 960 ticks, 24 ticks a pixel. */
const DAWCORE_PX_PER_SECOND = ((126 / 60) * 960) / 24;
/** A place between two device pixels at every zoom tested. */
const BETWEEN_PIXELS = 151.4;

interface EditorProbe extends HTMLElement {
  seekTo(time: number): void;
  engine?: unknown;
  arrangement?: {
    getTracks(): readonly unknown[];
    sources: { getSnapshot(): { isLoading: boolean } };
  };
}

/** Runs in the page: the playhead line, in either editor. */
const LINE_SOURCE = `(() =>
  document.querySelector('[data-playhead]') ??
  document.querySelector('daw-editor').shadowRoot
    .querySelector('daw-playhead').shadowRoot.querySelector('div'))()`;

async function openReact(page: Page, baseURL: string | undefined, theme: 'light' | 'dark') {
  await page.goto(`${baseURL}/examples/beats-and-bars?docusaurus-theme=${theme}`);
  await expect(page.locator('[data-waveform-state="ready"]')).toBeVisible({ timeout: 60_000 });
}

async function openDawcore(page: Page) {
  await page.goto(`${DAWCORE_BASE}/beats-grid.html`);
  // Every declared track loaded: a waveform drawn later changes the pixels read.
  await page.waitForFunction(
    () => {
      const editor = document.querySelector('daw-editor') as EditorProbe | null;
      if (!editor?.engine || !editor.arrangement) return false;
      return (
        editor.arrangement.getTracks().length === editor.querySelectorAll('daw-track').length &&
        !editor.arrangement.sources.getSnapshot().isLoading
      );
    },
    null,
    { timeout: 60_000 }
  );
}

/** The line's box and its place on the timeline, in CSS pixels. */
const lineAt = (page: Page) =>
  page.evaluate((source) => {
    const line = (0, eval)(source) as HTMLElement;
    const { x, y } = line.getBoundingClientRect();
    return { x, y, px: new DOMMatrix(getComputedStyle(line).transform).m41 };
  }, LINE_SOURCE);

/** One row of pixels across the line, as runs of one colour: `#000000 #ff0000 #000000`. */
async function rowAcrossLine(page: Page): Promise<string[]> {
  const { x, y } = await lineAt(page);
  const shot = await page.screenshot({
    clip: { x: Math.floor(x) - MARGIN, y: Math.floor(y) + ROW, width: 2 * MARGIN + 2, height: 2 },
  });
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, image.width, 1);
    const colours = Array.from(
      { length: image.width },
      (_, i) =>
        '#' + [...data.slice(i * 4, i * 4 + 3)].map((v) => v.toString(16).padStart(2, '0')).join('')
    );
    return colours.filter((colour, i) => colour !== colours[i - 1]);
  }, shot.toString('base64'));
}

/** `line` with `edge` right beside it on both sides, and no blend of the two. */
async function expectLine(page: Page, line: string, edge: string) {
  await expect(async () => {
    const row = await rowAcrossLine(page);
    const at = row.indexOf(line);
    expect(row.slice(at - 1, at + 2), row.join(' ')).toEqual([edge, line, edge]);
  }).toPass({ timeout: 10_000 });
}

/** A click on the React timeline: its snap leaves the line's exact place between two pixels. */
async function clickTimeline(page: Page, px: number) {
  const { x, y, px: from } = await lineAt(page);
  await page.mouse.click(x - from + px, y + ROW);
  await page.mouse.move(0, 0);
  await expect.poll(async () => Math.abs((await lineAt(page)).px - px)).toBeLessThan(30);
}

/** A seek in dawcore to `px`: a click there is on a whole pixel already, or snapped to a beat. */
async function seekDawcore(page: Page, px: number) {
  await page.evaluate(
    (time) => document.querySelector<EditorProbe>('daw-editor')!.seekTo(time),
    px / DAWCORE_PX_PER_SECOND
  );
  await expect.poll(async () => Math.abs((await lineAt(page)).px - px)).toBeLessThan(0.5);
}

test.describe('The playhead edge: React editor', REACT_TAGS, () => {
  for (const [theme, line] of [
    ['dark', DARK_THEME_LINE],
    ['light', LIGHT_THEME_LINE],
  ] as const) {
    test(`the ${theme} theme's line has a black edge, on a whole pixel after a seek`, async ({
      page,
      baseURL,
    }) => {
      await openReact(page, baseURL, theme);
      await clickTimeline(page, 151);
      expect(Number.isInteger((await lineAt(page)).px)).toBe(true);
      await expectLine(page, line, BLACK);
    });
  }
});

test.describe('The playhead edge: dawcore editor', WEBCOMPONENTS_TAGS, () => {
  test('the default line has a black edge, on a whole pixel after a seek', async ({ page }) => {
    await openDawcore(page);
    await seekDawcore(page, BETWEEN_PIXELS);
    expect(Number.isInteger((await lineAt(page)).px)).toBe(true);
    await expectLine(page, DAWCORE_LINE, BLACK);
  });

  test("a page's own colour gets the edge that contrasts more, and transparent draws none", async ({
    page,
  }) => {
    await openDawcore(page);
    await seekDawcore(page, BETWEEN_PIXELS);
    const setProperty = (name: string, value: string) =>
      page.evaluate(
        ([n, v]) => document.querySelector<HTMLElement>('daw-editor')!.style.setProperty(n, v),
        [name, value]
      );

    await setProperty('--daw-playhead-color', '#960000');
    await expectLine(page, '#960000', WHITE);
    await setProperty('--daw-playhead-edge-color', '#0000ff');
    await expectLine(page, '#960000', '#0000ff');

    // Neither the line nor an edge: the row is what it is without the element.
    await setProperty('--daw-playhead-edge-color', '');
    await setProperty('--daw-playhead-color', 'transparent');
    const drawn = await rowAcrossLine(page);
    await page.evaluate((source) => {
      ((0, eval)(source) as HTMLElement).style.visibility = 'hidden';
    }, LINE_SOURCE);
    expect(drawn).toEqual(await rowAcrossLine(page));
  });
});

/** Runs `check` on a page of a Chromium started at a real device scale factor. */
async function atZoom(
  playwright: PlaywrightWorkerArgs['playwright'],
  zoom: number,
  check: (page: Page) => Promise<void>
) {
  const browser: Browser = await playwright.chromium.launch({
    args: [`--force-device-scale-factor=${zoom}`, '--window-size=1280,900'],
  });
  try {
    // The config's device sets a deviceScaleFactor, which `viewport: null` refuses.
    const context = await browser.newContext({ viewport: null, deviceScaleFactor: undefined });
    const page = await context.newPage();
    await check(page);
    expect(await page.evaluate(() => devicePixelRatio)).toBe(zoom);
  } finally {
    await browser.close();
  }
}

for (const zoom of FRACTIONAL_ZOOMS) {
  test(
    `React: the line and its edge are sharp at a zoom of ${zoom}`,
    REACT_TAGS,
    async ({ playwright, baseURL }) => {
      await atZoom(playwright, zoom, async (page) => {
        await openReact(page, baseURL, 'light');
        await clickTimeline(page, 151);
        await expectLine(page, LIGHT_THEME_LINE, BLACK);
      });
    }
  );

  test(
    `dawcore: the line and its edge are sharp at a zoom of ${zoom}`,
    WEBCOMPONENTS_TAGS,
    async ({ playwright }) => {
      await atZoom(playwright, zoom, async (page) => {
        await openDawcore(page);
        await seekDawcore(page, BETWEEN_PIXELS);
        await expectLine(page, DAWCORE_LINE, BLACK);
      });
    }
  );
}
