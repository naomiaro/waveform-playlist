import { test, expect, type Locator, type Page } from '@playwright/test';

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/**
 * The selected track (#1116): a mark over its controls and its timeline row,
 * and `aria-current` on the group its controls are. Focus in a track's
 * controls selects it, in both editors.
 */

/** Whether the element under a point of `handle`'s top edge, where the mark is drawn, is the handle. */
async function handleIsHitUnderTheMark(handle: Locator): Promise<boolean> {
  await handle.scrollIntoViewIfNeeded();
  return handle.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const root = el.getRootNode() as Document | ShadowRoot;
    return [box.top + 1, box.bottom - 2].every(
      (y) => root.elementFromPoint(box.left + box.width / 2, y) === el
    );
  });
}

/** A pressed control takes no focus, as a button in Safari: only the click can select. */
async function withoutFocusOnPress(page: Page): Promise<void> {
  await page.evaluate(() =>
    document.addEventListener('mousedown', (e) => e.preventDefault(), { capture: true })
  );
}

/** Presses `control` and releases the pointer at the top of the page. */
async function pressAndGiveUp(page: Page, control: Locator): Promise<void> {
  await control.scrollIntoViewIfNeeded();
  const box = (await control.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(2, 2, { steps: 4 });
  await page.mouse.up();
}

/** Focus events reach no listener: a press on a slider in Safari gives it no focus. */
async function withoutFocusEvents(page: Page): Promise<void> {
  await page.evaluate(() =>
    window.addEventListener('focusin', (e) => e.stopImmediatePropagation(), { capture: true })
  );
}

/** A finger on `slider` at `from` of its width, moved by `dx`, `dy` and lifted. */
async function touchDrag(
  page: Page,
  slider: Locator,
  dx: number,
  dy: number,
  from = 0.2
): Promise<void> {
  await slider.scrollIntoViewIfNeeded();
  const box = (await slider.boundingBox())!;
  const [x, y] = [box.x + box.width * from, box.y + box.height / 2];
  const client = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: object[]) =>
    client.send('Input.dispatchTouchEvent', { type, touchPoints: points as never });
  await send('touchStart', [{ x, y }]);
  for (let i = 1; i <= 8; i++) {
    await send('touchMove', [{ x: x + (dx * i) / 8, y: y + (dy * i) / 8 }]);
  }
  await send('touchEnd', []);
}

/** A tap at a fifth of `slider`. */
async function tapSlider(page: Page, slider: Locator): Promise<void> {
  await slider.scrollIntoViewIfNeeded();
  const box = (await slider.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width * 0.2, box.y + box.height / 2);
}

/** A mouse drag that starts on `slider` and is released over `end`. */
async function dragReleasedOver(page: Page, slider: Locator, end: Locator): Promise<void> {
  await slider.scrollIntoViewIfNeeded();
  const from = (await slider.boundingBox())!;
  const to = (await end.boundingBox())!;
  await page.mouse.move(from.x + from.width / 5, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
}

/**
 * The mark is drawn where its track is: the one in the controls has the box of
 * the group, the one in the timeline the box of the row, and the two are level,
 * so that their lines meet.
 */
async function marksAreOnTheTrack(group: Locator, row: Locator, mark: string): Promise<void> {
  await expect(async () => {
    // A border of the group or the row is outside the mark.
    const inner = (el: Element) => {
      const box = el.getBoundingClientRect();
      return [box.left, box.top, (el as HTMLElement).clientWidth, (el as HTMLElement).clientHeight];
    };
    const outer = (el: Element) => {
      const box = el.getBoundingClientRect();
      return [box.left, box.top, box.width, box.height];
    };
    const tops: number[] = [];
    for (const holder of [group, row]) {
      const expected = await holder.evaluate(inner);
      const drawn = await holder.locator(mark).evaluate(outer);
      expected.forEach((value, at) => expect(Math.abs(drawn[at] - value)).toBeLessThan(1));
      tops.push(drawn[1], drawn[1] + drawn[3]);
    }
    expect(Math.abs(tops[0] - tops[2])).toBeLessThan(0.5);
    expect(Math.abs(tops[1] - tops[3])).toBeLessThan(0.5);
  }).toPass({ timeout: 5000 });
}

/**
 * A slider used by a finger gives no click and no focus, and a mouse drag
 * released outside it no click (Safari gives no focus either): the change of
 * its value selects the track, once. A scroll that starts on it changes no
 * value and selects nothing.
 */
async function sliderUseSelects(
  page: Page,
  groupAt: (index: number) => Locator,
  selections: () => Promise<number>
): Promise<void> {
  const volume = (index: number) => groupAt(index).getByRole('slider', { name: /^Volume/ });
  const pan = (index: number) => groupAt(index).getByRole('slider', { name: /^Pan/ });
  await withoutFocusEvents(page);

  // Up from the thumb of a centred Pan: the page scrolls.
  const scrolled = () => page.evaluate(() => window.scrollY);
  const top = await scrolled();
  await touchDrag(page, pan(1), 0, -90, 0.5);
  await expect.poll(scrolled).toBeGreaterThan(top);
  await expect(pan(1)).toHaveValue('0');
  await expect(groupAt(1)).not.toHaveAttribute('aria-current');
  expect(await selections()).toBe(0);

  // The first change is the one that selects, and it is kept.
  await tapSlider(page, pan(1));
  await expect(groupAt(1)).toHaveAttribute('aria-current', 'true');
  await expect.poll(async () => Number(await pan(1).inputValue())).toBeLessThan(-0.3);
  await touchDrag(page, pan(2), 40, 0);
  await expect(groupAt(2)).toHaveAttribute('aria-current', 'true');
  await expect(pan(2)).not.toHaveValue('0');
  await dragReleasedOver(page, volume(0), groupAt(1));
  await expect(groupAt(0)).toHaveAttribute('aria-current', 'true');
  await expect(groupAt(1)).not.toHaveAttribute('aria-current');
  expect(await selections()).toBe(3);
}

test.describe('The selected track in React', { tag: ['@react', '@accessibility'] }, () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/multi-clip`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
  });

  test('moves with the focus from one track to the next', async ({ page }) => {
    const kick = page.getByRole('group', { name: 'Kick', exact: true });
    const hiHat = page.getByRole('group', { name: 'HiHat', exact: true });
    const marks = page.locator('[data-selected-track-mark]');
    await expect(kick).not.toHaveAttribute('aria-current');

    await kick.getByRole('slider', { name: 'Pan, Kick' }).focus();
    await expect(kick).toHaveAttribute('aria-current', 'true');
    await expect(marks).toHaveCount(2);

    // The next Tab stop is the next track's Mute.
    await page.keyboard.press('Tab');
    await expect(hiHat.getByRole('button', { name: 'Mute, HiHat' })).toBeFocused();
    await expect(hiHat).toHaveAttribute('aria-current', 'true');
    await expect(kick).not.toHaveAttribute('aria-current');
    await expect(hiHat.locator('[data-selected-track-mark]')).toBeVisible();
    await expect(
      page.locator('[data-track-row][data-selected="true"] [data-selected-track-mark]')
    ).toBeVisible();
    await expect(marks).toHaveCount(2);
    await marksAreOnTheTrack(
      hiHat,
      page.locator('[data-track-row][data-selected="true"]'),
      '[data-selected-track-mark]'
    );
  });

  test('a press selects at its release where a pressed button takes no focus', async ({ page }) => {
    await withoutFocusOnPress(page);
    const kick = page.getByRole('group', { name: 'Kick', exact: true });
    const hiHat = page.getByRole('group', { name: 'HiHat', exact: true });
    await pressAndGiveUp(page, hiHat.getByRole('button', { name: /^Mute/ }));
    await expect(hiHat).not.toHaveAttribute('aria-current');

    await hiHat.getByRole('button', { name: /^Mute/ }).click();
    await expect(hiHat).toHaveAttribute('aria-current', 'true');
    // An unavailable button stops its click; the press selects all the same.
    const mute = kick.getByRole('button', { name: /^Mute/ });
    await mute.evaluate((el) => el.setAttribute('aria-disabled', 'true'));
    await mute.click({ force: true });
    await expect(mute).toHaveAttribute('aria-pressed', 'false');
    await expect(kick).toHaveAttribute('aria-current', 'true');
  });

  test('a trim handle of the selected track is still hit at the mark', async ({ page }) => {
    await page.getByRole('button', { name: 'Mute, Kick' }).focus();
    const row = page.locator('[data-track-row][data-selected="true"]');
    await expect(row.locator('[data-selected-track-mark]')).toBeVisible();
    const handle = row.locator('[data-boundary-edge="right"]').first();
    await expect(async () => {
      expect(await handleIsHitUnderTheMark(handle)).toBe(true);
    }).toPass({ timeout: 5000 });
  });

  test.describe('by touch', () => {
    test.use({ hasTouch: true });

    test('using a slider selects its track once, a scroll on it does not', async ({ page }) => {
      // The tracks' groups, not the view's around them.
      const groups = page.locator('[role="group"] [role="group"]:has([data-track-controls])');
      await page.evaluate(() => {
        const counted = window as unknown as { selections: number };
        counted.selections = 0;
        new MutationObserver((records) => {
          for (const { target } of records) {
            if ((target as Element).hasAttribute('aria-current')) counted.selections++;
          }
        }).observe(document.body, { subtree: true, attributeFilter: ['aria-current'] });
      });
      await sliderUseSelects(
        page,
        (index) => groups.nth(index),
        () => page.evaluate(() => (window as unknown as { selections: number }).selections)
      );
    });
  });

  // The mark takes no pointer events, so a hit test cannot see it over a ring.
  test('is under a clip whose header shows a focus, so it does not cover the ring', async ({
    page,
  }) => {
    const zIndex = (locator: Locator) =>
      locator.evaluate((el) => Number(getComputedStyle(el).zIndex));
    await page.getByRole('slider', { name: 'Pan, Kick' }).focus();
    const row = page.locator('[data-track-row][data-selected="true"]');
    const mark = row.locator('[data-selected-track-mark]');
    await expect(mark).toBeVisible();
    const clip = row.locator('[data-clip-container]').first();
    expect(await zIndex(clip)).toBeLessThan(await zIndex(mark));

    await clip.locator('[data-clip-id][role="button"], button[data-clip-id]').first().focus();
    await expect(async () => {
      expect(await zIndex(clip)).toBeGreaterThan(await zIndex(mark));
    }).toPass({ timeout: 5000 });
    // The raised clip is cut above the mark's bottom line, which stays whole.
    expect(await clip.evaluate((el) => getComputedStyle(el).clipPath)).toBe('inset(-6px -6px 2px)');
  });
});

test.describe(
  'The selected track in <daw-editor>',
  { tag: ['@webcomponents', '@accessibility'] },
  () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(`${DAWCORE_BASE}/multiclip.html`);
      await page.waitForFunction(
        () => (document.querySelector('daw-editor') as unknown as { canPlay: boolean })?.canPlay
      );
    });

    test('focus and a press in its controls mark the track, with one event', async ({ page }) => {
      const groups = page.locator('daw-editor .controls-row');
      await expect(groups.first()).toHaveAttribute('role', 'group');
      await page.evaluate(() => {
        const seen: string[] = [];
        (window as unknown as { seen: string[] }).seen = seen;
        document
          .querySelector('daw-editor')!
          .addEventListener('daw-track-select', (e) =>
            seen.push((e as CustomEvent<{ trackId: string }>).detail.trackId)
          );
      });
      const ids = await groups.evaluateAll((rows) =>
        rows.map((row) => (row as HTMLElement).dataset.trackId)
      );

      await groups.nth(0).getByRole('button', { name: /^Mute/ }).focus();
      await expect(groups.nth(0)).toHaveAttribute('aria-current', 'true');
      await groups.nth(1).getByRole('button', { name: /^Mute/ }).click();
      await expect(groups.nth(1)).toHaveAttribute('aria-current', 'true');
      await expect(groups.nth(0)).not.toHaveAttribute('aria-current');
      await expect(page.locator('daw-editor .selected-mark')).toHaveCount(2);
      await marksAreOnTheTrack(
        groups.nth(1),
        page.locator('daw-editor .track-row.selected'),
        '.selected-mark'
      );
      expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([
        ids[0],
        ids[1],
      ]);
    });

    // A focus on them selects the track, so the mark is always there with the ring.
    test('is under Remove and the grip, so it does not cover their rings', async ({ page }) => {
      const row = page.locator('daw-editor .controls-row').nth(1);
      for (const name of [/^Remove track/, /^Drag to reorder/]) {
        const button = row.getByRole('button', { name });
        await button.focus();
        const mark = row.locator('.selected-mark');
        await expect(mark).toBeVisible();
        // With pointer events on, a hit test sees what is drawn on top.
        const top = await mark.evaluate(
          (el: HTMLElement, box) => {
            el.style.pointerEvents = 'auto';
            const root = el.getRootNode() as ShadowRoot;
            const at = (x: number) => root.elementFromPoint(x, box!.y + 1)?.localName;
            return [at(box!.x + box!.width / 2), at(box!.x + box!.width + 30), at(box!.x - 30)];
          },
          await button.boundingBox()
        );
        expect(top[0], String(name)).toBe('daw-track-controls');
        // The mark's own line is still on top beside the button.
        expect(top.slice(1), String(name)).toContain('div');
      }
    });

    test("a strip of the page's own stays under an element that covers it", async ({ page }) => {
      const hit = await page.evaluate(async () => {
        const holder = document.createElement('div');
        holder.style.cssText = 'position: relative; width: 180px; height: 100px';
        const strip = document.createElement('daw-track-controls');
        strip.style.height = '100%';
        Object.assign(strip, { reorderable: true });
        const cover = document.createElement('div');
        cover.id = 'cover';
        cover.style.cssText = 'position: absolute; inset: 0; z-index: 1';
        holder.append(strip, cover);
        document.body.prepend(holder);
        await (strip as unknown as { updateComplete: Promise<unknown> }).updateComplete;
        return ['daw-remove-track-button', 'daw-track-grip'].map((tag) => {
          const box = strip.shadowRoot!.querySelector(tag)!.getBoundingClientRect();
          return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.id;
        });
      });
      expect(hit).toEqual(['cover', 'cover']);
    });

    test('a press selects at its release where a pressed button takes no focus', async ({
      page,
    }) => {
      await withoutFocusOnPress(page);
      const groups = page.locator('daw-editor .controls-row');
      await pressAndGiveUp(page, groups.nth(1).getByRole('button', { name: /^Mute/ }));
      await expect(groups.nth(1)).not.toHaveAttribute('aria-current');

      await groups.nth(1).getByRole('button', { name: /^Mute/ }).click();
      await expect(groups.nth(1)).toHaveAttribute('aria-current', 'true');
      // Unavailable on the first track; it stops its click, and the press selects all the same.
      const up = groups.nth(0).getByRole('button', { name: /^Move track up/ });
      await expect(up).toHaveAttribute('aria-disabled', 'true');
      await up.click({ force: true });
      await expect(groups.nth(0)).toHaveAttribute('aria-current', 'true');
    });

    test('a reorder drag selects its track, also when Escape cancels it', async ({ page }) => {
      const rows = page.locator('daw-editor .controls-row');
      const order = () => rows.evaluateAll((all) => all.map((row) => row.ariaLabel));
      const before = await order();
      const grip = (await rows.nth(1).locator('daw-track-grip').boundingBox())!;
      const x = grip.x + grip.width / 2;
      const y = grip.y + grip.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + 60, { steps: 6 });
      await expect(rows.nth(1)).toHaveAttribute('aria-current', 'true');
      await page.keyboard.press('Escape');
      await page.mouse.up();
      await expect(rows.nth(1)).toHaveAttribute('aria-current', 'true');
      expect(await order()).toEqual(before);
    });

    test('a trim handle of the selected track is still hit at the mark', async ({ page }) => {
      await page.locator('daw-editor').getByRole('button', { name: /^Mute/ }).first().focus();
      const row = page.locator('daw-editor .track-row.selected');
      await expect(row.locator('.selected-mark')).toBeVisible();
      const handle = row.locator('.clip-boundary[data-boundary-edge="right"]').first();
      await expect(async () => {
        expect(await handleIsHitUnderTheMark(handle)).toBe(true);
      }).toPass({ timeout: 5000 });
    });

    test.describe('by touch', () => {
      test.use({ hasTouch: true });

      test('using a slider selects its track once, a scroll on it does not', async ({ page }) => {
        const rows = page.locator('daw-editor .controls-row');
        await countSelections(page);
        await sliderUseSelects(
          page,
          (index) => rows.nth(index),
          () => selectionsOf(page)
        );
      });

      // As React draws a controlled input from a store: rendered at the
      // selection, it gets the old value back, and its handler reads that.
      test("the new value of a page's own slider reaches the page before the selection", async ({
        page,
      }) => {
        await openWithOwnInput(page, 'range');
        await tapSlider(page, page.locator('#own-input'));
        await expect.poll(() => selectionsOf(page)).toBe(1);
        expect(Number(await page.locator('#own-input').inputValue())).toBeLessThan(40);
      });
    });

    // The event's target is then the page's element, not the checkbox.
    test("so does a checkbox in the shadow root of a page's element", async ({ page }) => {
      await openWithOwnInput(page, 'checkbox');
      await page.locator('#own-input').click();
      await expect.poll(() => selectionsOf(page)).toBe(1);
      await expect(page.locator('#own-input')).toBeChecked();
    });
  }
);

/** Counts the editor's `daw-track-select` events from now on. */
async function countSelections(page: Page): Promise<void> {
  await page.evaluate(() => {
    const counted = window as unknown as { selections: number };
    counted.selections = 0;
    document
      .querySelector('daw-editor')!
      .addEventListener('daw-track-select', () => counted.selections++);
  });
}
const selectionsOf = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { selections: number }).selections);

/**
 * The page with custom rows, with an input of its own in one: a slider in the
 * row, or a checkbox in the shadow root of the page's element there. It is
 * drawn at every selection, as a controlled input of React's is.
 */
async function openWithOwnInput(page: Page, type: 'range' | 'checkbox'): Promise<void> {
  await page.goto(`${DAWCORE_BASE}/controls-slot.html`);
  await page.waitForFunction(
    () => (document.querySelector('daw-editor') as unknown as { canPlay: boolean })?.canPlay
  );
  await countSelections(page);
  await page.evaluate((type) => {
    const input = document.createElement('input');
    input.type = type;
    input.id = 'own-input';
    let { value, checked } = input;
    input.addEventListener(type === 'range' ? 'input' : 'click', () => {
      ({ value, checked } = input);
    });
    document.querySelector('daw-editor')!.addEventListener('daw-track-select', () => {
      input.value = value;
      input.checked = checked;
    });
    const place =
      type === 'range'
        ? document.querySelector('#pad .strip-plus')!
        : document.querySelector('#drums app-row')!.shadowRoot!;
    place.append(input);
  }, type);
  await withoutFocusEvents(page);
}

/** Where focus is, through every open shadow root: its name, id or tag. */
const focused = (page: Page): Promise<string> =>
  page.evaluate(() => {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el?.ariaLabel || el?.id || el?.localName || 'none';
  });

interface ReorderingEditor {
  readonly canPlay: boolean;
  readonly tracks: ReadonlyArray<{ trackId: string; name: string }>;
  selectedTrackId: string | null;
  reorderTrack(trackId: string, toIndex: number): void;
}
const namesInOrder = (page: Page): Promise<string[]> =>
  page
    .locator('daw-editor .controls-row')
    .evaluateAll((rows) => rows.map((row) => row.ariaLabel ?? ''));

// Lit moves the row in the DOM, which takes the focus out of it.
test.describe(
  'Focus when <daw-editor> reorders its tracks',
  { tag: ['@webcomponents', '@accessibility'] },
  () => {
    const open = async (page: Page, file: string) => {
      await page.goto(`${DAWCORE_BASE}/${file}`);
      await page.waitForFunction(
        () => (document.querySelector('daw-editor') as unknown as { canPlay: boolean })?.canPlay
      );
    };

    test('Move down pressed several times with Enter keeps it, and selects once', async ({
      page,
    }) => {
      await open(page, 'multiclip.html');
      const [first, second, third, fourth] = await namesInOrder(page);
      await countSelections(page);
      await page
        .locator('daw-editor')
        .getByRole('button', { name: `Move track down ${first}` })
        .focus();
      for (const order of [
        [second, first, third],
        [second, third, first],
        [second, third, fourth],
      ]) {
        await page.keyboard.press('Enter');
        await expect.poll(async () => (await namesInOrder(page)).slice(0, 3)).toEqual(order);
        expect(await focused(page)).toBe(`Move track down ${first}`);
      }
      expect(await selectionsOf(page)).toBe(1);
    });

    test('an Undo of a move, with another track selected, keeps it and selects nothing', async ({
      page,
    }) => {
      await open(page, 'multiclip.html');
      const before = await namesInOrder(page);
      await page
        .locator('daw-editor')
        .getByRole('button', { name: `Mute, ${before[0]}`, exact: true })
        .focus();
      await countSelections(page);
      await page.evaluate(() => {
        const editor = document.querySelector('daw-editor') as unknown as ReorderingEditor;
        editor.reorderTrack(editor.tracks[0].trackId, 3);
        editor.selectedTrackId = editor.tracks[1].trackId;
      });
      await expect.poll(() => namesInOrder(page)).not.toEqual(before);
      expect(await focused(page)).toBe(`Mute, ${before[0]}`);
      for (const step of ['undo', 'redo'] as const) {
        const was = await namesInOrder(page);
        await page.evaluate((name) => {
          const editor = document.querySelector('daw-editor') as unknown as {
            arrangement: Record<string, () => void>;
          };
          editor.arrangement[name]();
        }, step);
        await expect.poll(() => namesInOrder(page)).not.toEqual(was);
        expect(await focused(page)).toBe(`Mute, ${before[0]}`);
      }
      // The page's own selection, and no other.
      expect(await selectionsOf(page)).toBe(1);
      await expect(
        page.locator('daw-editor .controls-row[aria-current="true"]')
      ).not.toHaveAttribute('aria-label', before[0]);
    });

    test('a grip drag of the row that holds it keeps it', async ({ page }) => {
      await open(page, 'multiclip.html');
      const before = await namesInOrder(page);
      const rows = page.locator('daw-editor .controls-row');
      await rows.nth(0).getByRole('button', { name: /^Mute/ }).focus();
      const grip = (await rows.nth(0).locator('daw-track-grip').boundingBox())!;
      const { height } = (await rows.nth(0).boundingBox())!;
      const x = grip.x + grip.width / 2;
      const y = grip.y + grip.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + height * 1.5, { steps: 8 });
      await page.mouse.up();
      await expect.poll(() => namesInOrder(page)).not.toEqual(before);
      expect(await focused(page)).toBe(`Mute, ${before[0]}`);
    });

    test('a page button outside keeps it, also when the page moves it there before the redraw', async ({
      page,
    }) => {
      await open(page, 'multiclip.html');
      const before = await namesInOrder(page);
      await page.evaluate(() => {
        const editor = document.querySelector('daw-editor') as unknown as ReorderingEditor;
        const button = document.createElement('button');
        button.id = 'outside';
        button.textContent = 'Down';
        button.onclick = () => editor.reorderTrack(editor.tracks[0].trackId, 1);
        document.body.prepend(button);
      });
      await page.locator('#outside').focus();
      await page.keyboard.press('Enter');
      await expect.poll(() => namesInOrder(page)).not.toEqual(before);
      expect(await focused(page)).toBe('outside');

      const now = await namesInOrder(page);
      await page
        .locator('daw-editor .controls-row')
        .nth(0)
        .getByRole('button', { name: /^Mute/ })
        .focus();
      await page.evaluate(() => {
        const editor = document.querySelector('daw-editor') as unknown as ReorderingEditor;
        editor.reorderTrack(editor.tracks[0].trackId, 1);
        document.querySelector<HTMLElement>('#outside')!.focus();
      });
      await expect.poll(() => namesInOrder(page)).not.toEqual(now);
      expect(await focused(page)).toBe('outside');
    });

    test("in a custom row it stays, also on a button in an app's shadow root", async ({ page }) => {
      await open(page, 'controls-slot.html');
      await page.evaluate(() => {
        const editor = document.querySelector('daw-editor') as unknown as ReorderingEditor;
        const places: Array<[string, ParentNode & Node]> = [
          ['drums', document.querySelector('#drums app-row')!.shadowRoot!],
          ['pad', document.querySelector('#pad .strip-plus')!],
        ];
        for (const [track, place] of places) {
          const button = document.createElement('button');
          button.id = `${track}-down`;
          button.textContent = 'Down';
          button.onclick = () => {
            const { trackId } = document.getElementById(track) as unknown as { trackId: string };
            const at = editor.tracks.findIndex((t) => t.trackId === trackId);
            editor.reorderTrack(trackId, at + 1);
          };
          place.append(button);
        }
      });
      for (const id of ['drums-down', 'pad-down']) {
        const before = await namesInOrder(page);
        await page.locator(`#${id}`).focus();
        await page.keyboard.press('Enter');
        await expect.poll(() => namesInOrder(page)).not.toEqual(before);
        // Chromium takes focus from an element with no box at a later frame.
        await page.evaluate(
          () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
        );
        expect(await focused(page)).toBe(id);
      }
    });
  }
);
