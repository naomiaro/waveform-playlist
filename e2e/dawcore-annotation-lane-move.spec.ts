/**
 * dawcore: the focus of an annotation lane when the page moves a
 * <daw-annotation-track>. As for any element of the page: a move with
 * `moveBefore()` keeps the focus, one with `insertBefore()` loses it.
 *
 * In a browser: happy-dom has no `moveBefore()`, and keeps the focus on an
 * element that `insertBefore()` moves (Lit moves the lanes with it).
 *
 * Runs against the dawcore-native Vite example (started by
 * `playwright.config.ts`, port 5273 by default).
 */
import { test, expect, type Page } from '@playwright/test';

const TAGS = { tag: ['@webcomponents', '@annotations', '@accessibility'] };

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

type Mover = HTMLElement & { moveBefore(node: Node, child: Node | null): void };

/** The names of the lanes as drawn, and the annotation whose box has the focus. */
const drawn = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector('daw-editor')!.shadowRoot!;
    const lanes = Array.from(root.querySelectorAll('.annotation-lane'));
    return {
      lanes: lanes.map((lane) => lane.getAttribute('aria-label')),
      focused: (root.activeElement as HTMLElement | null)?.dataset.annotationId ?? null,
    };
  });

/** Three more tracks before the page's own: A, B and C, one annotation each (a1, b1, c1). */
async function openPage(page: Page) {
  await page.goto(`${BASE}/annotations.html`);
  await page.waitForFunction(
    () => (document.querySelector('daw-editor') as unknown as { canPlay?: boolean })?.canPlay
  );
  await page.evaluate(() => {
    document.querySelector('#sections')!.remove();
    const editor = document.querySelector('daw-editor')!;
    for (const name of ['A', 'B', 'C']) {
      const track = document.createElement('daw-annotation-track');
      track.id = name;
      track.setAttribute('name', name);
      track.setAttribute('editable', '');
      track.innerHTML = `<daw-annotation id="${name.toLowerCase()}1" start="1" end="4">${name}</daw-annotation>`;
      editor.append(track);
    }
  });
  await expect.poll(async () => (await drawn(page)).lanes).toEqual(['A', 'B', 'C']);
}

/** Focuses the box, then moves the track before another (null: to the end). */
const focusThenMove = (
  page: Page,
  id: string,
  how: 'moveBefore' | 'insertBefore',
  moved: string,
  before: string | null
) =>
  page.evaluate(
    ([id, how, moved, before]) => {
      const editor = document.querySelector('daw-editor') as unknown as Mover;
      editor.shadowRoot!.querySelector<HTMLElement>(`[data-annotation-id="${id}"]`)!.focus();
      const next = before === null ? null : document.getElementById(before);
      editor[how as 'moveBefore'](document.getElementById(moved!)!, next);
    },
    [id, how, moved, before] as const
  );

test.describe('a moved <daw-annotation-track> and the focus of the lanes', TAGS, () => {
  test.beforeEach(async ({ page }) => {
    await openPage(page);
    const has = await page.evaluate(() => 'moveBefore' in Element.prototype);
    test.skip(!has, 'this browser has no Element.prototype.moveBefore');
  });

  for (const [id, moved, before, order] of [
    ['a1', 'A', null, ['B', 'C', 'A']],
    ['c1', 'C', 'A', ['C', 'A', 'B']],
    ['b1', 'B', 'A', ['B', 'A', 'C']],
    // Another track moves past the focused one.
    ['a1', 'B', 'A', ['B', 'A', 'C']],
    ['b1', 'A', null, ['B', 'C', 'A']],
    ['a1', 'C', 'A', ['C', 'A', 'B']],
  ] as const) {
    test(`moveBefore() of ${moved} to ${order.join('')} keeps the focus on ${id}`, async ({
      page,
    }) => {
      await focusThenMove(page, id, 'moveBefore', moved, before);
      await expect.poll(async () => (await drawn(page)).lanes).toEqual(order);
      expect((await drawn(page)).focused).toBe(id);
      // The keys go on working in it.
      await page.keyboard.press('Enter');
      const active = () =>
        page.evaluate(
          (track) =>
            (document.getElementById(track) as unknown as { activeAnnotationId: string | null })
              .activeAnnotationId,
          id[0].toUpperCase()
        );
      await expect.poll(active).toBe(id);
      expect((await drawn(page)).focused).toBe(id);
    });
  }

  test('moveBefore() ends an edge drag in the lane, and puts the edge back', async ({ page }) => {
    const end = () =>
      page.evaluate(
        () =>
          (document.getElementById('B') as unknown as { annotations: { end: number }[] })
            .annotations[0].end
      );
    const edge = page.locator('[data-annotation-id="b1"] [data-edge="end"]');
    await edge.scrollIntoViewIfNeeded();
    const box = (await edge.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 40, box.y + box.height / 2, { steps: 4 });
    await expect.poll(end).toBeGreaterThan(4);
    await page.evaluate(() => {
      const editor = document.querySelector('daw-editor') as unknown as Mover;
      // Lit draws this order by moving A's lane: nothing else ends the drag.
      editor.moveBefore(document.getElementById('B')!, document.getElementById('A'));
    });
    await expect.poll(end).toBe(4);
    await page.mouse.move(box.x + 80, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
    expect(await end()).toBe(4);
  });

  test('moveBefore() into another editor draws the lane there', async ({ page }) => {
    await page.evaluate(() => {
      const other = document.createElement('daw-editor') as unknown as Mover;
      other.id = 'other';
      document.body.append(other);
      other.moveBefore(document.getElementById('A')!, null);
    });
    await expect.poll(async () => (await drawn(page)).lanes).toEqual(['B', 'C']);
    await expect(page.locator('#other .annotation-lane')).toHaveAccessibleName('A');
  });

  test('insertBefore() loses the focus of the lane that moves', async ({ page }) => {
    await focusThenMove(page, 'a1', 'insertBefore', 'A', null);
    await expect.poll(async () => (await drawn(page)).lanes).toEqual(['B', 'C', 'A']);
    expect((await drawn(page)).focused).toBeNull();
  });

  test('insertBefore() of another track leaves the focus', async ({ page }) => {
    await focusThenMove(page, 'a1', 'insertBefore', 'C', 'A');
    await expect.poll(async () => (await drawn(page)).lanes).toEqual(['C', 'A', 'B']);
    expect((await drawn(page)).focused).toBe('a1');
  });
});
