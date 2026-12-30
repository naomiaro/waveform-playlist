/**
 * Automatic scroll on a dense screen: the playhead stands still in the middle
 * and the timeline moves by device pixels, half a CSS pixel here. A browser
 * keeps a scroll position in whole CSS pixels, so zoomed out the line shook.
 */
import { expect, test, type Page } from '@playwright/test';

test.use({ deviceScaleFactor: 2 });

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

test(
  'zoomed out, the playhead and the frequency labels stand still while the timeline moves by half pixels',
  { tag: ['@react', '@spectrogram'] },
  async ({ page, baseURL }) => {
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
    const content = places('content');
    // About 6 px a second: some 35 places in 3 s, each half a pixel on.
    expect(content.length).toBeGreaterThan(20);
    expect(content.slice(1).every((at, i) => content[i] - at === 50)).toBe(true);

    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    // At rest the timeline is where the scroll position says.
    expect(await area.evaluate((el) => (el.firstElementChild as HTMLElement).style.translate)).toBe(
      ''
    );
  }
);
