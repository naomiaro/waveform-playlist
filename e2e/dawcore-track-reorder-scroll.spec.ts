/**
 * dawcore: a dragged track held near the edge of what is shown scrolls it
 * (#1427), as in the React editor: the editor's own scroll area first, then the
 * page. The rule is core's `createEdgeScroll`; its steps are compared with
 * dnd-kit's in packages/react (`edgeScrollRule.test.ts`).
 *
 * Runs against the dawcore-native Vite example (see dawcore-spectrogram.spec.ts),
 * basic.html, whose five rows are 100 px high.
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const WINDOW = { width: 1200, height: 420 };
const NAMES = ['Kick', 'Claps', 'HiHat', 'Bass', 'Synth'];

interface Editor extends HTMLElement {
  tracks: Array<{ trackId: string; name: string }>;
  arrangement: { sources: { getSnapshot(): { isLoading: boolean } } } | null;
  trackReordering: boolean;
}

const order = (page: Page) =>
  page.evaluate(() =>
    (document.querySelector('daw-editor') as unknown as Editor).tracks.map((t) => t.name)
  );

/** How far the page and the editor's scroll area are scrolled. */
const scrolled = (page: Page) =>
  page.evaluate(() => ({
    page: window.scrollY,
    editor: document.querySelector('daw-editor')!.shadowRoot!.querySelector('.scroll-area')!
      .scrollTop,
  }));

async function press(page: Page, name: string) {
  const grip = page.locator('daw-editor .controls-row').nth(NAMES.indexOf(name));
  const box = (await grip.locator('daw-track-grip').boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  return at;
}

/**
 * What each of the next frames shows, read after it is drawn: the dragged row's
 * top, and how far the rows are from their lanes.
 */
const framesOf = (page: Page, dragged: string, count: number) =>
  page.evaluate(
    async ({ dragged, count }) => {
      const editor = document.querySelector('daw-editor') as unknown as Editor;
      const root = editor.shadowRoot!;
      const top = (selector: string, id: string) =>
        root.querySelector(`${selector}[data-track-id="${id}"]`)!.getBoundingClientRect().top;
      const frames = [];
      for (let i = 0; i < count; i++) {
        await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
        const others = editor.tracks.filter(({ name }) => name !== dragged);
        const { trackId } = editor.tracks.find(({ name }) => name === dragged)!;
        frames.push({
          at: window.scrollY + root.querySelector('.scroll-area')!.scrollTop,
          row: top('.controls-row', trackId),
          apart: Math.max(
            ...others.map((t) =>
              Math.abs(top('.controls-row', t.trackId) - top('.track-row', t.trackId))
            )
          ),
        });
      }
      return frames;
    },
    { dragged, count }
  );

test.describe(
  'dawcore: a dragged track near the edge scrolls (#1427)',
  { tag: '@webcomponents' },
  () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(WINDOW);
      await page.goto(`${BASE}/basic.html`);
      await page.evaluate(() => {
        (document.querySelector('daw-editor') as unknown as Editor).trackReordering = true;
        document.body.style.paddingBottom = '600px';
      });
      await page.waitForFunction((count) => {
        const editor = document.querySelector('daw-editor') as unknown as Editor | null;
        return (
          editor?.tracks.length === count &&
          editor.arrangement?.sources.getSnapshot().isLoading === false &&
          editor.shadowRoot?.querySelectorAll('daw-track-controls').length === count
        );
      }, NAMES.length);
    });

    test('the page: down to a place that was below the window, and back up', async ({ page }) => {
      const at = await press(page, 'Kick');
      const { row } = (await framesOf(page, 'Kick', 1))[0];
      const low = WINDOW.height - 6;
      await page.mouse.move(at.x, low, { steps: 5 });

      const frames = await framesOf(page, 'Kick', 12);
      expect(frames[11].at).toBeGreaterThan(frames[0].at + 100);
      for (const frame of frames) {
        expect(frame.row).toBeCloseTo(row + low - at.y, 0);
        expect(frame.apart).toBeLessThan(1);
      }

      await expect.poll(async () => (await scrolled(page)).page).toBeGreaterThan(350);
      await page.mouse.move(at.x, 6, { steps: 5 });
      await expect.poll(async () => (await scrolled(page)).page).toBe(0);
      await page.keyboard.press('Escape');
      await page.mouse.up();
      expect(await order(page)).toEqual(NAMES);

      // Again, and let go there.
      await press(page, 'Kick');
      await page.mouse.move(at.x, low, { steps: 5 });
      await expect.poll(async () => (await scrolled(page)).page).toBeGreaterThan(350);
      await page.mouse.up();
      await expect.poll(() => order(page)).toEqual(['Claps', 'HiHat', 'Bass', 'Synth', 'Kick']);
      const { page: left } = await scrolled(page);
      await page.waitForTimeout(200);
      expect((await scrolled(page)).page).toBe(left);
    });

    test('an editor that scrolls by itself: it scrolls to its end before the page does', async ({
      page,
    }) => {
      await page.evaluate(() => {
        (document.querySelector('daw-editor') as HTMLElement).style.height = '260px';
      });
      const at = await press(page, 'Kick');
      const area = (await page.locator('daw-editor .scroll-area').boundingBox())!;
      const { row } = (await framesOf(page, 'Kick', 1))[0];
      const low = area.y + area.height - 10;
      await page.mouse.move(at.x, low, { steps: 5 });

      const frames = await framesOf(page, 'Kick', 8);
      expect(frames[7].at).toBeGreaterThan(frames[0].at + 50);
      for (const frame of frames) {
        expect(frame.row).toBeCloseTo(row + low - at.y, 0);
        expect(frame.apart).toBeLessThan(1);
      }
      expect((await scrolled(page)).page).toBe(0);

      const end = await page
        .locator('daw-editor .scroll-area')
        .evaluate((el) => el.scrollHeight - el.clientHeight);
      expect(end).toBeGreaterThan(200);
      await expect.poll(async () => (await scrolled(page)).editor).toBeCloseTo(end, 0);
      await page.mouse.up();
      await expect.poll(() => order(page)).toEqual(['Claps', 'HiHat', 'Bass', 'Synth', 'Kick']);
    });

    test('a grip of its own under an editor that scrolls: a small move leaves the track where it is', async ({
      page,
    }) => {
      await page.evaluate(() => {
        const editor = document.querySelector('daw-editor') as unknown as Editor;
        editor.style.height = '200px';
        const grip = Object.assign(document.createElement('daw-track-grip'), {
          trackId: editor.tracks[0].trackId,
          editor,
        });
        grip.style.cssText = 'position: fixed; left: 300px; bottom: 30px';
        document.body.append(grip);
      });
      const button = page.locator('body > daw-track-grip').getByRole('button');
      await expect(button).toBeEnabled();
      const box = (await button.boundingBox())!;
      const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      const area = (await page.locator('daw-editor .scroll-area').boundingBox())!;
      expect(at.y).toBeGreaterThan(area.y + area.height);
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.move(at.x, at.y + 12, { steps: 4 });
      await expect(
        page.locator('daw-editor .controls-row').first(),
        'the drag has started'
      ).toHaveAttribute('style', /translateY\(12px\)/);
      await page.waitForTimeout(200);
      expect(await scrolled(page)).toEqual({ page: 0, editor: 0 });
      await page.mouse.up();
      expect(await order(page)).toEqual(NAMES);
    });

    test('a pointer beside the editor does not scroll it', async ({ page }) => {
      await page.evaluate(() => {
        const editor = document.querySelector('daw-editor') as HTMLElement;
        editor.style.height = '260px';
        editor.style.width = '500px';
        // Only the editor can scroll.
        document.documentElement.style.overflow = 'clip';
        document.body.style.paddingBottom = '0';
        document.body.style.height = '100vh';
      });
      const at = await press(page, 'Kick');
      const area = (await page.locator('daw-editor .scroll-area').boundingBox())!;
      const low = area.y + area.height - 10;
      await page.mouse.move(at.x, at.y + 10);
      await page.mouse.move(area.x + area.width + 200, low, { steps: 3 });
      await page.waitForTimeout(200);
      expect((await scrolled(page)).editor).toBe(0);
      await page.mouse.move(at.x, low);
      await expect.poll(async () => (await scrolled(page)).editor).toBeGreaterThan(100);
      await page.keyboard.press('Escape');
      await page.mouse.up();
    });

    test('a page written from right to left, with the names at the right', async ({ page }) => {
      await page.evaluate(() => {
        document.documentElement.dir = 'rtl';
        (document.querySelector('daw-editor') as HTMLElement).style.height = '260px';
      });
      const at = await press(page, 'Kick');
      const area = (await page.locator('daw-editor .scroll-area').boundingBox())!;
      expect(at.x).toBeGreaterThan(area.x + area.width);
      const low = area.y + area.height - 10;
      await page.mouse.move(at.x, low, { steps: 5 });
      await expect.poll(async () => (await scrolled(page)).editor).toBeGreaterThan(50);
      const { editor: from } = await scrolled(page);
      await page.mouse.move(area.x + area.width / 2, low, { steps: 5 });
      await expect.poll(async () => (await scrolled(page)).editor).toBeGreaterThan(from + 50);
      expect((await scrolled(page)).page).toBe(0);
      await page.keyboard.press('Escape');
      await page.mouse.up();
    });

    test('a pane narrower than the track names: the pane, not the page', async ({ page }) => {
      const low = await page.evaluate((height) => {
        const editor = document.querySelector('daw-editor') as HTMLElement;
        const pane = document.createElement('div');
        pane.id = 'pane';
        pane.style.cssText = `width: 150px; height: ${height - 20}px; overflow: auto`;
        editor.replaceWith(pane);
        editor.style.width = '600px';
        pane.append(editor);
        pane.append(Object.assign(document.createElement('div'), { style: 'height: 600px' }));
        pane.scrollIntoView({ block: 'start', behavior: 'instant' });
        return pane.getBoundingClientRect().bottom - 10;
      }, WINDOW.height);
      await expect(page.locator('daw-editor daw-track-controls')).toHaveCount(NAMES.length);
      const { page: from } = await scrolled(page);
      const at = await press(page, 'Kick');
      expect(at.x).toBeLessThan(150);
      // In the lower fifth of the pane and in that of the window.
      expect(low).toBeGreaterThan(WINDOW.height * 0.8);
      await page.mouse.move(at.x, low, { steps: 5 });
      const pane = page.locator('#pane');
      await expect.poll(() => pane.evaluate((el) => el.scrollTop)).toBeGreaterThan(100);
      expect((await scrolled(page)).page).toBe(from);
      await page.keyboard.press('Escape');
      await page.mouse.up();
    });

    test('a grip pressed near the edge and moved away from it scrolls nothing', async ({
      page,
    }) => {
      await page.evaluate(() => {
        // Room to put the row low in the window.
        document.body.style.paddingTop = '300px';
        const editor = document.querySelector('daw-editor')!;
        const rows = editor.shadowRoot!.querySelectorAll('.controls-row');
        const { top } = rows[2].getBoundingClientRect();
        window.scrollBy(0, top - 355);
      });
      const { page: from } = await scrolled(page);
      const at = await press(page, 'HiHat');
      // Still in the lower fifth after the move.
      expect(at.y - 20).toBeGreaterThan(WINDOW.height * 0.8);
      await page.mouse.move(at.x, at.y - 20, { steps: 4 });
      await page.waitForTimeout(200);
      expect((await scrolled(page)).page).toBe(from);
      await page.keyboard.press('Escape');
      await page.mouse.up();
    });
  }
);
