/**
 * #1111: the pointer targets of a track's controls are 24 × 24 CSS px or more
 * in both editors (WCAG 2.5.8; core's `MIN_TARGET_SIZE`). They were 12 × 14 to
 * 16 × 20 (remove, the reorder buttons), 18 and 22 px high (Mute, Solo) and
 * 5 and 20 px high (the sliders).
 *
 * The size is measured three ways, since axe passes a small target with free
 * space around it and does not see a target cut by its panel: the control's
 * box; what a press hits (`elementFromPoint`, through shadow roots) over the
 * 24 px square at its centre; and the part of the box its panel shows. Two
 * targets that both own their square do not overlap there.
 *
 * Not covered: the clip header (22 px in React, 20 px in dawcore) and the trim
 * and annotation edge handles, which are still smaller.
 */
import { test, expect, type Page } from '@playwright/test';

const TAGS = { tag: ['@react', '@accessibility'] };
const WEBCOMPONENTS_TAGS = { tag: ['@webcomponents', '@accessibility'] };
const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/** WCAG 2.5.8. Written out: a change of core's constant must fail here. */
const MIN_SIZE = 24;

interface Target {
  name: string;
  width: number;
  height: number;
  /** Points of the 24 px square at the centre that another element takes. */
  missed: number;
  /** Pixels of the box cut off by an ancestor that clips. */
  cut: number;
}

/** Every track control drawn on the page, as measured in it. */
async function measureTargets(page: Page): Promise<Target[]> {
  return page.evaluate((size) => {
    const NAMES =
      /^(Mute|Solo|Volume|Pan), |^(Remove track|Move track up|Move track down|Drag to reorder track|Track menu)\b/;
    const everything = (root: Document | ShadowRoot): Element[] =>
      [...root.querySelectorAll('*')].flatMap((el) =>
        el.shadowRoot ? [el, ...everything(el.shadowRoot)] : [el]
      );
    const deepest = (x: number, y: number) => {
      let el = document.elementFromPoint(x, y);
      while (el?.shadowRoot) {
        const inner = el.shadowRoot.elementFromPoint(x, y);
        if (!inner || inner === el) break;
        el = inner;
      }
      return el;
    };
    const parentOf = (node: Node): Node | null =>
      (node as Element).assignedSlot ?? node.parentNode ?? (node as ShadowRoot).host ?? null;
    const within = (node: Node | null, target: Element) => {
      for (let at = node; at; at = parentOf(at)) if (at === target) return true;
      return false;
    };
    const cutBy = (target: Element) => {
      const box = target.getBoundingClientRect();
      let cut = 0;
      for (let at = parentOf(target); at; at = parentOf(at)) {
        if (!(at instanceof Element) || getComputedStyle(at).overflowY !== 'hidden') continue;
        const clip = at.getBoundingClientRect();
        cut = Math.max(cut, box.bottom - clip.bottom, clip.top - box.top);
      }
      return cut;
    };
    // One pixel inside the square, where a fractional edge does not decide;
    // the corners are left out, where a rounded border is not hit.
    const edge = size / 2 - 1;
    const offsets = [-edge, -edge / 2, 0, edge / 2, edge];
    return everything(document)
      .filter(
        (el) =>
          /^(BUTTON|INPUT)$/.test(el.tagName) &&
          NAMES.test(el.getAttribute('aria-label') ?? '') &&
          el.getClientRects().length > 0
      )
      .map((el) => {
        // Only the window is scrolled: scrollIntoView() also scrolls a panel
        // with hidden overflow, which would uncut the control it cuts.
        const at = el.getBoundingClientRect();
        window.scrollBy(0, at.y + at.height / 2 - window.innerHeight / 2);
        const box = el.getBoundingClientRect();
        const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
        let missed = 0;
        for (const dx of offsets) {
          for (const dy of offsets) {
            if (Math.abs(dx) === edge && Math.abs(dy) === edge) continue;
            if (!within(deepest(x + dx, y + dy), el)) missed++;
          }
        }
        return {
          name: el.getAttribute('aria-label') ?? '',
          width: box.width,
          height: box.height,
          missed,
          cut: cutBy(el),
        };
      });
  }, MIN_SIZE);
}

/** Fails with every target that is too small, covered or cut, by its name. */
async function expectTargetSizes(page: Page, kinds: readonly string[]) {
  await expect(async () => {
    const targets = await measureTargets(page);
    for (const kind of kinds) {
      expect(
        targets.some(({ name }) => name.startsWith(kind)),
        `a control named "${kind}…" is on the page`
      ).toBe(true);
    }
    expect(
      targets.filter(
        ({ width, height, missed, cut }) =>
          width < MIN_SIZE - 0.01 || height < MIN_SIZE - 0.01 || missed > 0 || cut > 0.5
      )
    ).toEqual([]);
  }).toPass({ timeout: 15_000 });
}

/**
 * The names of React's default panels that their header cuts. The header is
 * the one row of the panel that shrinks: rows that do not fit squeeze the
 * name before they cut a control.
 */
async function cutNames(page: Page): Promise<string[]> {
  return page.locator('[data-track-controls] header').evaluateAll((headers) =>
    headers.flatMap((header) => {
      const text = document.createRange();
      text.selectNodeContents(header.firstElementChild ?? header);
      const [name, box] = [text.getBoundingClientRect(), header.getBoundingClientRect()];
      const whole = name.height > 0 && name.top >= box.top - 0.5 && name.bottom <= box.bottom + 0.5;
      return whole ? [] : [`${text.toString()}: ${name.height} px in a ${box.height} px header`];
    })
  );
}

const MIX = ['Mute, ', 'Solo, ', 'Volume, ', 'Pan, '];
const RAIL = ['Move track up', 'Drag to reorder track', 'Move track down'];

test.describe("Pointer target sizes of React's track controls", TAGS, () => {
  const PAGES: readonly (readonly [route: string, kinds: readonly string[]])[] = [
    ['stem-tracks', [...MIX, ...RAIL]],
    // Its panels have an FX button of the page's in the place of the pan slider.
    ['effects', ['Remove track', 'Mute, ', 'Solo, ', 'Volume, ']],
    ['mir-spectrogram', [...MIX, 'Remove track', 'Track menu']],
    ['mobile-multi-clip', MIX],
    ['wam-effects', MIX],
  ];
  for (const [route, kinds] of PAGES) {
    test(`/examples/${route}`, async ({ page, baseURL }) => {
      if (route.startsWith('mobile-')) await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${baseURL}/examples/${route}`);
      await expect(page.locator('[data-waveform-state="ready"]').first()).toBeVisible({
        timeout: 60_000,
      });
      await expectTargetSizes(page, kinds);
      await expect(page.locator('[data-track-controls] header').first()).toBeVisible();
      expect(await cutNames(page)).toEqual([]);
    });
  }
});

test.describe("Pointer target sizes of dawcore's track controls", WEBCOMPONENTS_TAGS, () => {
  const PAGES: readonly (readonly [file: string, kinds: readonly string[]])[] = [
    ['multiclip.html', [...MIX, ...RAIL, 'Remove track']],
    ['controls-slot.html', [...MIX, ...RAIL, 'Remove track']],
    ['mixer.html', MIX],
    // 80 px rows: the strip has no room for the pan slider.
    ['analyser.html', ['Mute, ', 'Solo, ', 'Volume, ', 'Remove track']],
  ];
  for (const [file, kinds] of PAGES) {
    test(file, async ({ page }) => {
      await page.goto(`${DAWCORE_BASE}/${file}`);
      await expect(page.getByRole('button', { name: /^Mute, / }).first()).toBeVisible({
        timeout: 30_000,
      });
      await expectTargetSizes(page, kinds);
    });
  }

  test('a row too short for a slider hides it instead of cutting it', async ({ page }) => {
    await page.goto(`${DAWCORE_BASE}/basic.html`);
    // By name: Synth is stereo, its row is twice as high and keeps its sliders.
    const volume = page.getByRole('slider', { name: 'Volume, Kick', exact: true });
    const pan = page.getByRole('slider', { name: 'Pan, Kick', exact: true });
    await expect(pan).toBeVisible({ timeout: 30_000 });
    // Four rows of 24 px and the row's 1 px line, then three.
    const HEIGHTS: readonly (readonly [waveHeight: number, volume: boolean, pan: boolean])[] = [
      [97, true, true],
      [96, true, false],
      [73, true, false],
      [72, false, false],
    ];
    for (const [waveHeight, volumeShown, panShown] of HEIGHTS) {
      await test.step(`${waveHeight} px`, async () => {
        await page.locator('daw-editor').evaluate((el, height) => {
          el.setAttribute('wave-height', String(height));
        }, waveHeight);
        await expect(volume).toBeVisible({ visible: volumeShown });
        await expect(pan).toBeVisible({ visible: panShown });
        await expectTargetSizes(page, ['Mute, ', 'Solo, ', 'Remove track']);
      });
    }
  });
});
