/**
 * The snap value decides alone whether a clip drag snaps and to what, in both
 * editors and both scale modes (#1139): a musical value snaps to the tempo's
 * grid, a time value to its step. Real pointer input in Chromium; the unit
 * tests cover every value.
 */
import { test, expect, type Page, type Locator } from '@playwright/test';

const DAWCORE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const RATE = 48000;
const BPM = 126; // both beats pages
const BEAT_SECONDS = 60 / BPM;

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(locator: Locator): Promise<Box> {
  await expect(locator).toBeVisible();
  await locator.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  let box: Box | null = null;
  await expect(async () => {
    box = await locator.boundingBox();
    expect(box).toBeTruthy();
  }).toPass({ timeout: 5000 });
  return box!;
}

/** Press, move right `dx` px in small paced steps (drag sensors sample on frames), release. */
async function dragRight(page: Page, handle: Locator, dx: number) {
  const box = await boxOf(handle);
  const x = box.x + Math.min(40, box.width / 2);
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(x + (dx * i) / 12, y);
    await page.waitForTimeout(30);
  }
  await page.mouse.up();
}

/** The console warnings about snap values, collected from the page's start. */
function snapWarnings(page: Page): string[] {
  const seen: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'warning' && /snap/i.test(message.text())) seen.push(message.text());
  });
  return seen;
}

/** True when `seconds` is a whole number of `step`s, within one sample. */
const onGrid = (seconds: number, step: number) =>
  Math.abs(seconds - Math.round(seconds / step) * step) <= 1 / RATE;

test.describe('snap value: React', { tag: '@react' }, () => {
  test("time scale, Snap 'Beat': a dragged clip starts on a beat of the tempo", async ({
    page,
    baseURL,
  }) => {
    const warnings = snapWarnings(page);
    await page.goto(`${baseURL}/examples/beats-and-bars`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
    await page.getByRole('combobox', { name: 'Scale' }).selectOption('temporal');
    await page.getByRole('combobox', { name: 'Snap' }).selectOption('beat');

    // The view draws a clip at the floor of its start in pixels (1024 samples
    // a pixel): a start on a beat is the floor of a whole number of beats.
    const beatPx = (BEAT_SECONDS * RATE) / 1024;
    const onBeatPx = (px: number) =>
      [Math.floor(px / beatPx), Math.ceil(px / beatPx)].some((k) => Math.floor(k * beatPx) === px);
    const clip = page.locator('[data-clip-container]').last();
    const leftOf = () =>
      clip.evaluate((el) => {
        const scroller = el.closest('[data-scroll-container]') as HTMLElement;
        return Math.round(
          el.getBoundingClientRect().left -
            scroller.getBoundingClientRect().left +
            scroller.scrollLeft
        );
      });
    const before = await leftOf();
    // A distance whose unsnapped landing is between two beats, so a drag that
    // did not snap fails.
    const dx = [37, 38, 39, 41, 43].find((d) => !onBeatPx(before + d))!;
    await dragRight(page, clip.locator('[data-clip-id]:not([data-boundary-edge])'), dx);

    await expect.poll(leftOf).not.toBe(before);
    const after = await leftOf();
    expect(onBeatPx(after), `left ${after}px is on a beat`).toBe(true);
    expect(warnings).toEqual([]);
  });
});

interface EditorProbe {
  effectiveSampleRate: number;
  arrangement: {
    getTracks(): ReadonlyArray<{
      id: string;
      name: string;
      clips: ReadonlyArray<{ id: string; start: number }>;
    }>;
    sources: { getSnapshot(): { isLoading: boolean } };
  };
}

/** The editor holds every declared track and every source has settled. */
async function openLoaded(page: Page, file: string) {
  await page.goto(`${DAWCORE}/${file}`);
  await page.waitForFunction(
    () => {
      const editor = document.querySelector('daw-editor') as unknown as EditorProbe | null;
      const declared = [...document.querySelectorAll('daw-track')].map(
        (t) => (t as unknown as { trackId: string }).trackId
      );
      const held = new Set(editor?.arrangement?.getTracks().map((t) => t.id) ?? []);
      return (
        declared.length > 0 &&
        declared.every((id) => held.has(id)) &&
        !editor!.arrangement.sources.getSnapshot().isLoading
      );
    },
    undefined,
    { timeout: 30000 }
  );
}

/** The HiHat track's one clip: its id and its start in seconds. */
const hiHat = (page: Page) =>
  page.evaluate(() => {
    const editor = document.querySelector('daw-editor') as unknown as EditorProbe;
    const clip = editor.arrangement.getTracks().find((t) => t.name === 'HiHat')!.clips[0];
    return { id: clip.id, start: clip.start };
  });

async function dragHiHat(page: Page, dx: number) {
  const { id, start } = await hiHat(page);
  await dragRight(page, page.locator(`daw-editor .clip-header[data-clip-id="${id}"]`), dx);
  await expect.poll(async () => (await hiHat(page)).start).not.toBe(start);
  return (await hiHat(page)).start;
}

test.describe('snap value: dawcore', { tag: '@webcomponents' }, () => {
  test("beats mode, Snap '1/16': a dragged clip starts on a sixteenth", async ({ page }) => {
    const warnings = snapWarnings(page);
    await openLoaded(page, 'beats-grid.html');
    await page.getByRole('combobox', { name: 'Snap' }).selectOption('1/16');
    const start = await dragHiHat(page, 37);
    expect(onGrid(start, BEAT_SECONDS / 4), `start ${start} s is on a sixteenth`).toBe(true);
    expect(warnings).toEqual([]);
  });

  test("time mode, Snap 'Centisecond': a dragged clip starts on a hundredth of a second", async ({
    page,
  }) => {
    const warnings = snapWarnings(page);
    await openLoaded(page, 'beats-grid.html');
    await page.getByRole('combobox', { name: 'Scale' }).selectOption('temporal');
    await page.getByRole('combobox', { name: 'Snap' }).selectOption('centisecond');
    // 37 px at 1024 samples a pixel is 0.789 s: off the hundredths.
    const start = await dragHiHat(page, 37);
    expect(onGrid(start, 0.01), `start ${start} s is on a hundredth`).toBe(true);
    expect(warnings).toEqual([]);
  });
});
