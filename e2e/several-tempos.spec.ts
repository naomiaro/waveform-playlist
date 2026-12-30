/**
 * A song whose tempo halves at bar 5, in React: the ruler and the grid have
 * their bars where the song plays them, and a musical snap goes to the same
 * beats. `<daw-editor>` has this in `dawcore-tempos.spec.ts` and its unit tests.
 */
import { test, expect, type Page } from '@playwright/test';

const PIXELS_PER_SECOND = 48000 / 1024;

async function openAt120(page: Page, baseURL: string | undefined) {
  await page.goto(`${baseURL}/examples/beats-and-bars`);
  await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
  await page.getByRole('spinbutton', { name: 'BPM' }).fill('120');
}

/** The timeline pixel of each bar line of the grid. */
const barLines = (page: Page) =>
  page
    .locator('[data-waveform-grid]')
    .evaluate((grid) =>
      [...grid.querySelectorAll('[data-grid-chunk]')].flatMap((chunk) =>
        [...chunk.querySelectorAll('[data-grid-line="major"]')].map(
          (line) =>
            parseFloat((chunk as HTMLElement).style.left) +
            parseFloat((line as HTMLElement).style.left)
        )
      )
    );

/** The pixel of a line at each of `seconds`. */
const pixelsOf = (seconds: number[]) => seconds.map((at) => Math.floor(at * PIXELS_PER_SECOND));

test.describe('a song of two tempos', { tag: '@react' }, () => {
  test('the bars get wider where the song slows down', async ({ page, baseURL }) => {
    await openAt120(page, baseURL);
    const upTo16s = async () => (await barLines(page)).filter((px) => px <= 16 * PIXELS_PER_SECOND);
    await expect.poll(upTo16s).toEqual(pixelsOf([0, 2, 4, 6, 8, 10, 12, 14, 16]));

    await page.getByRole('checkbox', { name: 'Half tempo from bar 5' }).check();
    await expect.poll(upTo16s).toEqual(pixelsOf([0, 2, 4, 6, 8, 12, 16]));
  });

  test("Snap 'Beat': a click past the change seeks to a beat of the slower tempo", async ({
    page,
    baseURL,
  }) => {
    await openAt120(page, baseURL);
    await page.getByRole('combobox', { name: 'Snap' }).selectOption('beat');
    const tracks = page.locator('[data-waveform-tracks]');
    const seekTo = async (seconds: number) => {
      // The area is taller than the viewport, and the site's bar covers its top.
      await tracks.evaluate((el) => el.scrollIntoView({ block: 'start' }));
      const box = await tracks.boundingBox();
      await page.mouse.click(box!.x + seconds * PIXELS_PER_SECOND, box!.y + 200);
    };
    const position = page.getByText(/^\d\d:\d\d:\d\d\.\d{3}$/);

    await seekTo(10.4);
    await expect(position).toHaveText('00:00:10.500');

    await page.getByRole('checkbox', { name: 'Half tempo from bar 5' }).check();
    await seekTo(10.4);
    await expect(position).toHaveText('00:00:10.000');
    // Before the change the beats are half a second apart, as they were.
    await seekTo(3.4);
    await expect(position).toHaveText('00:00:03.500');
  });

  test('the tempo cannot be changed while the song plays', async ({ page, baseURL }) => {
    await openAt120(page, baseURL);
    await page.getByRole('button', { name: 'Play' }).click();
    await expect(page.getByRole('spinbutton', { name: 'BPM' })).toBeDisabled();
    await page.getByRole('button', { name: 'Stop' }).click();
    await expect(page.getByRole('spinbutton', { name: 'BPM' })).toBeEnabled();
  });
});
