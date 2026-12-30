import { test, expect, type Page } from '@playwright/test';

/**
 * MIDI clip splitting example (#838)
 *
 * The page loads RedHotChiliPeppers-ScarTissue.mid (three tracks, one clip
 * each) and shows clip headers. Clicking inside a clip selects its track and
 * puts the playhead there; S splits the clip at the playhead. Both halves keep
 * the clip's notes, and each draws the part inside its own range.
 */

const TRACK_NAMES = ['Electric Guitar (Clean)', 'Distortion Guitar', 'Electric Bass (Finger)'];

/** The track row of the track at `index`, in file order (the rows follow it). */
const rowOf = (page: Page, index: number) => page.locator('[data-track-row]').nth(index);

/** The clip containers of the track at `index`. */
const clipsOfRow = (page: Page, index: number) =>
  rowOf(page, index).locator('[data-clip-container]');

/** A clip header in the track at `index`, by its exact text (headers without a drag provider carry no data attribute). */
const headerOf = (page: Page, index: number, text: string) =>
  rowOf(page, index).getByText(text, { exact: true });

/** How many canvases inside `container` have at least one painted pixel. */
async function paintedCanvases(container: ReturnType<Page['locator']>): Promise<number> {
  return container.evaluate(
    (el) =>
      Array.from(el.querySelectorAll('canvas')).filter((canvas) => {
        const ctx = canvas.getContext('2d');
        if (!ctx || canvas.width === 0 || canvas.height === 0) return false;
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) return true;
        return false;
      }).length
  );
}

/** A screenshot of the visible notes of the track at `index` (below its clip headers). */
async function notesBand(page: Page, index: number): Promise<string> {
  const row = await rowOf(page, index).boundingBox();
  expect(row).toBeTruthy();
  const viewport = page.viewportSize()!;
  const width = Math.min(row!.width, viewport.width - row!.x);
  const png = await page.screenshot({
    clip: { x: row!.x, y: row!.y + 26, width, height: row!.height - 30 },
  });
  return png.toString('base64');
}

/** The fraction of pixels that differ visibly between two screenshots of one size. */
async function differingFraction(page: Page, a: string, b: string): Promise<number> {
  return page.evaluate(
    async ([first, second]) => {
      const pixels = async (base64: string) => {
        const img = new Image();
        img.src = `data:image/png;base64,${base64}`;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.width, img.height).data;
      };
      const [pa, pb] = [await pixels(first), await pixels(second)];
      let differing = 0;
      for (let i = 0; i < pa.length; i += 4) {
        const d =
          Math.abs(pa[i] - pb[i]) +
          Math.abs(pa[i + 1] - pb[i + 1]) +
          Math.abs(pa[i + 2] - pb[i + 2]);
        if (d > 48) differing++;
      }
      return differing / (pa.length / 4);
    },
    [a, b]
  );
}

/** Click inside the first clip of the clean guitar, `xOffset` px from its left edge. */
async function clickCleanGuitar(page: Page, xOffset: number) {
  const box = await clipsOfRow(page, 0).first().boundingBox();
  expect(box).toBeTruthy();
  await page.mouse.click(box!.x + xOffset, box!.y + box!.height / 2);
}

/** Click inside the clean guitar's clip, `xOffset` px from its left edge, and press S. */
async function splitCleanGuitar(page: Page, xOffset = 300) {
  await clickCleanGuitar(page, xOffset);
  await page.keyboard.press('s');
}

test.describe('MIDI Clip Splitting Example', { tag: ['@react', '@midi'] }, () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/midi-split`);
    await page.waitForSelector('h1:has-text("MIDI Clip Splitting")', { timeout: 30000 });
    await expect(page.locator('[data-track-row][data-track-kind="midi"]')).toHaveCount(3, {
      timeout: 30000,
    });
    // The rows are drawn before the engine is attached; a Play before the
    // first ready does nothing and queues nothing (#1201)
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
  });

  test('renders three MIDI tracks, one clip each, with a header named after its track', async ({
    page,
  }) => {
    await expect(page.locator('[data-clip-container]')).toHaveCount(3);
    for (const [index, name] of TRACK_NAMES.entries()) {
      await expect(clipsOfRow(page, index)).toHaveCount(1);
      await expect(headerOf(page, index, name)).toHaveCount(1);
    }
  });

  // #823: the split key is S alone. With a modifier held the key is the
  // browser's (Cmd/Ctrl+S is Save) or the app's own shortcut.
  test('S with Ctrl, Cmd, Alt or Shift held does not split', async ({ page }) => {
    await clickCleanGuitar(page, 300);
    await page.evaluate(() => {
      (window as unknown as { __prevented: string[] }).__prevented = [];
      window.addEventListener('keydown', (e) => {
        if (e.key.toLowerCase() !== 's') return;
        // After every listener of this dispatch has run
        setTimeout(() => {
          if (e.defaultPrevented) {
            (window as unknown as { __prevented: string[] }).__prevented.push(
              [e.ctrlKey && 'Ctrl', e.metaKey && 'Meta', e.altKey && 'Alt', e.shiftKey && 'Shift']
                .filter(Boolean)
                .join('+') || 'none'
            );
          }
        }, 0);
      });
    });
    for (const combo of ['Control+s', 'Meta+s', 'Alt+s', 'Shift+s', 'Meta+Shift+s']) {
      await page.keyboard.press(combo);
    }
    await page.waitForTimeout(300);
    await expect(page.locator('[data-clip-container]')).toHaveCount(3);
    expect(
      await page.evaluate(() => (window as unknown as { __prevented: string[] }).__prevented)
    ).toEqual([]);

    // The key alone still splits, and its default is prevented
    await page.keyboard.press('s');
    await expect(page.locator('[data-clip-container]')).toHaveCount(4);
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __prevented: string[] }).__prevented))
      .toEqual(['none']);
  });

  test('S splits the clip under the playhead: two halves, both drawing notes', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await clickCleanGuitar(page, 300);
    // Let the click's redraw (selected track, playhead) settle before the picture
    await page.waitForTimeout(300);
    // The click focused the timeline, and the key press shows its focus ring:
    // it is no part of the picture compared here.
    await page.addStyleTag({ content: '[data-focus-ring] { display: none !important; }' });
    const before = await notesBand(page, 0);
    await page.keyboard.press('s');

    const halves = clipsOfRow(page, 0);
    await expect(halves).toHaveCount(2);
    await expect(page.locator('[data-clip-container]')).toHaveCount(4);
    // A header shows the clip's name (#1168), and the split names the halves
    // after the clip, as in <daw-editor>
    await expect(headerOf(page, 0, `${TRACK_NAMES[0]} (1)`)).toHaveCount(1);
    await expect(headerOf(page, 0, `${TRACK_NAMES[0]} (2)`)).toHaveCount(1);
    // Both halves keep the notes: each draws some (before #838 they lost them)
    await expect(async () => {
      expect(await paintedCanvases(halves.nth(0))).toBeGreaterThan(0);
      expect(await paintedCanvases(halves.nth(1))).toBeGreaterThan(0);
    }).toPass({ timeout: 5000 });
    // Each half draws the notes of its own range: the picture of the row does not change.
    // A half that ignored its offset would draw the song's first notes again at the cut.
    await page.waitForTimeout(300);
    expect(await differingFraction(page, before, await notesBand(page, 0))).toBeLessThan(0.01);
    // The other tracks are untouched
    await expect(clipsOfRow(page, 1)).toHaveCount(1);
    await expect(clipsOfRow(page, 2)).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('Undo brings the clip back as one; Redo splits it again', async ({ page }) => {
    await splitCleanGuitar(page);
    await expect(clipsOfRow(page, 0)).toHaveCount(2);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(clipsOfRow(page, 0)).toHaveCount(1);
    await expect(headerOf(page, 0, TRACK_NAMES[0])).toHaveCount(1);

    await page.getByRole('button', { name: 'Redo' }).click();
    await expect(clipsOfRow(page, 0)).toHaveCount(2);

    await page.keyboard.press('ControlOrMeta+z');
    await expect(clipsOfRow(page, 0)).toHaveCount(1);
  });

  // A smoke test: it runs startMidClipSources on a right half in a real Tone
  // graph. It would pass before the window fix too (that fix stops extra
  // notes, which raise no error); the regression tests for it are the
  // startMidClipSources tests in packages/playout.
  test('playback started inside the right half of a split runs with no page error', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await splitCleanGuitar(page, 100);
    await expect(clipsOfRow(page, 0)).toHaveCount(2);
    // Put the cursor inside the right half: playback starts there, mid-clip
    await clickCleanGuitar(page, 250);
    const timeDisplay = page.getByText(/^\d{2}:\d{2}:\d{2}\.\d{3}$/).first();
    const seconds = async () => {
      const [h, m, s] = ((await timeDisplay.textContent()) ?? '').split(':').map(Number);
      return h * 3600 + m * 60 + s;
    };
    const start = await seconds();
    expect(start).toBeGreaterThan(0);

    await page.getByRole('button', { name: 'Play' }).click();
    await expect(async () => {
      expect(await seconds()).toBeGreaterThan(start + 1);
    }).toPass({ timeout: 15000 });
    await page.getByRole('button', { name: 'Stop' }).click();
    expect(errors).toEqual([]);
  });

  test('playback runs across a split with no page error', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // Split near the start, then play from the start across the cut
    await splitCleanGuitar(page, 40);
    await expect(clipsOfRow(page, 0)).toHaveCount(2);
    await page.keyboard.press('0');

    await page.getByRole('button', { name: 'Play' }).click();
    const timeDisplay = page.getByText(/^\d{2}:\d{2}:\d{2}\.\d{3}$/).first();
    await expect(async () => {
      const [h, m, s] = ((await timeDisplay.textContent()) ?? '').split(':').map(Number);
      expect(h * 3600 + m * 60 + s).toBeGreaterThan(2);
    }).toPass({ timeout: 15000 });
    await page.getByRole('button', { name: 'Stop' }).click();
    expect(errors).toEqual([]);
  });
});
