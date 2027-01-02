/**
 * dawcore: a clip that is moved and held near an edge of what is shown scrolls it
 * (#1427), as in the React editor: the timeline sideways, the page up and down. The
 * rule is core's `createEdgeScroll`; that it is dnd-kit's is checked in packages/react
 * (`edgeScrollRule.test.ts`).
 *
 * Runs against the dawcore-native Vite example (see dawcore-spectrogram.spec.ts),
 * multiclip.html, at 1024 samples per pixel. The clip is the one on the HiHat track:
 * it has the track to itself, so nothing stops it but the start of the timeline.
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const WINDOW = { width: 1200, height: 420 };
const TRACK = 'HiHat';
/** From an edge of the scroll area, in pixels: well inside its zone. */
const NEAR_EDGE = 5;

interface Editor extends HTMLElement {
  tracks: Array<{ trackId: string; name: string; clips: Array<{ start: number }> }>;
  arrangement: {
    sources: { getSnapshot(): { isLoading: boolean } };
    getTracks(): Array<{ id: string; clips: Array<{ start: number; duration: number }> }>;
  } | null;
}
interface Probe {
  /** The box of the clip, and that of the scroll area, in the viewport. */
  readonly clip: { readonly left: number; readonly right: number; readonly top: number };
  readonly area: { readonly left: number; readonly right: number };
  readonly scrollLeft: number;
  readonly pageY: number;
  /** In seconds, as the arrangement has it. */
  readonly start: number;
  readonly duration: number;
}
type WithProbe = typeof window & { probe(): Probe; atRelease: Probe | null };

const probe = (page: Page) => page.evaluate(() => (window as WithProbe).probe());

/** Where the pointer presses: the clip's header, or the middle of its right edge. */
async function press(page: Page, part: 'header' | 'right edge') {
  const { clip, area } = await probe(page);
  const at =
    part === 'header'
      ? { x: (Math.max(clip.left, area.left) + Math.min(clip.right, area.right)) / 2, y: 8 }
      : { x: clip.right - 2, y: 50 };
  const to = { x: Math.round(at.x), y: Math.round(clip.top + at.y) };
  await page.mouse.move(to.x, to.y);
  await page.mouse.down();
  return { ...to, clipLeft: clip.left };
}

/** Lets go, and checks that the clip is where it was drawn, in the view and in the arrangement. */
async function dropWhereDrawn(page: Page) {
  const { start: before } = await probe(page);
  await page.mouse.up();
  await expect.poll(async () => (await probe(page)).start).not.toBe(before);
  const { drawn, pxPerSecond } = await page.evaluate(() => ({
    drawn: (window as WithProbe).atRelease!,
    pxPerSecond: 48000 / 1024,
  }));
  const dropped = await probe(page);
  expect(dropped.scrollLeft).toBe(drawn.scrollLeft);
  expect(dropped.clip.left).toBeCloseTo(drawn.clip.left, 0);
  const onTimeline = dropped.clip.left - dropped.area.left + dropped.scrollLeft;
  expect(Math.abs(dropped.start * pxPerSecond - onTimeline)).toBeLessThan(2);
  return dropped;
}

/**
 * How much of the part of the clip that is on screen has a canvas over it (0 to 1), and
 * whether something is drawn on it.
 */
const drawing = (page: Page) =>
  page.evaluate(() => {
    const { clip, area } = (window as WithProbe).probe();
    const from = Math.max(clip.left, area.left);
    const to = Math.min(clip.right, area.right);
    const waveform = document
      .querySelector('daw-editor')!
      .shadowRoot!.querySelector('[data-probe] daw-waveform')!;
    const canvases = [...waveform.shadowRoot!.querySelectorAll('canvas')].map((canvas) => ({
      canvas,
      box: canvas.getBoundingClientRect(),
    }));
    const onScreen = canvases.filter(({ box }) => box.right > from && box.left < to);
    const covered = onScreen.reduce(
      (sum, { box }) => sum + Math.min(box.right, to) - Math.max(box.left, from),
      0
    );
    const hasInk = onScreen.some(({ canvas }) =>
      canvas
        .getContext('2d')!
        .getImageData(0, 0, canvas.width, canvas.height)
        .data.some((value) => value > 0)
    );
    return { covered: covered / (to - from), hasInk };
  });
const WHOLE = { covered: 1, hasInk: true };

test.describe(
  'dawcore: a clip held near an edge while moved scrolls (#1427)',
  { tag: '@webcomponents' },
  () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(WINDOW);
      await page.goto(`${BASE}/multiclip.html`);
      await page.waitForFunction(() => {
        const editor = document.querySelector('daw-editor') as unknown as Editor | null;
        return (
          (editor?.tracks.length ?? 0) > 0 &&
          editor!.arrangement?.sources.getSnapshot().isLoading === false &&
          editor!.shadowRoot?.querySelector('.clip-header') != null
        );
      });
      await page.evaluate((name) => {
        document.body.style.paddingBottom = '900px';
        const editor = document.querySelector('daw-editor') as unknown as Editor;
        const root = editor.shadowRoot!;
        const { trackId } = editor.tracks.find((track) => track.name === name)!;
        const box = root.querySelector(`.track-row[data-track-id="${trackId}"] .clip-container`)!;
        box.setAttribute('data-probe', '');
        box.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        const area = root.querySelector('.scroll-area')!;
        const view = window as WithProbe;
        view.probe = () => {
          const track = editor.arrangement!.getTracks().find(({ id }) => id === trackId)!;
          const { left, right, top } = box.getBoundingClientRect();
          const shown = area.getBoundingClientRect();
          return {
            clip: { left, right, top },
            area: { left: shown.left, right: shown.right },
            scrollLeft: area.scrollLeft,
            pageY: window.scrollY,
            start: track.clips[0].start,
            duration: track.clips[0].duration,
          };
        };
        window.addEventListener('pointerup', () => (view.atRelease = view.probe()), {
          capture: true,
        });
      }, TRACK);
      await expect.poll(() => drawing(page)).toEqual(WHOLE);
    });

    test('the right edge, then the left one: the clip stays at the pointer and lands where it is drawn', async ({
      page,
    }) => {
      const scrollLeft = async () => (await probe(page)).scrollLeft;
      const at = await press(page, 'header');
      const right = (await probe(page)).area.right - NEAR_EDGE;
      await page.mouse.move(right, at.y, { steps: 6 });
      await expect.poll(scrollLeft).toBeGreaterThan(1200);
      expect((await probe(page)).clip.left).toBeCloseTo(at.clipLeft + right - at.x, 0);
      const far = await dropWhereDrawn(page);
      expect(far.start).toBeGreaterThan(25);
      // The scroll ended with the drag.
      await page.waitForTimeout(150);
      expect(await scrollLeft()).toBe(far.scrollLeft);

      const again = await press(page, 'header');
      const left = far.area.left + NEAR_EDGE;
      await page.mouse.move(left, again.y, { steps: 6 });
      await expect.poll(scrollLeft).toBeLessThan(far.scrollLeft - 300);
      expect((await probe(page)).clip.left).toBeCloseTo(again.clipLeft + left - again.x, 0);
      const back = await dropWhereDrawn(page);
      expect(back.start).toBeLessThan(far.start - 6);
      expect(back.pageY).toBe(far.pageY);
    });

    test('the waveform is drawn after a long scroll, after the drop and after a cancel', async ({
      page,
    }) => {
      const at = await press(page, 'header');
      const { area } = await probe(page);
      await page.mouse.move(area.right - NEAR_EDGE, at.y, { steps: 6 });
      await expect
        .poll(async () => (await probe(page)).scrollLeft, { timeout: 20000 })
        .toBeGreaterThan(5000);
      // Out of the zone, so that the picture can be read.
      await page.mouse.move((area.left + area.right) / 2, at.y, { steps: 3 });
      await expect.poll(() => drawing(page)).toEqual(WHOLE);

      await page.keyboard.press('Escape');
      await page.mouse.up();
      await page.evaluate(() => {
        document
          .querySelector('daw-editor')!
          .shadowRoot!.querySelector('.scroll-area')!
          .scrollTo({ left: 0, behavior: 'instant' });
      });
      expect((await probe(page)).start).toBe(4);
      await expect.poll(() => drawing(page)).toEqual(WHOLE);

      await press(page, 'header');
      await page.mouse.move(area.right - NEAR_EDGE, at.y, { steps: 6 });
      await expect
        .poll(async () => (await probe(page)).scrollLeft, { timeout: 20000 })
        .toBeGreaterThan(5000);
      await page.mouse.move((area.left + area.right) / 2, at.y, { steps: 3 });
      await dropWhereDrawn(page);
      await expect.poll(() => drawing(page)).toEqual(WHOLE);
    });

    test('down first, then into the corner: the page goes on down, and nothing goes sideways', async ({
      page,
    }) => {
      const at = await press(page, 'header');
      const before = await probe(page);
      const low = WINDOW.height - 8;
      // A drag starts with a move to the side.
      await page.mouse.move(at.x + 8, at.y, { steps: 3 });
      await page.mouse.move(at.x + 8, low, { steps: 6 });
      await expect.poll(async () => (await probe(page)).pageY).toBeGreaterThan(before.pageY + 50);
      const inCorner = before.area.right - NEAR_EDGE;
      await page.mouse.move(inCorner, low, { steps: 6 });
      const { pageY } = await probe(page);
      await expect.poll(async () => (await probe(page)).pageY).toBeGreaterThan(pageY + 200);
      const after = await probe(page);
      expect(after.scrollLeft).toBe(before.scrollLeft);
      expect(after.clip.left).toBeCloseTo(at.clipLeft + inCorner - at.x, 0);
      await page.keyboard.press('Escape');
      await page.mouse.up();
    });

    test('a trim held near the edge scrolls nothing', async ({ page }) => {
      const at = await press(page, 'right edge');
      const before = await probe(page);
      await page.mouse.move(at.x - 60, at.y, { steps: 6 });
      await page.mouse.move(before.area.right - NEAR_EDGE, WINDOW.height - 8, { steps: 6 });
      await page.waitForTimeout(300);
      const held = await probe(page);
      expect([held.scrollLeft, held.pageY]).toEqual([before.scrollLeft, before.pageY]);
      expect(held.clip.right).toBeGreaterThan(before.clip.right + 20);
      await page.mouse.up();
      await expect.poll(async () => (await probe(page)).duration).toBeGreaterThan(before.duration);
    });

    for (const scale of [0.5, 2]) {
      test(`in an editor drawn at a scale of ${scale}: the clip stays at the pointer`, async ({
        page,
      }) => {
        await page.evaluate((scale) => {
          const editor = document.querySelector('daw-editor') as HTMLElement;
          editor.style.cssText += `;transform: scale(${scale}); transform-origin: 0 0; width: ${100 / scale}%`;
        }, scale);
        await page.evaluate(() =>
          document
            .querySelector('daw-editor')!
            .shadowRoot!.querySelector('[data-probe]')!
            .scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
        );
        const at = await press(page, 'header');
        await page.mouse.move(at.x + 90, at.y, { steps: 6 });
        expect((await probe(page)).clip.left).toBeCloseTo(at.clipLeft + 90, 0);
        const { area, scrollLeft } = await probe(page);
        const right = Math.min(area.right, WINDOW.width) - NEAR_EDGE;
        await page.mouse.move(right, at.y, { steps: 6 });
        await expect
          .poll(async () => (await probe(page)).scrollLeft)
          .toBeGreaterThan(scrollLeft + 200);
        // To a whole pixel of the editor.
        const { clip } = await probe(page);
        expect(Math.abs(clip.left - (at.clipLeft + right - at.x))).toBeLessThanOrEqual(scale);
        await page.keyboard.press('Escape');
        await page.mouse.up();
      });
    }
  }
);
