/**
 * #1108: React's controls turned the browser's focus ring off (`outline:
 * none`) and drew a faint box-shadow in its place: 1.3 to 1.8:1 against what
 * is next to it, and nothing at all in forced colours, which drop
 * box-shadows. They now keep the browser's own ring, as `<daw-editor>`'s
 * controls do; `BaseSlider` and `BaseSelect`, which opt out of forced
 * colours, draw it in Highlight there.
 *
 * Each control is focused after a key press (so `:focus-visible` matches) and
 * screenshotted with 8 px around it, before and after. A pixel belongs to the
 * ring when its colour after focusing is at least 3:1 (WCAG 1.4.11) against
 * the colour the same pixel had before: what is next to the ring. The test
 * asks for at least three quarters of the control's perimeter in such
 * pixels: Chromium draws its ring partly over the control's own edge, where a
 * filled button's fill (Play's blue) is what the ring is compared with, and
 * the corners are rounded. The old faint rings give none.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';

const TAGS = { tag: ['@react', '@accessibility'] };

const SCHEMES = ['light', 'dark'] as const;
const FORCED = [false, true] as const;

/** Space around the control in the screenshots: the ring is drawn outside it. */
const PAD = 8;

/** Share of the control's perimeter that the ring's pixels must reach. */
const MIN_RING_SHARE = 0.75;

type Rgb = [number, number, number];

function luminance([r, g, b]: Rgb): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The RGB pixels of a screenshot of `clip`, decoded in the page. */
async function pixels(
  page: Page,
  clip: { x: number; y: number; width: number; height: number }
): Promise<Rgb[]> {
  const png = await page.screenshot({ clip });
  const flat = await page.evaluate(
    async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      return Array.from(ctx.getImageData(0, 0, img.width, img.height).data);
    },
    `data:image/png;base64,${png.toString('base64')}`
  );
  const out: Rgb[] = [];
  for (let i = 0; i < flat.length; i += 4) out.push([flat[i], flat[i + 1], flat[i + 2]]);
  return out;
}

/**
 * Focuses `control` from the keyboard and returns how many pixels around it
 * changed to a colour at least 3:1 against what was there, and its perimeter.
 */
async function ringPixels(page: Page, control: Locator) {
  await control.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  await control.evaluate((el) => (el as HTMLElement).blur());
  const box = (await control.boundingBox())!;
  const clip = {
    x: Math.max(0, box.x - PAD),
    y: Math.max(0, box.y - PAD),
    width: box.width + 2 * PAD,
    height: box.height + 2 * PAD,
  };
  const before = await pixels(page, clip);
  await page.keyboard.press('Shift');
  await control.focus();
  expect(await control.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
  let count = 0;
  await expect
    .poll(
      async () => {
        const after = await pixels(page, clip);
        count = after.filter((px, i) => contrast(px, before[i]) >= 3).length;
        return count;
      },
      { timeout: 5_000 }
    )
    .toBeGreaterThanOrEqual(MIN_RING_SHARE * 2 * (box.width + box.height));
  await control.evaluate((el) => (el as HTMLElement).blur());
  return count;
}

async function openPage(
  page: Page,
  baseURL: string | undefined,
  route: string,
  scheme: (typeof SCHEMES)[number],
  forced: boolean
) {
  await page.emulateMedia({ colorScheme: scheme, forcedColors: forced ? 'active' : 'none' });
  await page.goto(`${baseURL}/examples/${route}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
  await expect(page.locator('[data-waveform-state="ready"]').first()).toBeVisible({
    timeout: 60_000,
  });
}

test.describe('Focus ring of the React controls', TAGS, () => {
  for (const scheme of SCHEMES) {
    for (const forced of FORCED) {
      const where = `${scheme} scheme${forced ? ', forced colours' : ''}`;

      test(`track controls and transport buttons, ${where}`, async ({ page, baseURL }) => {
        await openPage(page, baseURL, 'stem-tracks', scheme, forced);
        const controls: [string, Locator][] = [
          ['Mute', page.getByRole('button', { name: 'Mute, Kick', exact: true })],
          ['Solo', page.getByRole('button', { name: 'Solo, Kick', exact: true })],
          ['reorder grip', page.getByRole('button', { name: 'Drag to reorder track Kick' })],
          ['move down', page.getByRole('button', { name: 'Move track down Kick' })],
          ['Play', page.getByRole('button', { name: 'Play', exact: true })],
        ];
        for (const [what, control] of controls) {
          await test.step(what, () => ringPixels(page, control));
        }
      });

      test(`sliders and a select, ${where}`, async ({ page, baseURL }) => {
        await openPage(page, baseURL, 'beats-and-bars', scheme, forced);
        const controls: [string, Locator][] = [
          ['track volume', page.getByRole('slider', { name: 'Volume, Kick', exact: true })],
          ['master volume', page.getByRole('slider', { name: 'Master Volume' })],
          ['select', page.getByRole('combobox', { name: 'Scale', exact: true })],
        ];
        for (const [what, control] of controls) {
          await test.step(what, () => ringPixels(page, control));
        }
      });

      test(`annotation download button and a time input, ${where}`, async ({ page, baseURL }) => {
        await openPage(page, baseURL, 'annotations', scheme, forced);
        const controls: [string, Locator][] = [
          ['download', page.getByRole('button', { name: 'Download JSON' })],
          ['time input', page.getByRole('textbox', { name: 'Start of audio selection' })],
        ];
        for (const [what, control] of controls) {
          await test.step(what, () => ringPixels(page, control));
        }
      });
    }
  }
});
