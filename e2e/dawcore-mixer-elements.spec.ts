/**
 * dawcore: the track-control elements on the page (#485, #910, #808).
 *
 * `examples/dawcore-native/mixer.html` places a mixer of
 * `<daw-mute-button>`, `<daw-solo-button>`, `<daw-volume-slider>` and
 * `<daw-pan-slider>` BEFORE the editor in the markup, each linked by
 * `for="<daw-track id>"`. The editor's own strip is made of the same
 * elements. These run in Chromium what happy-dom cannot show: the upgrade
 * order of a real parse, a real drag, `moveBefore()`, `::part` through two
 * shadow roots, and focus delegation.
 *
 * Runs against the dawcore-native Vite example (see dawcore-spectrogram.spec.ts).
 */
import { test, expect, type Page } from '@playwright/test';

// Area tags (e2e/areas.ts), named here where the line would not fit.
const ACCESSIBILITY = { tag: '@accessibility' };

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const TRACK_COUNT = 3;

interface EditorProbe {
  canUndo: boolean;
  isPlaying: boolean;
  selectedTrackId: string | null;
  shadowRoot: ShadowRoot | null;
  engine: {
    getState(): { tracks: ReadonlyArray<{ name: string; volume: number; muted: boolean }> };
  } | null;
}

const mixer = (page: Page) => page.locator('section.mixer');
const strips = (page: Page) => page.locator('daw-editor daw-track-controls');

const played = (page: Page, trackName: string) =>
  page.evaluate((trackName) => {
    const editor = document.querySelector('daw-editor') as unknown as EditorProbe;
    return editor.engine?.getState().tracks.find((t) => t.name === trackName) ?? null;
  }, trackName);

const editorValue = <K extends keyof EditorProbe>(page: Page, key: K) =>
  page.evaluate(
    (key) => (document.querySelector('daw-editor') as unknown as EditorProbe)[key],
    key
  ) as Promise<EditorProbe[K]>;

test.describe('dawcore control elements on the page', { tag: '@webcomponents' }, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${BASE}/mixer.html`);
    // Every track in and its strip drawn; the page's tracks are no undo step.
    await page.waitForFunction(
      (count) => {
        const editor = document.querySelector('daw-editor') as unknown as EditorProbe | null;
        // Space plays from the first ready on (#1203): canPlay.
        return (
          (editor as unknown as { canPlay?: boolean } | null)?.canPlay === true &&
          !!editor?.engine &&
          editor.engine.getState().tracks.length === count &&
          (editor.shadowRoot?.querySelectorAll('daw-track-controls').length ?? 0) === count
        );
      },
      TRACK_COUNT,
      { timeout: 30000 }
    );
  });

  test('page controls are named by control and track', async ({ page }) => {
    // Placed before the editor and upgraded before its tracks existed: linked, no warning.
    for (const name of ['Kick', 'Claps', 'Bass']) {
      await expect(
        mixer(page).getByRole('button', { name: `Mute, ${name}`, exact: true })
      ).toBeEnabled();
      await expect(
        mixer(page).getByRole('button', { name: `Solo, ${name}`, exact: true })
      ).toBeEnabled();
      await expect(
        mixer(page).getByRole('slider', { name: `Volume, ${name}`, exact: true })
      ).toBeEnabled();
      await expect(
        mixer(page).getByRole('slider', { name: `Pan, ${name}`, exact: true })
      ).toBeEnabled();
    }
    // The page's and the strip's: two of each in the document.
    await expect(page.getByRole('button', { name: 'Mute, Kick', exact: true })).toHaveCount(2);
    // Mute's visible word stays "M"; its tooltip is the spoken name.
    const mute = mixer(page).getByRole('button', { name: 'Mute, Kick', exact: true });
    await expect(mute).toHaveText('M');
    await expect(mute).toHaveAttribute('title', 'Mute, Kick');
  });

  test('a page slider drag is one undo step', async ({ page }) => {
    const volume = mixer(page).getByRole('slider', { name: 'Volume, Claps', exact: true });
    const inStrip = strips(page).getByRole('slider', { name: 'Volume, Claps', exact: true });
    await expect(volume).toHaveValue('1');
    expect(await editorValue(page, 'canUndo')).toBe(false);

    let box: { x: number; y: number; width: number; height: number } | null = null;
    await expect(async () => {
      box = await volume.boundingBox();
      expect(box).toBeTruthy();
    }).toPass();
    const { x, y, width, height } = box!;
    const midY = y + height / 2;
    await page.mouse.move(x + width - 2, midY);
    await page.mouse.down();
    await page.mouse.move(x + width * 0.6, midY, { steps: 8 });
    await page.mouse.move(x + width * 0.3, midY, { steps: 8 });
    await page.mouse.up();

    await expect.poll(async () => (await played(page, 'Claps'))?.volume).toBeLessThan(0.5);
    // The strip's slider draws the same track.
    await expect.poll(async () => Number(await inStrip.inputValue())).toBeLessThan(0.5);

    // Focus off the slider: a focused range input keeps every key (#730).
    await page.locator('h1').click();
    await expect(volume).not.toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');

    await expect.poll(async () => (await played(page, 'Claps'))?.volume).toBe(1);
    await expect(volume).toHaveValue('1');
    await expect(inStrip).toHaveValue('1');
    expect(await editorValue(page, 'canUndo')).toBe(false);
  });

  test('a page mute shows aria-pressed and the strip follows', ACCESSIBILITY, async ({ page }) => {
    const mute = mixer(page).getByRole('button', { name: 'Mute, Kick', exact: true });
    const inStrip = strips(page).getByRole('button', { name: 'Mute, Kick', exact: true });
    await expect(mute).toHaveAttribute('aria-pressed', 'false');
    await mute.click();
    await expect(mute).toHaveAttribute('aria-pressed', 'true');
    await expect(inStrip).toHaveAttribute('aria-pressed', 'true');
    expect((await played(page, 'Kick'))?.muted).toBe(true);
    // The :state(pressed) of the host matches in a real browser.
    expect(
      await page.evaluate(() =>
        document
          .querySelector('section.mixer daw-mute-button[for="kick"]')!
          .matches(':state(pressed)')
      )
    ).toBe(true);
  });

  test('French strings reach the strip and an empty page element', async ({ page }) => {
    await page.locator('#french').click();
    const pageMute = mixer(page).getByRole('button', { name: 'Couper Kick', exact: true });
    await expect(pageMute).toHaveText('Mu');
    await expect(strips(page).getByRole('button', { name: 'Couper Kick', exact: true })).toHaveText(
      'Mu'
    );
    const pan = mixer(page).getByRole('slider', { name: 'Balance, Kick', exact: true });
    await expect(pan).toHaveAttribute('aria-valuetext', 'Centre');
    await expect(
      strips(page).getByRole('button', { name: 'Supprimer la piste Kick', exact: true })
    ).toHaveCount(1);
    await pan.press('ArrowLeft');
    await expect(pan).toHaveAttribute('aria-valuetext', 'Gauche 1');
    await expect(
      page.locator('section.mixer daw-pan-slider[for="kick"] [part="value"]')
    ).toHaveText('G1');

    await page.locator('#english').click();
    await expect(mixer(page).getByRole('button', { name: 'Mute, Kick', exact: true })).toHaveText(
      'M'
    );
  });

  test('moveBefore of a page slider keeps it working', async ({ page }) => {
    const moved = await page.evaluate(() => {
      const slider = document.querySelector('section.mixer daw-volume-slider[for="kick"]')!;
      const target = document.querySelector('section.mixer .channel:last-child')! as Element & {
        moveBefore?: (node: Node, child: Node | null) => void;
      };
      if (typeof target.moveBefore !== 'function') return false;
      target.moveBefore(slider, null);
      return slider.parentElement === target;
    });
    expect(moved).toBe(true);
    const volume = mixer(page).getByRole('slider', { name: 'Volume, Kick', exact: true });
    await volume.press('ArrowLeft');
    await volume.press('ArrowLeft');
    await expect.poll(async () => (await played(page, 'Kick'))?.volume).toBe(0.98);
    // The gesture stayed attached across the move: each key press is its own step.
    await page.locator('h1').click();
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await played(page, 'Kick'))?.volume).toBe(0.99);
  });

  test("after the strip's remove and an Undo, the page's controls of that track work again", async ({
    page,
  }) => {
    const volume = mixer(page).getByRole('slider', { name: 'Volume, Bass', exact: true });
    await expect(volume).toBeEnabled();
    await strips(page).getByRole('button', { name: 'Remove track Bass', exact: true }).click();
    await expect(mixer(page).locator('daw-volume-slider[for="bass"] input')).toBeDisabled();
    // The track comes back with no <daw-track> element; the page control follows it.
    await page.locator('h1').click();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(volume).toBeEnabled();
    expect(await page.evaluate(() => document.getElementById('bass'))).toBeNull();
    await volume.press('ArrowLeft');
    await expect.poll(async () => (await played(page, 'Bass'))?.volume).toBe(0.99);
  });

  test('a page control does not change the selected track', async ({ page }) => {
    await mixer(page).getByRole('button', { name: 'Solo, Bass', exact: true }).click();
    await mixer(page).getByRole('slider', { name: 'Pan, Claps', exact: true }).press('ArrowRight');
    expect(await editorValue(page, 'selectedTrackId')).toBeNull();
    // The strip does select.
    await strips(page).getByRole('slider', { name: 'Pan, Claps', exact: true }).focus();
    await expect.poll(() => editorValue(page, 'selectedTrackId')).not.toBeNull();
  });

  test("daw-editor::part(track-controls-volume-label) styles the strip's label", async ({
    page,
  }) => {
    await page.addStyleTag({
      content: 'daw-editor::part(track-controls-volume-label) { color: rgb(255, 0, 0); }',
    });
    const label = page
      .locator('daw-editor daw-track-controls daw-volume-slider [part="label"]')
      .first();
    await expect(label).toHaveCSS('color', 'rgb(255, 0, 0)');
    // The page's own slider is not inside the editor: untouched.
    const own = page.locator('section.mixer daw-volume-slider [part="label"]').first();
    await expect(own).not.toHaveCSS('color', 'rgb(255, 0, 0)');
  });

  test(
    "a click on a slider's word focuses its input, and Space then does not play",
    ACCESSIBILITY,
    async ({ page }) => {
      // Positive control: Space plays with focus on the page.
      await page.locator('h1').click();
      await page.keyboard.press('Space');
      await expect.poll(() => editorValue(page, 'isPlaying'), { timeout: 10000 }).toBe(true);
      await page.keyboard.press('Space');
      await expect.poll(() => editorValue(page, 'isPlaying')).toBe(false);

      await page.locator('section.mixer daw-volume-slider[for="bass"] [part="label"]').click();
      const volume = mixer(page).getByRole('slider', { name: 'Volume, Bass', exact: true });
      await expect(volume).toBeFocused();
      await page.keyboard.press('Space');
      await page.waitForTimeout(800);
      expect(await editorValue(page, 'isPlaying')).toBe(false);
    }
  );

  test('element.focus() focuses the inner control', { tag: '@accessibility' }, async ({ page }) => {
    await page.evaluate(() =>
      (document.querySelector('section.mixer daw-pan-slider[for="claps"]') as HTMLElement).focus()
    );
    await expect(
      mixer(page).getByRole('slider', { name: 'Pan, Claps', exact: true })
    ).toBeFocused();
    await page.evaluate(() =>
      (document.querySelector('section.mixer daw-solo-button[for="kick"]') as HTMLElement).focus()
    );
    await expect(
      mixer(page).getByRole('button', { name: 'Solo, Kick', exact: true })
    ).toBeFocused();
  });
});
