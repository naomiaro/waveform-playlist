/**
 * #1113: the clips of an editor are a keyboard list, a listbox with one Tab
 * stop, and a panel moves, trims and removes the selected clip without a drag
 * (WCAG 2.1.1, 2.5.7). The two editors run the same checks, on their
 * multi-clip pages, which hold the same clips.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';

const REACT = { tag: ['@react', '@accessibility'] };
const WEBCOMPONENTS = { tag: ['@webcomponents', '@accessibility'] };
const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

const list = (page: Page) => page.getByRole('listbox', { name: 'Clips', exact: true });
const clips = (page: Page) => list(page).getByRole('option');
const clipOf = (page: Page, track: string, index: number) =>
  list(page).getByRole('group', { name: track, exact: true }).getByRole('option').nth(index);
const panel = (page: Page) => page.getByRole('group', { name: /^(Selected clip|No clip)/ });
const field = (page: Page, name: 'Start' | 'Length') =>
  panel(page).getByRole('textbox', { name, exact: true });
const button = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true });

/** The time of a field that reads `m:ss.mmm`. */
async function seconds(input: Locator): Promise<number> {
  const [minutes, rest] = (await input.inputValue()).split(':');
  return Number(minutes) * 60 + Number(rest);
}

/** The clips and the panel, whichever editor draws them; `open` leaves the page ready. */
function sharedChecks(open: (page: Page, baseURL: string | undefined) => Promise<void>) {
  test.describe.configure({ timeout: 90_000 });
  test.beforeEach(async ({ page, baseURL }) => {
    await open(page, baseURL);
    await expect(clipOf(page, 'HiHat', 0)).toBeVisible();
  });

  test('is one Tab stop, whose arrows select the clips', async ({ page }) => {
    await expect(list(page).locator('[role="option"][tabindex="0"]')).toHaveCount(1);
    await expect(button(page, 'Move later')).toHaveAttribute('aria-disabled', 'true');

    await clipOf(page, 'Kick', 0).focus();
    await page.keyboard.press('ArrowRight');
    await expect(clipOf(page, 'Kick', 1)).toBeFocused();
    await expect(clipOf(page, 'Kick', 1)).toHaveAttribute('aria-selected', 'true');
    await expect(list(page).locator('[aria-selected="true"]')).toHaveCount(1);

    await page.keyboard.press('ArrowDown');
    await expect(clipOf(page, 'HiHat', 0)).toBeFocused();
    await expect(clipOf(page, 'HiHat', 0)).toHaveAccessibleName(/0:04\.000–0:16\.000/);
    await expect(field(page, 'Start')).toHaveValue('0:04.000');
    await expect(field(page, 'Length')).toHaveValue('0:12.000');

    // First and last of the track.
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('End');
    await expect(clipOf(page, 'Kick', 1)).toBeFocused();
    await page.keyboard.press('Home');
    await expect(clipOf(page, 'Kick', 0)).toBeFocused();
    await expect(list(page).locator('[role="option"][tabindex="0"]')).toHaveCount(1);
  });

  test('moves, trims and removes a clip from the keyboard, and Undo brings it back', async ({
    page,
  }) => {
    const total = await clips(page).count();
    const clip = clipOf(page, 'HiHat', 0);
    await clip.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(field(page, 'Start')).toHaveValue('0:04.000');

    await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(() => seconds(field(page, 'Start'))).toBeGreaterThan(4);
    await expect(field(page, 'Length')).toHaveValue('0:12.000');
    await expect(clip).toBeFocused();

    await page.keyboard.press('{');
    await expect.poll(() => seconds(field(page, 'Length'))).toBeLessThan(12);
    await expect(clip).toBeFocused();

    await page.keyboard.press('Delete');
    await expect(clips(page)).toHaveCount(total - 1);
    // The focus is on the clip that is now the nearest, not lost to the page.
    await expect(list(page).locator('[role="option"]:focus')).toHaveCount(1);

    await page.keyboard.press('ControlOrMeta+z');
    await expect(clips(page)).toHaveCount(total);
  });

  test('the timeline follows a clip that a held key moves, and back after Escape', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 900, height: 720 });
    await clipOf(page, 'Kick', 0).focus();
    await page.keyboard.press('End');
    const clip = clipOf(page, 'Kick', 1);
    await expect(clip).toBeFocused();
    /** How far the timeline is scrolled, and what of the clip is past its edges. */
    const place = () =>
      clip.evaluate((box) => {
        let view = box.parentElement!;
        while (!/auto|scroll/.test(getComputedStyle(view).overflowX)) view = view.parentElement!;
        const left = view.getBoundingClientRect().left + view.clientLeft;
        const { left: from, right: to } = box.getBoundingClientRect();
        const hidden = Math.max(0, left - from) + Math.max(0, to - left - view.clientWidth);
        return { scrolled: view.scrollLeft, hidden: Math.floor(hidden), at: from };
      });
    const before = await place();
    expect(before.hidden).toBe(0);

    await page.keyboard.down('Shift');
    await page.keyboard.down('Alt');
    let mostHidden = 0;
    for (let i = 0; i < 80; i++) {
      await page.keyboard.down('ArrowRight');
      mostHidden = Math.max(mostHidden, (await place()).hidden);
    }
    expect(mostHidden).toBe(0);
    const far = await place();
    expect(far.scrolled).toBeGreaterThan(before.scrolled + 300);

    await page.keyboard.up('Alt');
    await page.keyboard.up('Shift');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await place()).hidden).toBe(0);
    expect((await place()).scrolled).toBeLessThan(far.scrolled);
    await page.keyboard.up('ArrowRight');
    await expect(clip).toBeFocused();
  });

  test('Escape takes back what Alt and a key hold, with Alt still down', async ({ page }) => {
    const clip = clipOf(page, 'Kick', 0);
    await clip.focus();
    const widthOf = () => clip.evaluate((box) => Math.round(box.getBoundingClientRect().width));
    const name = await clip.getAttribute('aria-label');
    const width = await widthOf();
    await page.keyboard.down('Alt');
    await page.keyboard.down(']');
    await page.keyboard.down(']');
    await expect.poll(widthOf).toBe(width - 20);
    await page.keyboard.press('Escape');
    await expect.poll(widthOf).toBe(width);
    await page.keyboard.up(']');
    await page.keyboard.up('Alt');
    expect(await widthOf()).toBe(width);
    await expect(clip).toHaveAttribute('aria-label', name!);
    await expect(clip).toBeFocused();
  });

  test('a held key is taken back when the view is hidden under it', async ({ page }) => {
    const clip = clipOf(page, 'HiHat', 0);
    await clip.focus();
    const box = await clip.elementHandle();
    const listed = await list(page).elementHandle();
    const left = () => box!.evaluate((element) => (element as HTMLElement).style.left);
    const before = await left();
    await page.keyboard.down('Shift');
    for (let i = 0; i < 5; i++) await page.keyboard.down('ArrowRight');
    await expect.poll(left).not.toBe(before);
    const setDisplay = (display: string) =>
      listed!.evaluate((element, value) => {
        (element as HTMLElement).style.display = value;
      }, display);
    await setDisplay('none');
    // A browser may take the focus from the hidden clip at its next frame.
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    );
    await page.keyboard.up('ArrowRight');
    await page.keyboard.up('Shift');
    await setDisplay('');
    await expect.poll(left).toBe(before);
    await expect(clip).toHaveAccessibleName(/0:04\.000–0:16\.000/);
  });

  test('a typed time is handed over by a press on a button', async ({ page }) => {
    await clipOf(page, 'HiHat', 0).focus();
    await page.keyboard.press('ArrowLeft');
    await field(page, 'Start').fill('6');
    await button(page, 'Move later').click();
    // Six seconds, and the step.
    await expect.poll(() => seconds(field(page, 'Start'))).toBeGreaterThan(6);
    expect(await seconds(field(page, 'Start'))).toBeLessThan(6.1);
  });

  for (const way of ['its header', 'its trim handle', 'the app'] as const) {
    test(`a typed time goes to its own clip when another takes the focus: ${way}`, async ({
      page,
    }) => {
      await clipOf(page, 'HiHat', 0).focus();
      await page.keyboard.press('ArrowLeft');
      await field(page, 'Start').fill('5');
      const other = clipOf(page, 'Kick', 0);
      if (way === 'the app') await other.evaluate((clip) => (clip as HTMLElement).focus());
      else {
        await other.scrollIntoViewIfNeeded();
        const box = (await other.boundingBox())!;
        const handle = (await other.locator('[data-boundary-edge="right"]').boundingBox())!;
        await (way === 'its header'
          ? page.mouse.click(box.x + box.width / 2, box.y + 8)
          : page.mouse.click(handle.x + handle.width / 2, box.y + box.height * 0.7));
      }
      await expect(other).toHaveAttribute('aria-selected', 'true');
      await expect(clipOf(page, 'HiHat', 0)).toHaveAccessibleName(/0:05\.000–0:17\.000/);
      await expect(field(page, 'Start')).toHaveValue('0:00.000');
    });
  }

  test('Space on a clip plays and pauses, and changes no clip', async ({ page }) => {
    const total = await clips(page).count();
    const playPause = page.getByRole('button', { name: /^(Play|Pause)$/ }).first();
    await clipOf(page, 'HiHat', 0).focus();
    await page.keyboard.press('Space');
    await expect(playPause).toHaveAccessibleName('Pause');
    await page.keyboard.press('Space');
    await expect(playPause).toHaveAccessibleName('Play');
    await expect(clipOf(page, 'HiHat', 0)).toBeFocused();
    await expect(clips(page)).toHaveCount(total);
  });

  test('a click on a clip selects it, and the panel edits it with no drag', async ({ page }) => {
    const total = await clips(page).count();
    const box = (await clipOf(page, 'HiHat', 0).boundingBox())!;
    await page.mouse.click(box.x + box.width / 3, box.y + box.height * 0.7);
    await expect(clipOf(page, 'HiHat', 0)).toHaveAttribute('aria-selected', 'true');

    await button(page, 'Move later').click();
    await expect.poll(() => seconds(field(page, 'Start'))).toBeGreaterThan(4);
    await expect(button(page, 'Move later')).toBeFocused();

    await field(page, 'Start').fill('2');
    await page.keyboard.press('Enter');
    await expect(clipOf(page, 'HiHat', 0)).toHaveAccessibleName(/0:02\.000–0:14\.000/);
    await expect(field(page, 'Start')).toBeFocused();

    await button(page, 'Remove clip').click();
    await expect(clips(page)).toHaveCount(total - 1);
    await expect(button(page, 'Remove clip')).toBeFocused();
    await expect(button(page, 'Remove clip')).toHaveAttribute('aria-disabled', 'true');
  });

  test('text that is no time is said below its field, and moves no button', async ({ page }) => {
    await clipOf(page, 'HiHat', 0).focus();
    await page.keyboard.press('ArrowLeft');
    await field(page, 'Start').fill('soon');
    /** In the panel, read in one go: the click can scroll the page. */
    const placeOfRemove = () =>
      button(page, 'Remove clip').evaluate((element) => {
        const outer = element.closest('[role="group"]')!.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        return [box.x - outer.x, box.y - outer.y, outer.height].map(Math.round);
      });
    const before = await placeOfRemove();
    // Leaving the field gives the message; this step leaves the start as it is,
    // and with it the text that was typed over that start.
    await button(page, 'Trim end earlier').click();
    await expect.poll(() => seconds(field(page, 'Length'))).toBeLessThan(12);
    await expect(panel(page).getByRole('alert')).toHaveText('Not a time. Write it like 1:23.500');
    await expect(field(page, 'Start')).toHaveAttribute('aria-invalid', 'true');
    await expect(field(page, 'Start')).toHaveValue('soon');
    expect(await placeOfRemove()).toEqual(before);
  });

  test('the panel fits 320 px, and its controls are 24 px or more', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    const controls = panel(page).locator('button, input');
    await expect(controls).toHaveCount(9);
    const outer = (await panel(page).boundingBox())!;
    for (const control of await controls.all()) {
      const box = (await control.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(outer.x - 0.5);
      expect(box.x + box.width).toBeLessThanOrEqual(outer.x + outer.width + 0.5);
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
    }
    expect(outer.x + outer.width).toBeLessThanOrEqual(320);
  });

  test('forced colours keep the mark of the selected clip and the edges of the buttons', async ({
    page,
  }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await clipOf(page, 'HiHat', 0).focus();
    await page.keyboard.press('ArrowLeft');
    const mark = clipOf(page, 'HiHat', 0).locator('[data-selected-clip-mark], .selected-clip-mark');
    await expect(mark).toHaveCSS('border-top-width', '4px');
    await expect(mark).toHaveCSS('forced-color-adjust', 'none');
    await expect(button(page, 'Move later')).toHaveCSS('border-top-width', '1px');
    await expect(button(page, 'Move later')).toHaveCSS('border-top-style', 'solid');
  });
}

test.describe('The clip list in React', REACT, () => {
  sharedChecks(async (page, baseURL) => {
    await page.goto(`${baseURL}/examples/multi-clip`);
    await expect(page.locator('[data-waveform-state="ready"]')).toBeVisible({ timeout: 60_000 });
  });
});

test.describe('The clip list in <daw-editor>', WEBCOMPONENTS, () => {
  sharedChecks(async (page) => {
    await page.goto(`${DAWCORE_BASE}/multiclip.html`);
    await page.waitForFunction(() => {
      const editor = document.querySelector('daw-editor') as HTMLElement & {
        canPlay: boolean;
        arrangement: { sources: { getSnapshot(): { isLoading: boolean } } };
      };
      return editor.canPlay && !editor.arrangement.sources.getSnapshot().isLoading;
    });
  });
});
