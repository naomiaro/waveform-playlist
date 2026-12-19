/**
 * dawcore: custom track-controls rows (#484). `slot="controls"` content in a
 * `<daw-track>` replaces that track's row in `<daw-editor>`'s controls column.
 *
 * The unit tests (happy-dom) cover the logic through the arguments of
 * `slot.assign()`; happy-dom cannot show what is drawn, and an event from a
 * manually slotted node skips the slot there. These tests are about boxes,
 * drawn or not drawn, and real pointer and focus paths, in Chromium. "Not
 * drawn" is a 0 x 0 `getBoundingClientRect()`: what an element assigned to
 * no slot, or in the editor's hidden slot (`display: none`), measures.
 *
 * This file: one editor's rows (drawn, clipped, selecting, dragging, switching
 * between strip and content), the lifecycle cases that need drawing
 * (handed-in, detached, removed, trailing slot, comments, wrapped tracks, a
 * track in no editor, two children) and the container query.
 * dawcore-controls-slot-moves.spec.ts has the moves: a <daw-track> moved
 * (moveBefore, append) into a second editor, a waiting track in a new
 * editor, the editor reparented, a grip moved mid-drag.
 *
 * The container query test runs in Chromium here (the suite runs Chromium
 * only); Firefox and WebKit ran it in a one-off run with a temporary config,
 * 2026-11-30. It builds its own editor with a MIDI track and no clips, so
 * it needs no audio: it waits for the page's adapter only.
 *
 * Runs against the dawcore-native Vite example (see dawcore-spectrogram.spec.ts);
 * controls-slot.html: #lead (a row of its own), #drums (an <app-row> with
 * controls in its shadow root), #pad (a <daw-track-controls> and a page
 * button), #bass (no controls content: the strip).
 */
import { test, expect, type Page, type Locator } from '@playwright/test';

// Area tags (e2e/areas.ts), named here where the line would not fit.
const ACCESSIBILITY = { tag: '@accessibility' };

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
  removeTrack(id: string): void;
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

/** Hands `#editor` an arrangement of one MIDI track, no clips, whose id is `trackId`. */
const handIn = (page: Page, trackId: string) =>
  page.evaluate(
    async ({ path, id }) => {
      const { createArrangement } = await import(/* @vite-ignore */ `/@fs${path}`);
      const track = { id, name: 'Handed', kind: 'midi', volume: 1, pan: 0, muted: false };
      (document.querySelector('#editor') as unknown as Editor).arrangement = createArrangement({
        tracks: [{ ...track, soloed: false, clips: [] }],
      });
    },
    { path: `${process.cwd()}/packages/engine/src/index.ts`, id: trackId }
  );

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

test.describe('dawcore: custom track-controls rows (#484)', { tag: '@webcomponents' }, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(PAGE);
    await waitForRows(page, TRACK_COUNT);
    for (const track of CUSTOM) await expectDrawnInRow(page, track);
  });

  test('the custom row is drawn in the column: its content box inside the row box, level with the lane', async ({
    page,
  }) => {
    for (const track of CUSTOM) {
      const id = await trackIdOf(page, track);
      const row = await boxOf(rowOf(page, id));
      const lane = await boxOf(page.locator(`#editor .track-row[data-track-id="${id}"]`));
      // Level with its lane, in the column to the lane's left.
      expect(Math.abs(row.y - lane.y)).toBeLessThanOrEqual(TOLERANCE);
      expect(Math.abs(row.height - lane.height)).toBeLessThanOrEqual(TOLERANCE);
      expect(row.x + row.width).toBeLessThanOrEqual(lane.x + TOLERANCE);
      // The <daw-track> fills the row (less its border); the content is in it.
      const trackBox = await rectOf(page, track);
      expectInside(trackBox, row);
      expect(row.height - trackBox!.height).toBeLessThanOrEqual(TOLERANCE);
      expectInside(await rectOf(page, `${track} > [slot="controls"]`), row);
    }
  });

  test('content taller than the track: the row keeps the lane height (clipped)', async ({
    page,
  }) => {
    const id = await trackIdOf(page, '#lead');
    const before = await boxOf(rowOf(page, id));
    // 400 px of content in a 110 px row; its items centred at about 200 px.
    await page.evaluate(() => {
      (document.querySelector('#lead > [slot="controls"]') as HTMLElement).style.height = '400px';
    });
    await expect
      .poll(async () => (await rectOf(page, '#lead > [slot="controls"]'))!.height)
      .toBe(400);
    const row = await boxOf(rowOf(page, id));
    const lane = await boxOf(page.locator(`#editor .track-row[data-track-id="${id}"]`));
    expect(Math.abs(row.height - before.height)).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(row.height - lane.height)).toBeLessThanOrEqual(TOLERANCE);
    expect((await rectOf(page, '#lead'))!.height).toBeLessThanOrEqual(row.height);
    // The name now lies below the row, over the next row: it is clipped, so
    // what is under its centre is not part of #lead.
    const name = (await rectOf(page, '#lead daw-track-name'))!;
    expect(name.y).toBeGreaterThan(row.y + row.height);
    const hitInLead = await page.evaluate(
      ({ x, y }) => {
        const hit = document.elementFromPoint(x, y);
        return !!hit && document.querySelector('#lead')!.contains(hit);
      },
      { x: name.x + name.width / 2, y: name.y + name.height / 2 }
    );
    expect(hitInLead).toBe(false);
  });

  test('a press on a page button in a custom row selects its track at its release', async ({
    page,
  }) => {
    const pad = await trackIdOf(page, '#pad');
    const bass = await trackIdOf(page, '#bass');
    await page.evaluate((id) => {
      (document.querySelector('#editor') as unknown as Editor).selectedTrackId = id;
      // No focus on press, as in Safari: the selection comes from the click alone, not focusin.
      document
        .querySelector('#pad .strip-plus > button')!
        .addEventListener('mousedown', (e) => e.preventDefault());
    }, bass);
    const more = await boxOf(page.locator('#pad .strip-plus > button'));
    await page.mouse.move(more.x + more.width / 2, more.y + more.height / 2);
    const selected = () =>
      page.evaluate(() => (document.querySelector('#editor') as unknown as Editor).selectedTrackId);
    await page.mouse.down();
    expect(await selected()).toBe(bass);
    await page.mouse.up();
    await expect.poll(selected).toBe(pad);
    expect(await page.evaluate(() => document.activeElement?.localName)).not.toBe('button');
  });

  test(
    'Tab into a page button in a custom row selects its track (focusin)',
    ACCESSIBILITY,
    async ({ page }) => {
      const lead = await trackIdOf(page, '#lead');
      const bass = await trackIdOf(page, '#bass');
      // From the volume slider before it in Lead's row, with Bass selected meanwhile.
      await page.evaluate((id) => {
        (document.querySelector('#lead daw-volume-slider') as HTMLElement).focus();
        (document.querySelector('#editor') as unknown as Editor).selectedTrackId = id;
      }, bass);
      await page.keyboard.press('Tab');
      await expect.poll(() => page.evaluate(() => document.activeElement?.className)).toBe('fx');
      expect(
        await page.evaluate(
          () => (document.querySelector('#editor') as unknown as Editor).selectedTrackId
        )
      ).toBe(lead);
    }
  );

  test('the grip in a custom row reorders; another drag shifts the custom row', async ({
    page,
  }) => {
    // Lead's own grip (an element of the page, in its custom row): down one row.
    await dragToRow(page, page.locator('#lead daw-track-grip'), 0, 1);
    await page.mouse.up();
    await expect.poll(() => trackNames(page)).toEqual(['Kick', 'Synth 1', 'Synth 2', 'Bass']);
    await expectDrawnInRow(page, '#lead');

    // Bass's strip grip up past Pad: Pad's custom row (its content) shifts down.
    const bass = await trackIdOf(page, '#bass');
    const bassGrip = rowOf(page, bass).locator('daw-track-grip');
    // As dragToRow scrolls: the page is a few pixels higher than the viewport.
    await bassGrip.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const padBefore = (await rectOf(page, '#pad > [slot="controls"]'))!;
    const bassRow = await boxOf(rowOf(page, bass));
    await dragToRow(page, bassGrip, 3, 2);
    await expect
      .poll(async () => (await rectOf(page, '#pad > [slot="controls"]'))!.y - padBefore.y)
      .toBeCloseTo(bassRow.height, 0);
    await page.mouse.up();
    await expect.poll(() => trackNames(page)).toEqual(['Kick', 'Synth 1', 'Bass', 'Synth 2']);
  });

  test('the content removed mid-drag of its own grip: rows back, nothing reorders, next drag works', async ({
    page,
  }) => {
    const order = await trackNames(page);
    const lead = await trackIdOf(page, '#lead');
    await dragToRow(page, page.locator('#lead daw-track-grip'), 0, 1);
    await expect
      .poll(() => rowOf(page, lead).evaluate((el) => (el as HTMLElement).style.transform))
      .not.toBe('');
    // A framework re-render: the row's content leaves with the button held.
    await page.evaluate(() => document.querySelector('#lead > [slot="controls"]')!.remove());
    await page.mouse.up();
    await expect.poll(() => rowKind(page, lead)).toBe('strip');
    // Every row and lane is back in place (a drag left running keeps them moved).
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

    await dragToRow(page, rowOf(page, lead).locator('daw-track-grip'), 0, 1);
    await page.mouse.up();
    await expect.poll(() => trackNames(page)).toEqual([order[1], order[0], ...order.slice(2)]);
  });

  test('content added to a strip track switches the row; the slot attribute removed switches back', async ({
    page,
  }) => {
    const bass = await trackIdOf(page, '#bass');
    expect(await rowKind(page, bass)).toBe('strip');
    await page.evaluate(() => {
      const row = document.createElement('div');
      row.slot = 'controls';
      row.id = 'bass-content';
      row.innerHTML = '<button>Bass row</button>';
      document.querySelector('#bass')!.append(row);
    });
    await expectDrawnInRow(page, '#bass');

    await page.evaluate(() => document.querySelector('#bass-content')!.removeAttribute('slot'));
    await expect.poll(() => rowKind(page, bass)).toBe('strip');
    await expect(rowOf(page, bass).locator('daw-track-controls')).toBeVisible();
    await expect.poll(async () => notDrawn(await rectOf(page, '#bass-content'))).toBe(true);
  });

  test('a handed-in arrangement holding a page id: the strip; the content not drawn', async ({
    page,
  }) => {
    const lead = await trackIdOf(page, '#lead');
    const enginePath = `${process.cwd()}/packages/engine/src/index.ts`;
    await page.evaluate(
      async ({ path, id }) => {
        const { createArrangement } = await import(/* @vite-ignore */ `/@fs${path}`);
        const editor = document.querySelector('#editor') as unknown as Editor;
        editor.arrangement = createArrangement({
          tracks: [
            {
              id,
              name: 'Handed',
              kind: 'midi',
              volume: 1,
              pan: 0,
              muted: false,
              soloed: false,
              clips: [],
            },
          ],
        });
      },
      { path: enginePath, id: lead }
    );
    await expect.poll(() => trackNames(page)).toEqual(['Handed']);
    await expect.poll(() => rowKind(page, lead)).toBe('strip');
    await expect(rows(page)).toHaveCount(1);
    for (const track of CUSTOM) {
      await expect
        .poll(async () => notDrawn(await rectOf(page, `${track} > [slot="controls"]`)))
        .toBe(true);
    }
  });

  test('a detached track (its track removed through the arrangement) with content: no row; the content not drawn', async ({
    page,
  }) => {
    await page.evaluate(() => {
      const editor = document.querySelector('#editor') as unknown as Editor;
      const late = document.createElement('daw-track');
      late.id = 'late';
      late.setAttribute('name', 'Late');
      late.setAttribute('kind', 'midi');
      late.innerHTML = '<div slot="controls" id="late-content"><button>Late</button></div>';
      editor.append(late);
    });
    await waitForRows(page, TRACK_COUNT + 1);
    await expectDrawnInRow(page, '#late');
    const late = await trackIdOf(page, '#late');

    // #994: a page track's arrival is no undo step, so no Undo detaches it; a
    // removal made through the arrangement does.
    await page.evaluate(
      (id) => (document.querySelector('#editor') as unknown as Editor).arrangement!.removeTrack(id),
      late
    );
    await expect
      .poll(() => page.evaluate(() => document.querySelector('#late')!.matches(':state(detached)')))
      .toBe(true);
    await waitForRows(page, TRACK_COUNT);
    expect(await rowKind(page, late)).toBeNull();
    await expect.poll(async () => notDrawn(await rectOf(page, '#late-content'))).toBe(true);
  });

  test('editor.removeTrack() of a custom-row track, then Undo: a strip row for the track', async ({
    page,
  }) => {
    const lead = await trackIdOf(page, '#lead');
    // #994: the page's own removal is gone for good (no step); the editor's
    // removeTrack() is the user's edit, one step, and removes the element too.
    await page.evaluate(
      (id) => (document.querySelector('#editor') as unknown as Editor).removeTrack(id),
      lead
    );
    await waitForRows(page, TRACK_COUNT - 1);
    expect(await rowKind(page, lead)).toBeNull();

    await page.evaluate(() => (document.querySelector('#editor') as unknown as Editor).undo());
    await waitForRows(page, TRACK_COUNT);
    expect(await rowKind(page, lead)).toBe('strip');
    await expect(rowOf(page, lead).locator('daw-track-controls')).toBeVisible();
  });

  test('editor.removeTrack(id) of a custom-row track: the element and the row go', async ({
    page,
  }) => {
    const lead = await trackIdOf(page, '#lead');
    await page.evaluate(
      (id) => (document.querySelector('#editor') as unknown as Editor).removeTrack(id),
      lead
    );
    await waitForRows(page, TRACK_COUNT - 1);
    expect(await page.evaluate(() => document.querySelector('#lead'))).toBeNull();
    expect(await rowKind(page, lead)).toBeNull();

    // The remove button in Drums' custom row does the same.
    const drums = await trackIdOf(page, '#drums');
    await page.locator('#drums app-row daw-remove-track-button').click();
    await waitForRows(page, TRACK_COUNT - 2);
    expect(await page.evaluate(() => document.querySelector('#drums'))).toBeNull();
    expect(await rowKind(page, drums)).toBeNull();
  });

  test('a <span> appended to the editor later is drawn (trailing slot)', async ({ page }) => {
    await page.evaluate(() => {
      const span = document.createElement('span');
      span.id = 'later';
      span.textContent = 'Appended later';
      document.querySelector('#editor')!.append(span);
    });
    const body = await boxOf(page.locator('#editor .body'));
    await expect(async () => {
      const span = await rectOf(page, '#later');
      expect(span!.width).toBeGreaterThan(0);
      expect(span!.height).toBeGreaterThan(0);
      // At the editor's bottom, below the rows.
      expect(span!.y).toBeGreaterThanOrEqual(body.y + body.height - TOLERANCE);
    }).toPass({ timeout: 5000 });
  });

  test('an HTML comment among the editor children: the rows and the custom row are drawn', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.evaluate(() => {
      const editor = document.querySelector('#editor')!;
      editor.insertBefore(document.createComment(' a note '), document.querySelector('#lead'));
      const span = document.createElement('span');
      span.id = 'after-comment';
      span.textContent = 'After the comment';
      editor.append(span);
    });
    await expect(async () => {
      const span = await rectOf(page, '#after-comment');
      expect(span!.height).toBeGreaterThan(0);
    }).toPass({ timeout: 5000 });
    await expect(rows(page)).toHaveCount(TRACK_COUNT);
    for (const track of CUSTOM) await expectDrawnInRow(page, track);
    expect(
      await page.evaluate(() =>
        [...document.querySelector('#editor')!.childNodes].some(
          (n) => n.nodeType === Node.COMMENT_NODE
        )
      )
    ).toBe(true);
    expect(errors).toEqual([]);
  });

  test('a control directly in <daw-track> (outside slot="controls"): linked (acts on the track), not drawn', async ({
    page,
  }) => {
    await page.evaluate(() => {
      const mute = document.createElement('daw-mute-button');
      mute.id = 'direct-mute';
      document.querySelector('#bass')!.append(mute);
    });
    await expect
      .poll(() =>
        page.evaluate(() => {
          const mute = document.querySelector('#direct-mute') as HTMLElement;
          return !!mute.shadowRoot?.querySelector('button') && !mute.matches(':state(unlinked)');
        })
      )
      .toBe(true);
    expect(notDrawn(await rectOf(page, '#direct-mute'))).toBe(true);
    // Not drawn, so not clickable by pointer: its own button's click().
    await page.evaluate(() =>
      document.querySelector('#direct-mute')!.shadowRoot!.querySelector('button')!.click()
    );
    await expect
      .poll(() => page.evaluate(() => (document.querySelector('#bass') as TrackEl).muted))
      .toBe(true);
  });

  test('a <daw-track> wrapped in a page <div> inside the editor: strip row, one warning, content drawn below the rows', async ({
    page,
  }) => {
    const warnings: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'warning' && m.text().includes('is not a direct child of <daw-editor>')) {
        warnings.push(m.text());
      }
    });
    await page.evaluate(() => {
      const wrap = document.createElement('div');
      wrap.id = 'wrap';
      wrap.innerHTML =
        '<daw-track id="wrapped" name="Wrapped" kind="midi">' +
        '<div slot="controls" id="wrapped-content"><button>Wrapped</button></div></daw-track>';
      document.querySelector('#editor')!.append(wrap);
    });
    await waitForRows(page, TRACK_COUNT + 1);
    const wrapped = await trackIdOf(page, '#wrapped');
    await expect.poll(() => rowKind(page, wrapped)).toBe('strip');
    const body = await boxOf(page.locator('#editor .body'));
    await expect(async () => {
      const content = await rectOf(page, '#wrapped-content');
      expect(content!.height).toBeGreaterThan(0);
      expect(content!.y).toBeGreaterThanOrEqual(body.y + body.height - TOLERANCE);
    }).toPass({ timeout: 5000 });
    // More renders give no second warning.
    await page.evaluate(async () => {
      const editor = document.querySelector('#editor') as unknown as Editor;
      editor.waveHeight = 80;
      await editor.updateComplete;
      editor.waveHeight = 90;
      await editor.updateComplete;
    });
    await page.waitForTimeout(300);
    expect(warnings).toHaveLength(1);
  });

  test('the controls in <app-row> (an app shadow root) act on #drums', async ({ page }) => {
    const name = page.locator('#drums app-row daw-track-name');
    await expect.poll(() => name.evaluate((el) => el.shadowRoot?.textContent?.trim())).toBe('Kick');
    await page.locator('#drums app-row daw-mute-button').click();
    await expect
      .poll(() =>
        page.evaluate(() =>
          ['#lead', '#drums', '#pad', '#bass'].map(
            (s) => (document.querySelector(s) as TrackEl).muted
          )
        )
      )
      .toEqual([false, true, false, false]);
  });

  test('a <daw-track-controls> in slot="controls" with a page button beside it: drawn at the row height; its mute acts on the track', async ({
    page,
  }) => {
    const pad = await trackIdOf(page, '#pad');
    const row = await boxOf(rowOf(page, pad));
    const content = (await rectOf(page, '#pad'))!;
    const strip = (await rectOf(page, '#pad daw-track-controls'))!;
    const more = (await rectOf(page, '#pad .strip-plus > button'))!;
    expectInside(strip, row);
    expectInside(more, row);
    expect(Math.abs(strip.height - content.height)).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(more.height - content.height)).toBeLessThanOrEqual(TOLERANCE);
    expect(more.x).toBeGreaterThanOrEqual(strip.x + strip.width - TOLERANCE);

    await page.locator('#pad daw-track-controls daw-mute-button').click();
    await expect
      .poll(() => page.evaluate(() => (document.querySelector('#pad') as TrackEl).muted))
      .toBe(true);
  });

  test('a <daw-track> in no editor: its slot="controls" content is drawn where it sits; its controls are disabled', async ({
    page,
  }) => {
    await page.evaluate(() => {
      const track = document.createElement('daw-track');
      track.id = 'loose';
      track.setAttribute('name', 'Loose');
      track.setAttribute('kind', 'midi');
      track.innerHTML =
        '<div slot="controls" id="loose-content"><daw-mute-button></daw-mute-button></div>';
      document.body.append(track);
    });
    await expect(async () => {
      expectInside(await rectOf(page, '#loose-content'), await rectOf(page, '#loose'));
    }).toPass({ timeout: 5000 });
    // Unavailable is aria-disabled, not disabled (#726): the button keeps focus.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const button = document
            .querySelector('#loose daw-mute-button')!
            .shadowRoot?.querySelector('button');
          return {
            ariaDisabled: button?.getAttribute('aria-disabled'),
            disabled: button?.disabled,
          };
        })
      )
      .toEqual({ ariaDisabled: 'true', disabled: false });
  });

  test('two slot="controls" children are both drawn in the row, in DOM order', async ({ page }) => {
    const lead = await trackIdOf(page, '#lead');
    await page.evaluate(() => {
      const first = document.querySelector('#lead > [slot="controls"]') as HTMLElement;
      // Both fit in the 109 px row: the page's `height: 100%` would push the second out.
      first.style.height = '60px';
      const second = document.createElement('div');
      second.slot = 'controls';
      second.id = 'lead-second';
      second.style.height = '24px';
      second.innerHTML = '<button>Second</button>';
      first.after(second);
    });
    const row = await boxOf(rowOf(page, lead));
    await expect(async () => {
      const first = await rectOf(page, '#lead > [slot="controls"]:not(#lead-second)');
      const second = await rectOf(page, '#lead-second');
      expectInside(first, row);
      expectInside(second, row);
      // Two blocks in the <daw-track> (display: block; its slot draws no box)
      // stack: the second starts where the first ends.
      expect(second!.y).toBeGreaterThanOrEqual(first!.y + first!.height - TOLERANCE);
    }).toPass({ timeout: 5000 });
  });

  test('a child of <daw-editor> with a slot attribute is drawn below the rows', async ({
    page,
  }) => {
    await page.evaluate(() => {
      const p = document.createElement('p');
      p.id = 'slotted-p';
      p.slot = 'whatever';
      p.textContent = 'A slot attribute is ignored here';
      document.querySelector('#editor')!.append(p);
    });
    const last = await boxOf(rows(page).last());
    await expect(async () => {
      const p = await rectOf(page, '#slotted-p');
      expect(p!.width).toBeGreaterThan(0);
      expect(p!.height).toBeGreaterThan(0);
      expect(p!.y).toBeGreaterThanOrEqual(last.y + last.height - TOLERANCE);
    }).toPass({ timeout: 5000 });
  });

  test(
    'focus in a custom row goes to <body> when the row goes (a handed-in arrangement holding its id)',
    ACCESSIBILITY,
    async ({ page }) => {
      await page.evaluate(() => (document.querySelector('#lead .fx') as HTMLElement).focus());
      expect(await page.evaluate(() => document.activeElement?.className)).toBe('fx');
      await handIn(page, await trackIdOf(page, '#lead'));
      const after = await page.evaluate(async () => {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const r = document.querySelector('#lead .fx')!.getBoundingClientRect();
        return { active: document.activeElement?.localName, box: { ...r.toJSON() } as Box };
      });
      expect(after.active).toBe('body');
      expect(notDrawn(after.box)).toBe(true);
    }
  );

  test('a nested control acts on the handed-in track holding its id; the own track is untouched', async ({
    page,
  }) => {
    const lead = await trackIdOf(page, '#lead');
    await handIn(page, lead);
    await expect.poll(() => trackNames(page)).toEqual(['Handed']);
    // Not drawn while handed in (the editor's hidden slot): only script reaches its button.
    await page.evaluate(() =>
      document.querySelector('#lead daw-mute-button')!.shadowRoot!.querySelector('button')!.click()
    );
    const handedMuted = (id: string) =>
      page.evaluate(
        (i) =>
          (
            document.querySelector('#editor') as unknown as {
              arrangement: { getMixer(): ReadonlyMap<string, { muted: boolean }> };
            }
          ).arrangement
            .getMixer()
            .get(i)?.muted,
        id
      );
    await expect.poll(() => handedMuted(lead)).toBe(true);
    await page.evaluate(() => {
      (document.querySelector('#editor') as unknown as Editor).arrangement = null;
    });
    await expect
      .poll(() =>
        page.evaluate(
          (id) =>
            (
              document.querySelector('#editor') as unknown as {
                tracks: Array<{ trackId: string; muted: boolean }>;
              }
            ).tracks.find((t) => t.trackId === id)?.muted,
          lead
        )
      )
      .toBe(false);
  });
});

test.describe('dawcore: a custom row is a size container (#484)', { tag: '@webcomponents' }, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(PAGE);
    // Only the page's adapter is needed: the test's editor has no audio.
    await page.waitForFunction(
      () => !!(document.querySelector('#editor') as unknown as Editor | null)?.adapter,
      null,
      { timeout: 30000 }
    );
  });

  test('container query: .wide hidden at a short row, shown at a tall one', async ({ page }) => {
    // The page's rule: @container (max-height: 70px) { .row .wide { display: none } }.
    await addSecondEditor(
      page,
      '<daw-track id="cq" name="CQ" kind="midi">' +
        '<div slot="controls" class="row"><span class="wide" id="cq-wide">wide</span></div>' +
        '</daw-track>',
      true,
      100
    );
    const cq = await trackIdOf(page, '#cq');
    await expect.poll(() => rowKind(page, cq, '#second')).toBe('custom');
    const state = () =>
      page.evaluate(() => ({
        track: Math.round(document.querySelector('#cq')!.getBoundingClientRect().height),
        display: getComputedStyle(document.querySelector('#cq-wide')!).display,
      }));
    const setHeight = (h: number) =>
      page.evaluate((v) => {
        (document.querySelector('#second') as unknown as Editor).waveHeight = v;
      }, h);

    await expect.poll(async () => (await state()).track).toBeGreaterThan(70);
    expect((await state()).display).not.toBe('none');

    await setHeight(50);
    await expect.poll(async () => (await state()).track).toBeLessThanOrEqual(70);
    await expect.poll(async () => (await state()).display).toBe('none');

    await setHeight(100);
    await expect.poll(async () => (await state()).track).toBeGreaterThan(70);
    await expect.poll(async () => (await state()).display).not.toBe('none');
  });
});
