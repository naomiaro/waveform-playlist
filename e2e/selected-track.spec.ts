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
  }
);
