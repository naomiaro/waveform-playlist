/**
 * Automatic scroll: the playhead stands still in the middle, on a whole device
 * pixel, and the timeline moves by device pixels. `deviceScaleFactor` only
 * emulates a dense screen: there Chromium keeps a scroll position in whole CSS
 * pixels, as WebKit does. Started with a scale of its own it keeps device
 * pixels, as on a real display, so both are run.
 */
import { chromium, expect, test, type Page } from '@playwright/test';

test.use({ deviceScaleFactor: 2 });

const TAGS = { tag: ['@react', '@spectrogram'] };

interface Frame {
  /** From the left edge of the scroll area, in CSS pixels. */
  readonly line: number;
  readonly content: number;
  readonly label: number;
}

/** What is on the screen in each frame of `ms`. */
const watchFrames = (page: Page, ms: number) =>
  page.evaluate(
    (length) =>
      new Promise<Frame[]>((resolve) => {
        const area = document.querySelector('[data-scroll-container]')!;
        const left = (element: Element) =>
          element.getBoundingClientRect().left - area.getBoundingClientRect().left;
        const frames: Frame[] = [];
        const start = performance.now();
        const look = () => {
          frames.push({
            line: left(area.querySelector('[data-playhead]')!),
            content: left(area.firstElementChild!),
            label: left(area.querySelector('[data-scroll-pinned]')!),
          });
          if (performance.now() - start < length) requestAnimationFrame(look);
          else resolve(frames);
        };
        requestAnimationFrame(look);
      }),
    ms
  );

async function expectSteady(page: Page, baseURL: string | undefined) {
  const ratio = await page.evaluate(() => window.devicePixelRatio);
  await page.goto(`${baseURL}/examples/mir-spectrogram`);
  await expect(page.locator('[data-waveform-state="ready"]')).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: 'Track menu' }).first().click();
  await page.getByRole('radio', { name: 'Spectrogram', exact: true }).click();
  await page.getByRole('button', { name: 'Track menu' }).first().click();
  await page.getByText('Spectrogram Settings...').first().click();
  const dialog = page.locator('dialog[open]');
  await dialog.getByRole('checkbox', { name: 'Show Frequency Labels' }).check();
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-scroll-pinned]')).toHaveCount(1);
  await expect(page.getByRole('checkbox', { name: 'Automatic Scroll' })).toBeChecked();

  // Past the first half of the view, so that the timeline has to move.
  const area = page.locator('[data-scroll-container]');
  const box = (await area.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.7, box.y + 120);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const scrollLeft = () => area.evaluate((el) => el.scrollLeft);
  await expect.poll(scrollLeft).toBeGreaterThan(50);

  const frames = await watchFrames(page, 3000);
  // Where things are is read in floats of a pixel: to a hundredth.
  const places = (key: keyof Frame) => [...new Set(frames.map((f) => Math.round(f[key] * 100)))];
  expect(places('line')).toHaveLength(1);
  expect(places('label')).toHaveLength(1);
  // On a device pixel: between two, the line is blurred.
  const edge = await area.evaluate((el) => el.getBoundingClientRect().left);
  const linePixel = (edge + frames[0].line) * ratio;
  expect(Math.abs(linePixel - Math.round(linePixel))).toBeLessThan(0.05);
  const content = places('content');
  // About 6 px a second, in steps of one device pixel.
  expect(content.length).toBeGreaterThan(12);
  expect(content.slice(1).every((at, i) => Math.abs((content[i] - at) * ratio - 100) < 3)).toBe(
    true
  );

  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  // At rest the timeline is where the scroll position says.
  expect(await area.evaluate((el) => (el.firstElementChild as HTMLElement).style.translate)).toBe(
    ''
  );
}

test(
  'zoomed out, the playhead and the frequency labels stand still while the timeline moves by half pixels',
  TAGS,
  async ({ page, baseURL }) => expectSteady(page, baseURL)
);

test('the same on a display scaled to 125%', TAGS, async ({ baseURL }) => {
  const browser = await chromium.launch({ args: ['--force-device-scale-factor=1.25'] });
  try {
    const context = await browser.newContext({ viewport: null, deviceScaleFactor: undefined });
    const page = await context.newPage();
    expect(await page.evaluate(() => window.devicePixelRatio)).toBe(1.25);
    await expectSteady(page, baseURL);
  } finally {
    await browser.close();
  }
});
