/**
 * dawcore: custom track-controls rows (#484), the moves. A <daw-track> with
 * `slot="controls"` content moved with moveBefore() or append() into a
 * second editor, a waiting track in a new editor whose adapter comes later,
 * the editor reparented, and a grip moved with moveBefore() mid-drag: what
 * is drawn, where, and that the nested controls act on the track. Real
 * moves in Chromium (happy-dom has no moveBefore). "Not drawn" is a 0 x 0
 * `getBoundingClientRect()`.
 *
 * The rest (one editor's rows, the other lifecycle cases, the container
 * query) is in dawcore-controls-slot.spec.ts; the helpers are copied, not
 * imported.
 *
 * Runs against the dawcore-native Vite example (see dawcore-spectrogram.spec.ts);
 * controls-slot.html: #lead (a row of its own), #drums (an <app-row> with
 * controls in its shadow root), #pad (a <daw-track-controls> and a page
 * button), #bass (no controls content: the strip).
 */
import { test, expect, type Page, type Locator } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const PAGE = `${BASE}/controls-slot.html`;
const TRACK_COUNT = 4;
/** The custom rows of the page, in the arrangement's order. */
const CUSTOM = ['#lead', '#drums', '#pad'] as const;
/** Past the target row's midpoint by this much. */
const MARGIN = 8;
/** Box comparisons: sub-pixel layout, the row's 1 px border. */
const TOLERANCE = 1.5;

interface Arrangement {
  getTracks(): ReadonlyArray<{ id: string; name?: string }>;
  setTrackVolume(id: string, v: number): void;
  sources: { getSnapshot(): { isLoading: boolean } };
}
interface Editor extends HTMLElement {
  arrangement: Arrangement | null;
  adapter: object | null;
  tracks: Array<{ trackId: string; name: string }>;
  selectedTrackId: string | null;
  waveHeight: number;
  updateComplete: Promise<boolean>;
  undo(): void;
  reorderTrack(id: string, toIndex: number): void;
  removeTrack(id: string): void;
  moveBefore(node: Node, child: Node | null): void;
}
interface TrackEl extends HTMLElement {
  trackId: string;
  muted: boolean;
  updateComplete: Promise<boolean>;
}

type Box = { x: number; y: number; width: number; height: number };

const trackNames = (page: Page) =>
  page.evaluate(() =>
    (document.querySelector('#editor') as unknown as Editor).tracks.map((t) => t.name)
  );

const trackIdOf = (page: Page, selector: string) =>
  page.evaluate((s) => (document.querySelector(s) as unknown as TrackEl).trackId, selector);

/** The editor's controls rows (locators pierce its shadow root), in the arrangement's order. */
const rows = (page: Page, editor = '#editor') => page.locator(`${editor} .controls-row`);

const rowOf = (page: Page, trackId: string, editor = '#editor') =>
  page.locator(`${editor} .controls-row[data-track-id="${trackId}"]`);

/** 'custom' (a slot for the track's content), 'strip', or null (no row). */
const rowKind = (page: Page, trackId: string, editor = '#editor') =>
  page.evaluate(
    ({ id, e }) => {
      const row = document
        .querySelector(e)!
        .shadowRoot!.querySelector(`.controls-row[data-track-id="${id}"]`);
      if (!row) return null;
      if (row.querySelector(':scope > slot')) return 'custom';
      return row.querySelector(':scope > daw-track-controls') ? 'strip' : 'other';
    },
    { id: trackId, e: editor }
  );

/** The drawn box of an element of the page (light DOM); null when it is not in the page. */
const rectOf = (page: Page, selector: string) =>
  page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, selector);

const notDrawn = (box: Box | null) => box !== null && box.width === 0 && box.height === 0;

/** `inner` lies inside `outer` and is drawn. */
function expectInside(inner: Box | null, outer: Box | null) {
  expect(inner).toBeTruthy();
  expect(outer).toBeTruthy();
  expect(inner!.width).toBeGreaterThan(0);
  expect(inner!.height).toBeGreaterThan(0);
  expect(inner!.x).toBeGreaterThanOrEqual(outer!.x - TOLERANCE);
  expect(inner!.y).toBeGreaterThanOrEqual(outer!.y - TOLERANCE);
  expect(inner!.x + inner!.width).toBeLessThanOrEqual(outer!.x + outer!.width + TOLERANCE);
  expect(inner!.y + inner!.height).toBeLessThanOrEqual(outer!.y + outer!.height + TOLERANCE);
}

async function boxOf(el: Locator): Promise<Box> {
  await expect(el).toBeVisible();
  let box: Box | null = null;
  await expect(async () => {
    box = await el.boundingBox();
    expect(box).toBeTruthy();
  }).toPass({ timeout: 5000 });
  return box!;
}

/** The content of `track` is drawn inside its custom row. */
async function expectDrawnInRow(page: Page, track: string, editor = '#editor') {
  const id = await trackIdOf(page, track);
  await expect.poll(() => rowKind(page, id, editor)).toBe('custom');
  await expect(async () => {
    expectInside(
      await rectOf(page, `${track} > [slot="controls"]`),
      await boxOf(rowOf(page, id, editor))
    );
  }).toPass({ timeout: 5000 });
}

/** Wait until `editor` plays `count` tracks, none loading, with `count` rows. */
async function waitForRows(page: Page, count: number, editor = '#editor') {
  await page.waitForFunction(
    ({ n, e }) => {
      const el = document.querySelector(e) as unknown as Editor | null;
      return (
        (el?.arrangement?.getTracks().length ?? -1) === n &&
        !el!.arrangement!.sources.getSnapshot().isLoading &&
        (el!.shadowRoot?.querySelectorAll('.controls-row').length ?? -1) === n
      );
    },
    { n: count, e: editor },
    { timeout: 30000 }
  );
}

/**
 * Press `grip`'s centre and move the held pointer until the dragged row's
 * anchor is past row `to`'s midpoint. The anchor is the press point when it
 * lies in the dragged row, else the row's centre (`TrackReorderHandler`).
 */
async function dragToRow(page: Page, grip: Locator, from: number, to: number): Promise<void> {
  // page.mouse does not scroll: read every box after the last scroll.
  await grip.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const g = await boxOf(grip);
  const dragged = await boxOf(rows(page).nth(from));
  const target = await boxOf(rows(page).nth(to));
  const x = g.x + g.width / 2;
  const y = g.y + g.height / 2;
  const inRow = y >= dragged.y && y <= dragged.y + dragged.height;
  const anchor = inRow ? y : dragged.y + dragged.height / 2;
  const dy = target.y + target.height / 2 + Math.sign(to - from) * MARGIN - anchor;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy, { steps: 10 });
}

/** A second `<daw-editor id="second">` below the page, holding `inner`; an adapter unless `adapter` is false. */
async function addSecondEditor(page: Page, inner: string, adapter = true, waveHeight = 60) {
  await page.evaluate(
    ({ html, withAdapter, height }) => {
      const first = document.querySelector('#editor') as unknown as Editor;
      const second = document.createElement('daw-editor') as unknown as Editor;
      second.id = 'second';
      second.setAttribute('samples-per-pixel', '1024');
      second.setAttribute('wave-height', String(height));
      second.innerHTML = html;
      document.body.append(second);
      if (withAdapter) {
        const Adapter = first.adapter!.constructor as new (ctx: AudioContext) => object;
        second.adapter = new Adapter(new AudioContext({ sampleRate: 48000 }));
      }
    },
    { html: inner, withAdapter: adapter, height: waveHeight }
  );
}

test.describe('dawcore: custom-row moves (#484)', { tag: '@webcomponents' }, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(PAGE);
    await waitForRows(page, TRACK_COUNT);
    for (const track of CUSTOM) await expectDrawnInRow(page, track);
  });

  test('moveBefore() of a <daw-track> with nested controls: its row moves; the controls act on it', async ({
    page,
  }) => {
    const lead = await trackIdOf(page, '#lead');
    await addSecondEditor(page, '');
    await page.evaluate(() => {
      const second = document.querySelector('#second') as unknown as Editor;
      second.moveBefore(document.querySelector('#lead')!, null);
    });
    await waitForRows(page, 1, '#second');
    await waitForRows(page, TRACK_COUNT - 1);
    expect(await rowKind(page, lead)).toBeNull();
    await expectDrawnInRow(page, '#lead', '#second');

    await page.locator('#lead daw-mute-button').click();
    await expect
      .poll(() => page.evaluate(() => (document.querySelector('#lead') as TrackEl).muted))
      .toBe(true);
  });

  test('the <daw-track> appended to a second editor: its row moves; nested controls act there', async ({
    page,
  }) => {
    const drums = await trackIdOf(page, '#drums');
    await addSecondEditor(page, '');
    await page.evaluate(() =>
      document.querySelector('#second')!.append(document.querySelector('#drums')!)
    );
    await waitForRows(page, 1, '#second');
    await waitForRows(page, TRACK_COUNT - 1);
    expect(await rowKind(page, drums)).toBeNull();
    await expectDrawnInRow(page, '#drums', '#second');

    // The mute in <app-row>'s shadow root relinked to the track in its new editor.
    await page.locator('#drums app-row daw-mute-button').click();
    await expect
      .poll(() => page.evaluate(() => (document.querySelector('#drums') as TrackEl).muted))
      .toBe(true);
  });

  test('editor reparented: the custom rows come back with their content', async ({ page }) => {
    await page.evaluate(() => {
      const editor = document.querySelector('#editor')!;
      const holder = document.createElement('div');
      holder.id = 'holder';
      editor.before(holder);
      holder.append(editor);
    });
    expect(await page.evaluate(() => document.querySelector('#editor')!.parentElement!.id)).toBe(
      'holder'
    );
    await waitForRows(page, TRACK_COUNT);
    for (const track of CUSTOM) await expectDrawnInRow(page, track);
  });

  test('track reorder redraws controls and lanes after the editor moves without a new adapter', async ({
    page,
  }) => {
    const { hasAdapter, before, order, controls, lanes } = await page
      .locator('#editor')
      .evaluate(async (element) => {
        const editor = element as unknown as Editor;
        const holder = document.createElement('div');
        editor.before(holder);
        holder.append(editor);
        // The tracks announce their reconnect from timers and request a render.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        await editor.updateComplete;

        const trackIds = () => editor.tracks.map((track) => track.trackId);
        const rowIds = (selector: string) =>
          Array.from(
            editor.shadowRoot!.querySelectorAll<HTMLElement>(selector),
            (row) => row.dataset.trackId
          );
        const hasAdapter = editor.adapter !== null;
        const before = trackIds();
        editor.reorderTrack(before.at(-1)!, 0);
        await editor.updateComplete;
        return {
          hasAdapter,
          before,
          order: trackIds(),
          controls: rowIds('.controls-row'),
          lanes: rowIds('.track-row'),
        };
      });

    expect(hasAdapter).toBe(false);
    expect(before).toHaveLength(TRACK_COUNT);
    const expected = [before.at(-1), ...before.slice(0, -1)];
    expect(order).toEqual(expected);
    expect({ controls, lanes }).toEqual({ controls: expected, lanes: expected });
  });

  test('a waiting track (adapter set later) with content: no row; the content not drawn; drawn in its row after entry', async ({
    page,
  }) => {
    await addSecondEditor(
      page,
      '<daw-track id="waiting" name="Waiting" kind="midi">' +
        '<div slot="controls" id="waiting-content"><button>Waiting</button></div></daw-track>',
      false
    );
    // Both elements have rendered (the track's slot holds the content) and painted.
    const state = await page.evaluate(async () => {
      const second = document.querySelector('#second') as unknown as Editor;
      const track = document.querySelector('#waiting') as unknown as TrackEl;
      await track.updateComplete;
      await second.updateComplete;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const r = document.querySelector('#waiting-content')!.getBoundingClientRect();
      return {
        slotted: track.shadowRoot!.querySelector('slot')!.assignedElements().length,
        rows: second.shadowRoot!.querySelectorAll('.controls-row').length,
        box: { x: r.x, y: r.y, width: r.width, height: r.height },
      };
    });
    expect(state.slotted).toBe(1);
    expect(state.rows).toBe(0);
    expect(notDrawn(state.box)).toBe(true);

    await page.evaluate(() => {
      const first = document.querySelector('#editor') as unknown as Editor;
      const Adapter = first.adapter!.constructor as new (ctx: AudioContext) => object;
      (document.querySelector('#second') as unknown as Editor).adapter = new Adapter(
        new AudioContext({ sampleRate: 48000 })
      );
    });
    await waitForRows(page, 1, '#second');
    await expectDrawnInRow(page, '#waiting', '#second');
  });

  test('a drawn <daw-track> moved with moveBefore() into an editor with no adapter: its content is not drawn and not hit', async ({
    page,
  }) => {
    const hasMoveBefore = await page.evaluate(
      () => typeof (Element.prototype as { moveBefore?: unknown }).moveBefore === 'function'
    );
    test.skip(!hasMoveBefore, 'this browser has no Element.prototype.moveBefore');
    await addSecondEditor(page, '', false);
    // A <daw-track> outside any editor draws its controls content where it is.
    const before = await page.evaluate(async () => {
      const track = document.createElement('daw-track') as unknown as TrackEl;
      track.id = 'outside';
      track.setAttribute('kind', 'midi');
      track.innerHTML =
        '<div slot="controls" id="outside-content" style="width: 200px; height: 30px">Outside</div>';
      document.body.prepend(track);
      await track.updateComplete;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const r = document.querySelector('#outside-content')!.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
    expect(before.width).toBeGreaterThan(0);
    expect(before.height).toBeGreaterThan(0);

    // Into the editor with no adapter: the track waits, so it gets no row.
    const after = await page.evaluate(
      async ({ cx, cy }) => {
        const second = document.querySelector('#second') as unknown as Editor;
        const track = document.querySelector('#outside') as unknown as TrackEl;
        second.moveBefore(track, null);
        await track.updateComplete;
        await second.updateComplete;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const r = document.querySelector('#outside-content')!.getBoundingClientRect();
        const hit = document.elementFromPoint(cx, cy);
        return {
          inSecond: track.parentElement === (second as unknown as Element),
          rows: second.shadowRoot!.querySelectorAll('.controls-row').length,
          box: { x: r.x, y: r.y, width: r.width, height: r.height },
          hitInside: hit !== null && track.contains(hit),
        };
      },
      { cx: before.x + before.width / 2, cy: before.y + before.height / 2 }
    );
    expect(after.inSecond).toBe(true);
    expect(after.rows).toBe(0);
    expect(notDrawn(after.box)).toBe(true);
    expect(after.hitInside).toBe(false);
  });

  test('a grip moved with moveBefore() mid-drag cancels the drag; the next drag works', async ({
    page,
  }) => {
    const hasMoveBefore = await page.evaluate(
      () => typeof (Element.prototype as { moveBefore?: unknown }).moveBefore === 'function'
    );
    test.skip(!hasMoveBefore, 'this browser has no Element.prototype.moveBefore');
    const order = await trackNames(page);
    const lead = await trackIdOf(page, '#lead');
    await dragToRow(page, page.locator('#lead daw-track-grip'), 0, 1);
    await expect
      .poll(() => rowOf(page, lead).evaluate((el) => (el as HTMLElement).style.transform))
      .not.toBe('');
    // A framework move inside the row's own content, with the button held.
    await page.evaluate(() => {
      const grip = document.querySelector('#lead daw-track-grip')!;
      const parent = grip.parentElement as HTMLElement & {
        moveBefore(n: Node, c: Node | null): void;
      };
      parent.moveBefore(grip, parent.firstChild);
    });
    await page.mouse.up();
    await expect
      .poll(() =>
        page.evaluate(() =>
          [
            ...document
              .querySelector('#editor')!
              .shadowRoot!.querySelectorAll<HTMLElement>('.controls-row, .track-row'),
          ].map((el) => el.style.transform)
        )
      )
      .toEqual(Array(TRACK_COUNT * 2).fill(''));
    await page.waitForTimeout(300);
    expect(await trackNames(page)).toEqual(order);

    await dragToRow(page, page.locator('#lead daw-track-grip'), 0, 1);
    await page.mouse.up();
    await expect.poll(() => trackNames(page)).toEqual([order[1], order[0], ...order.slice(2)]);
  });
});
