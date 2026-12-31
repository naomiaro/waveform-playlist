import { test, expect, type Page } from '@playwright/test';

/**
 * The name of the track whose control panel a button is in: the element that
 * holds a track's panel is `[data-track-controls]` (inside the slot the
 * controls part draws per track, which is what a reorder drag moves, #796),
 * and the name piece is `[data-track-name]` (#687).
 */
function trackNameFromButton(btn: Element): string | null {
  const slot = btn.closest('[data-track-controls]');
  return slot?.querySelector<HTMLElement>('[data-track-name]')?.textContent ?? null;
}

/** What the lift test keeps on the page between its steps. */
interface LiftWindow {
  /** Timers of the layout's window that were held open. */
  __heldTimers: number;
  __liftSamples: { top: number; dragging: boolean; layoutAnimates: boolean }[];
  __sampleLift: boolean;
}

/** The waveform rows from the top down. */
const rowsByTop = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-track-row]')]
      .map((el) => ({ id: el.getAttribute('data-track-id'), box: el.getBoundingClientRect() }))
      .sort((a, b) => a.box.top - b.box.top)
      .map(({ id, box }) => ({ id, height: box.height }))
  );

/** Presses the first track's grip, in the middle of the viewport (no auto-scroll there). */
async function grabFirstTrack(page: Page) {
  const button = page.locator('button[aria-label^="Drag to reorder track "]').first();
  await button.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const rows = await rowsByTop(page);
  const box = (await button.boundingBox())!;
  const grip = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(grip.x, grip.y);
  await page.mouse.down();
  return { ids: rows.map((row) => row.id), grip, rowHeight: rows[0].height };
}

test.describe('Track Reordering', { tag: '@react' }, () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/stem-tracks`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
  });

  test('move down button swaps track order', async ({ page }) => {
    const firstPanelName = await page
      .locator('button[aria-label^="Move track down "]')
      .first()
      .evaluate(trackNameFromButton);

    await page.getByRole('button', { name: 'Move track down' }).first().click();

    await expect(async () => {
      const nowSecondName = await page
        .locator('button[aria-label^="Move track down "]')
        .nth(1)
        .evaluate(trackNameFromButton);
      expect(nowSecondName).toBe(firstPanelName);
    }).toPass({ timeout: 5000 });
  });

  test('move up is disabled on the first track, move down on the last', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'Move track up' }).first()).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Move track down' }).last()).toBeDisabled();
  });

  /**
   * Regression guard for DOM corruption by dnd-kit: its Feedback plugin (with
   * a placeholder) and a sortable's OptimisticSortingPlugin splice
   * React-owned DOM nodes (insertAdjacentElement / replaceWith) outside
   * React's reconciler during a drag; the reorder handle uses neither (see
   * packages/react/notes/track-controls-and-reorder.md, "Track Reordering").
   * They desynced React's fiber tree from the true DOM for the
   * track-controls column — the underlying data (and the canvas track area)
   * kept reordering correctly, but the
   * panel's own DOM order got stuck, so the *name* silently stopped following
   * its track on every later reorder (drag OR button) for the rest of the
   * session. Only a real, ground-truth DOM order check across BOTH the
   * canvas (`data-track-id`) and the panel (name span) — before, after a
   * drag, and after a subsequent button click — can catch this; the
   * existing "move down button" test above never drags, so it never
   * exercised the code path where the corruption is introduced.
   */
  test('drag reorders both track order and mixer identity (name follows)', async ({ page }) => {
    const readState = () =>
      page.evaluate(() => ({
        ids: [...document.querySelectorAll('[data-clip-container]')]
          .map((c) => ({ id: c.getAttribute('data-track-id'), top: c.getBoundingClientRect().top }))
          .sort((a, b) => a.top - b.top)
          .map((r) => r.id),
        names: [...document.querySelectorAll('[data-track-name]')].map((s) => s.textContent),
      }));

    const before = await readState();
    expect(before.ids.length).toBeGreaterThan(1);

    const grips = page.locator('button[aria-label^="Drag to reorder track "]');
    // Bring the first rows to the middle of the viewport before measuring. A
    // drop point in the bottom 20% of the viewport (dnd-kit's default
    // auto-scroll threshold) scrolls the page during the drag, which moves the
    // rows under the pointer; where the rows start depends on the height of
    // what the page draws above the editor.
    await grips.nth(0).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    let g0: { x: number; y: number; width: number; height: number } | null = null;
    let g1: { x: number; y: number; width: number; height: number } | null = null;
    await expect(async () => {
      g0 = await grips.nth(0).boundingBox();
      g1 = await grips.nth(1).boundingBox();
      expect(g0).toBeTruthy();
      expect(g1).toBeTruthy();
    }).toPass({ timeout: 5000 });
    if (!g0 || !g1) throw new Error('Grip elements not laid out');
    const box0 = g0 as { x: number; y: number; width: number; height: number };
    const box1 = g1 as { x: number; y: number; width: number; height: number };

    // A slow real-mouse drag to grip 1's vertical center: the grip is in the
    // middle of its row, and a row gives its place when the pointer reaches
    // its middle (#615). A pixel further: WebKit's pointer is on whole pixels.
    const startY = box0.y + box0.height / 2;
    const endY = box1.y + box1.height / 2 + 1;
    await page.mouse.move(box0.x + box0.width / 2, startY);
    await page.mouse.down();
    await page.waitForTimeout(50);
    for (let i = 1; i <= 15; i++) {
      const y = startY + ((endY - startY) * i) / 15;
      await page.mouse.move(box0.x + box0.width / 2, y);
      await page.waitForTimeout(60);
    }
    await page.waitForTimeout(300);

    // Mid-drag, after the track took the next place: the dragged row must
    // still be visible, in dnd-kit's top-layer popover: one that is dismissed
    // is hidden by the browser (display: none).
    const midDrag = await page.evaluate(() => {
      const el = document.querySelector('[data-dnd-dragging]');
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return {
        popoverOpen: el.matches(':popover-open'),
        height: rect.height,
        boxShadow: getComputedStyle(el).boxShadow,
      };
    });
    expect(midDrag).not.toBeNull();
    expect(midDrag?.popoverOpen).toBe(true);
    expect(midDrag?.height).toBeGreaterThan(0);
    // The dragged element is the slot, and the slot draws the lifted look
    // itself: a shadow drawn inside it would be clipped by its overflow (#796).
    expect(midDrag?.boxShadow).not.toBe('none');
    // The preview is drawn; the panels are not moved in the DOM (#615).
    expect((await readState()).names).toEqual(before.names);

    // Slot-snap preview: after crossing the boundary the WAVEFORM column
    // already shows the previewed order (rect-top order of the row wrappers),
    // and the dragged row carries the emphasis attribute. Row wrappers carry
    // a unique `data-track-row` marker (Clip and channel-container elements
    // inside each row also carry `data-track-id`, so that alone is
    // ambiguous).
    await expect(async () => {
      const midDragWaveformOrder = await page.evaluate(() =>
        [...document.querySelectorAll('[data-track-row]')]
          .map((el) => ({
            id: el.getAttribute('data-track-id'),
            top: el.getBoundingClientRect().top,
            isDragSource: el.hasAttribute('data-track-drag-source'),
          }))
          .sort((a, b) => a.top - b.top)
      );
      expect(midDragWaveformOrder[0]?.id).toBe(before.ids[1]);
      expect(midDragWaveformOrder[1]?.id).toBe(before.ids[0]);
      expect(midDragWaveformOrder[1]?.isDragSource).toBe(true);
      expect(midDragWaveformOrder.filter((r) => r.isDragSource)).toHaveLength(1);
    }).toPass({ timeout: 5000 });

    // The dragged slot, sampled on every frame from the release (#796): it is
    // in place within 100 ms (dnd-kit releases it 15-49 ms after the drop).
    // It used to hang at the pointer for ~250 ms (dnd-kit's
    // drop animation, with no placeholder to fly to) and, with that animation
    // off but the slot's `top` transition on, to appear ~300 px away and
    // slide back.
    const draggedId = before.ids[0];
    const release = page.evaluate(
      (id) =>
        new Promise<{ t: number; top: number; dragging: boolean }[]>((resolve) => {
          const samples: { t: number; top: number; dragging: boolean }[] = [];
          const t0 = performance.now();
          const frame = () => {
            const slot = document.querySelector(`[data-track-controls="${id}"]`)?.parentElement;
            if (slot) {
              samples.push({
                t: performance.now() - t0,
                top: Math.round(slot.getBoundingClientRect().top),
                dragging: slot.hasAttribute('data-dnd-dragging'),
              });
            }
            if (performance.now() - t0 < 400) requestAnimationFrame(frame);
            else resolve(samples);
          };
          frame();
        }),
      draggedId
    );
    await page.mouse.up();
    const samples = await release;
    const settled = samples[samples.length - 1];
    const late = samples.filter((sample) => sample.t >= 100);
    expect(late.length).toBeGreaterThan(0);
    expect(late.filter((sample) => sample.dragging || sample.top !== settled.top)).toEqual([]);

    await expect(async () => {
      const afterDrag = await readState();
      expect(afterDrag.ids[0]).toBe(before.ids[1]);
      expect(afterDrag.ids[1]).toBe(before.ids[0]);
      expect(afterDrag.names[0]).toBe(before.names[1]);
      expect(afterDrag.names[1]).toBe(before.names[0]);
    }).toPass({ timeout: 5000 });

    await expect(page.locator('[data-track-drag-source]')).toHaveCount(0);

    // Restore via the move-up button and confirm BOTH order and name follow
    // back — this second reorder is what the corruption bug broke: names
    // stayed frozen even though ids kept moving correctly.
    await page.locator('button[aria-label^="Move track up "]').nth(1).click();

    await expect(async () => {
      const restored = await readState();
      expect(restored.ids).toEqual(before.ids);
      expect(restored.names).toEqual(before.names);
    }).toPass({ timeout: 5000 });
  });

  // #796: a slot lifted soon after another track is dropped stays where it
  // is. With the slots' `top` transition still on after the drop, dnd-kit
  // copied it into the lifted slot, which then flew in from ~400 px away.
  // After a cancel the panels that gave way slide back, so the one that is
  // lifted then has the transition on.
  for (const end of ['dropped', 'cancelled'] as const) {
    test(`a track lifted right after another is ${end} stays under the pointer`, async ({
      page,
    }) => {
      const grips = page.locator('button[aria-label^="Drag to reorder track "]');
      // Keep every pointer position out of dnd-kit's auto-scroll bands (the top
      // and bottom 20% of the viewport).
      await grips.nth(1).evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const boxes: { x: number; y: number; width: number; height: number }[] = [];
      await expect(async () => {
        boxes.length = 0;
        for (const i of [0, 1, 2]) {
          const box = await grips.nth(i).boundingBox();
          expect(box).toBeTruthy();
          boxes.push(box!);
        }
      }).toPass({ timeout: 5000 });
      const center = (box: { x: number; y: number; width: number; height: number }) => ({
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
      });
      const [g0, g1, g2] = boxes.map(center);
      const waveformOrder = () =>
        page.evaluate(() =>
          [...document.querySelectorAll('[data-track-row]')]
            .map((el) => ({
              id: el.getAttribute('data-track-id'),
              top: el.getBoundingClientRect().top,
            }))
            .sort((a, b) => a.top - b.top)
            .map((row) => row.id)
        );
      const before = await waveformOrder();
      const liftedId = await grips
        .nth(2)
        .evaluate(
          (el) => el.closest('[data-track-controls]')!.getAttribute('data-track-controls')!
        );
      const homeTop = await page.evaluate(
        (id) =>
          document
            .querySelector(`[data-track-controls="${id}"]`)!
            .parentElement!.getBoundingClientRect().top,
        liftedId
      );

      // For 200 ms after a drop the layout keeps its `top` transitions on
      // (`useTrailingActive` in WaveformRoot). How soon after the drop the page
      // lifts a slot depends on the machine's load (70 to 800 ms), so hold that
      // window open: its timer runs out after the test.
      await page.evaluate(() => {
        const LAYOUT_WINDOW_MS = 200;
        const w = window as unknown as LiftWindow;
        w.__heldTimers = 0;
        const setTimer = window.setTimeout.bind(window) as (...args: unknown[]) => number;
        window.setTimeout = ((handler: TimerHandler, delay?: number, ...args: unknown[]) => {
          if (delay !== LAYOUT_WINDOW_MS) return setTimer(handler, delay, ...args);
          w.__heldTimers += 1;
          return setTimer(handler, 120_000, ...args);
        }) as typeof window.setTimeout;
      });

      // Drag the first track onto the second, a pixel past its middle (WebKit's
      // pointer is on whole pixels), and end the drag.
      await page.mouse.move(g0.x, g0.y);
      await page.mouse.down();
      for (let i = 1; i <= 15; i++) {
        await page.mouse.move(g0.x, g0.y + ((g1.y + 1 - g0.y) * i) / 15);
        await page.waitForTimeout(60);
      }
      if (end === 'cancelled') await page.keyboard.press('Escape');
      await page.mouse.up();

      // dnd-kit ignores a press while it still finishes the drop.
      await expect(page.locator('[data-dnd-dragging]')).toHaveCount(0);
      await expect
        .poll(() => page.evaluate(() => (window as unknown as LiftWindow).__heldTimers), {
          message:
            'no timer was held open: LAYOUT_WINDOW_MS must equal the delay WaveformRoot passes to useTrailingActive',
        })
        .toBeGreaterThan(0);

      // Lift the third track, sampling its slot on every frame from before the
      // press until the test has moved it.
      await page.evaluate((id) => {
        const w = window as unknown as LiftWindow;
        w.__liftSamples = [];
        w.__sampleLift = true;
        const frame = () => {
          const slot = document.querySelector(`[data-track-controls="${id}"]`)?.parentElement;
          const row = document.querySelector('[data-track-row]');
          if (slot && row) {
            w.__liftSamples.push({
              top: slot.getBoundingClientRect().top,
              dragging: slot.hasAttribute('data-dnd-dragging'),
              layoutAnimates: getComputedStyle(row).transitionProperty.includes('top'),
            });
          }
          if (w.__sampleLift) requestAnimationFrame(frame);
        };
        frame();
      }, liftedId);
      await page.mouse.move(g2.x, g2.y);
      await page.mouse.down();
      for (let i = 1; i <= 4; i++) {
        await page.mouse.move(g2.x, g2.y + i * 3);
        await page.waitForTimeout(30);
      }
      // The press lifts the slot once it has moved a few pixels.
      await expect(
        page.locator('[data-dnd-dragging]').locator(`[data-track-controls="${liftedId}"]`)
      ).toHaveCount(1);
      const samples = await page.evaluate(() => {
        const w = window as unknown as LiftWindow;
        w.__sampleLift = false;
        return w.__liftSamples;
      });
      await page.keyboard.press('Escape');
      await page.mouse.up();

      // The first drag ended as meant ...
      await expect(async () => {
        const after = await waveformOrder();
        expect(after.slice(0, 2)).toEqual(
          end === 'dropped' ? [before[1], before[0]] : [before[0], before[1]]
        );
      }).toPass({ timeout: 5000 });
      // ... the layout still animated in the last frame before the lift (else
      // this would pass for nothing) ...
      const liftedAt = samples.findIndex((sample) => sample.dragging);
      expect(liftedAt).toBeGreaterThan(0);
      expect(samples[liftedAt - 1].layoutAnimates).toBe(true);
      // ... and the slot never left its place by more than the few pixels it was
      // moved.
      const farthest = Math.max(
        ...samples.slice(liftedAt).map((sample) => Math.abs(sample.top - homeTop))
      );
      expect(farthest).toBeLessThan(40);
    });
  }

  // #615: the place is the one core's rule gives for the rows as they are, in
  // both editors (dawcore-track-reorder-preview.spec.ts). dnd-kit's collisions
  // missed a drag made of one move, and looked at the slots again only when the
  // pointer moved.
  for (const { rows, to } of [
    { rows: 1.2, to: 1 },
    { rows: 2.4, to: 2 },
  ]) {
    test(`a drag of one move, ${rows} rows down, drops the track ${to} down`, async ({ page }) => {
      const { ids, grip, rowHeight } = await grabFirstTrack(page);
      await page.mouse.move(grip.x, grip.y + rowHeight * rows);
      await expect(page.locator('[data-dnd-dragging]')).toHaveCount(1);
      await page.mouse.up();
      await expect
        .poll(async () => (await rowsByTop(page)).map((row) => row.id).indexOf(ids[0]))
        .toBe(to);
    });
  }

  // The pointer is counted in pixels of the page, and the rows' heights in the
  // editor's own.
  for (const css of ['zoom: 0.5', 'zoom: 1.5', 'transform: scale(0.5)']) {
    test(`under \`${css}\` around the editor, a track drops two rows down`, async ({ page }) => {
      // Two rows at 1.5 from the middle would end where dnd-kit scrolls the page.
      await page.setViewportSize({ width: 1280, height: 1400 });
      const drawnBefore = (await rowsByTop(page))[0].height;
      await page.evaluate((style) => {
        const root = document.querySelector('[data-track-row]')!.closest('main')!;
        root.style.cssText += style;
      }, css);
      const { ids, grip, rowHeight } = await grabFirstTrack(page);
      expect(rowHeight / drawnBefore).toBeCloseTo(parseFloat(/[\d.]+/.exec(css)![0]), 1);
      await page.mouse.move(grip.x, grip.y + rowHeight * 2.05, { steps: 6 });
      const preview = [ids[1], ids[2], ids[0]];
      const shown = async () => (await rowsByTop(page)).slice(0, 3).map((row) => row.id);
      await expect.poll(shown).toEqual(preview);
      await page.mouse.up();
      await expect(page.locator('[data-dnd-dragging]')).toHaveCount(0);
      expect(await shown()).toEqual(preview);
    });
  }

  test('a scroll with the pointer held still moves the place, and the panel stays under it', async ({
    page,
  }) => {
    const { ids, grip, rowHeight } = await grabFirstTrack(page);
    await page.mouse.move(grip.x, grip.y + 10);
    const slot = page.locator('[data-dnd-dragging]');
    await expect(slot).toHaveCount(1);
    const before = (await slot.boundingBox())!;
    await page.mouse.wheel(0, Math.round(rowHeight * 1.2));
    const preview = [ids[1], ids[0], ids[2]];
    await expect
      .poll(async () => (await rowsByTop(page)).slice(0, 3).map((row) => row.id))
      .toEqual(preview);
    expect(Math.abs((await slot.boundingBox())!.y - before.y)).toBeLessThan(2);
    await page.mouse.up();
    await expect(page.locator('[data-dnd-dragging]')).toHaveCount(0);
    expect((await rowsByTop(page)).slice(0, 3).map((row) => row.id)).toEqual(preview);
  });

  test('Escape mid-drag reverts the preview in both columns', async ({ page }) => {
    const readState = () =>
      page.evaluate(() => ({
        ids: [...document.querySelectorAll('[data-clip-container]')]
          .map((c) => ({ id: c.getAttribute('data-track-id'), top: c.getBoundingClientRect().top }))
          .sort((a, b) => a.top - b.top)
          .map((r) => r.id),
        names: [...document.querySelectorAll('[data-track-name]')].map((s) => s.textContent),
      }));
    const before = await readState();

    const grips = page.locator('button[aria-label^="Drag to reorder track "]');
    // Bring the first rows to the middle of the viewport before measuring. A
    // drop point in the bottom 20% of the viewport (dnd-kit's default
    // auto-scroll threshold) scrolls the page during the drag, which moves the
    // rows under the pointer; where the rows start depends on the height of
    // what the page draws above the editor.
    await grips.nth(0).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    let g0: { x: number; y: number; width: number; height: number } | null = null;
    let g1: { x: number; y: number; width: number; height: number } | null = null;
    await expect(async () => {
      g0 = await grips.nth(0).boundingBox();
      g1 = await grips.nth(1).boundingBox();
      expect(g0).toBeTruthy();
      expect(g1).toBeTruthy();
    }).toPass({ timeout: 5000 });
    if (!g0 || !g1) throw new Error('Grip elements not laid out');
    const box0 = g0 as { x: number; y: number; width: number; height: number };
    const box1 = g1 as { x: number; y: number; width: number; height: number };
    const startY = box0.y + box0.height / 2;
    // A pixel past the middle: WebKit's pointer is on whole pixels.
    const endY = box1.y + box1.height / 2 + 1;
    await page.mouse.move(box0.x + box0.width / 2, startY);
    await page.mouse.down();
    for (let i = 1; i <= 15; i++) {
      await page.mouse.move(box0.x + box0.width / 2, startY + ((endY - startY) * i) / 15);
      await page.waitForTimeout(60);
    }
    // Preview active: order swapped, emphasis present
    await expect(async () => {
      const mid = await readState();
      expect(mid.ids[0]).toBe(before.ids[1]);
    }).toPass({ timeout: 5000 });
    await expect(page.locator('[data-track-drag-source]')).toHaveCount(1);

    await page.keyboard.press('Escape');
    await page.mouse.up();

    // Reverted: original order in BOTH the waveform column (ids) and the
    // mixer/name column (names) — this is exactly where the historical
    // OptimisticSortingPlugin DOM-corruption bug manifested (see the drag
    // test above), so a revert check must cover names too, not just ids.
    await expect(async () => {
      const restored = await readState();
      expect(restored.ids).toEqual(before.ids);
      expect(restored.names).toEqual(before.names);
    }).toPass({ timeout: 5000 });
    await expect(page.locator('[data-track-drag-source]')).toHaveCount(0);
  });
});
