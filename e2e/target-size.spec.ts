/**
 * #1111: the pointer targets of a track's controls are 24 × 24 CSS px or more
 * in both editors (WCAG 2.5.8; core's `MIN_TARGET_SIZE`). They were 12 × 12 to
 * 28 × 18 (remove, the grip, the move buttons), 18 and 22 px high (Mute, Solo)
 * and 5 and 20 px high (the sliders). #1291: a row with no room for a slider
 * leaves it out, in both editors by core's `trackSliderMinHeights`, and the
 * name is whole in every row that has a 24 px line for it and the buttons.
 *
 * The size is measured three ways, since axe passes a small target with free
 * space around it and does not see a target cut by its panel: the control's
 * box; what a press hits (`elementFromPoint`, through shadow roots) over the
 * 24 px square at its centre; and the part of the box its panel shows. Two
 * targets that both own their square do not overlap there.
 *
 * The clip header, which moves the clip, is as high, and a row with headers is
 * that much higher, its controls too. So are an annotation box's edge
 * handles, in a box with room for them (core's `annotationHandleWidth`). A
 * clip's trim handles are 8 px for a mouse: the panel's buttons do the same
 * (`clip-list.spec.ts` measures them), which 2.5.8 accepts.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';

const TAGS = { tag: ['@react', '@accessibility'] };
const WEBCOMPONENTS_TAGS = { tag: ['@webcomponents', '@accessibility'] };
/**
 * Which sliders a track of each height (px) shows, the same in both editors:
 * four rows of 24 px and 2 px for lines, then three.
 */
const SLIDER_LIMITS: readonly (readonly [height: number, volume: boolean, pan: boolean])[] = [
  [98, true, true],
  [97, true, false],
  [74, true, false],
  [73, false, false],
];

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
        if (!(at instanceof Element)) continue;
        const { overflowX, overflowY } = getComputedStyle(at);
        const clip = at.getBoundingClientRect();
        if (overflowY === 'hidden') {
          cut = Math.max(cut, box.bottom - clip.bottom, clip.top - box.top);
        }
        if (overflowX === 'hidden') {
          cut = Math.max(cut, box.right - clip.right, clip.left - box.left);
        }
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
 * the one row of the panel that shrinks: a row too many in it squeezes the
 * name before it cuts a control.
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

/**
 * Presses the middle of `button`, in a row that has just become `height` px high
 * while a slider that no longer fits has the focus. The press moves the focus,
 * so the slider goes between the press and the release.
 */
async function expectPressLands(page: Page, button: Locator, height: number) {
  // Let the controls measure the new height.
  await page.waitForTimeout(200);
  // page.mouse does not scroll.
  await button.scrollIntoViewIfNeeded();
  const box = (await button.boundingBox())!;
  const pressed = await button.getAttribute('aria-pressed');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(100);
  await page.mouse.up();
  await expect(button, `in a row of ${height} px`).toHaveAttribute(
    'aria-pressed',
    pressed === 'true' ? 'false' : 'true'
  );
}

/**
 * Drags `slider` while `shrink` makes its row too low for it. WebKit gives a
 * pressed range input no focus, so the drag alone has to keep it.
 */
async function expectDragKeeps(page: Page, slider: Locator, shrink: () => Promise<unknown>) {
  const box = (await slider.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 10, y);
  const before = await slider.inputValue();
  await shrink();
  // WebKit ends `:active` about 200 ms after the page moved under the pointer.
  await page.waitForTimeout(500);
  await expect(slider).toBeVisible();
  await page.mouse.move(box.x + box.width / 4, y);
  expect(await slider.inputValue()).not.toBe(before);
  // Released outside the controls. The focus the press gave keeps it, if any.
  await page.mouse.move(box.x + 600, y);
  await page.mouse.up();
  await page.evaluate(() => {
    let focused = document.activeElement;
    while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
    (focused as HTMLElement | null)?.blur();
  });
  await expect(slider).toBeHidden();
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

  /** The page with every panel in a slot of `height`, at the page's `line-height`. */
  const setSlots = (page: Page, height: string, lineHeight: string, width = '100%') =>
    page.evaluate(
      ([h, lh, w]) => {
        const style = document.querySelector('#slots') ?? document.createElement('style');
        style.id = 'slots';
        style.textContent = `[data-track-controls] {
          height: ${h} !important; line-height: ${lh};
        }
        :has(> [data-track-controls]) { width: ${w}; }`;
        document.head.append(style);
      },
      [height, lineHeight, width] as const
    );
  const openStems = async (page: Page, baseURL: string | undefined) => {
    await page.goto(`${baseURL}/examples/stem-tracks`);
    await expect(page.locator('[data-waveform-state="ready"]').first()).toBeVisible({
      timeout: 60_000,
    });
    const panel = page.locator('[data-track-controls]').first();
    return {
      panel,
      volume: panel.getByRole('slider', { name: /^Volume, / }),
      pan: panel.getByRole('slider', { name: /^Pan, / }),
    };
  };

  test('a row of the default height has room for everything, on any line-height', async ({
    page,
    baseURL,
  }) => {
    // The page gives no waveHeight: its rows have two channels of the default.
    await page.goto(`${baseURL}/examples/stereo`);
    await expect(page.locator('[data-waveform-state="ready"]').first()).toBeVisible({
      timeout: 60_000,
    });
    const row = await page.locator('[data-track-controls]').first().boundingBox();
    expect(row?.height).toBe(200);
    for (const lineHeight of ['normal', '1.5', '1.65', '2']) {
      await test.step(`line-height ${lineHeight}`, async () => {
        // One channel: the row of a mono track.
        await setSlots(page, '100px', lineHeight);
        await expectTargetSizes(page, MIX);
        // As high as its slider, not as a line of the page's.
        const rows = page.locator('[data-track-controls] label');
        const heights = await rows.evaluateAll((all) =>
          all.map((row) => row.getBoundingClientRect().height)
        );
        expect(new Set(heights)).toEqual(new Set([24]));
        expect(await cutNames(page)).toEqual([]);
      });
    }
  });

  test('a row too short for a slider leaves it out, and cuts no name', async ({
    page,
    baseURL,
  }) => {
    const { volume, pan } = await openStems(page, baseURL);
    const heights = [...SLIDER_LIMITS, [90, true, false], [80, true, false]] as const;
    for (const lineHeight of ['normal', '1.5', '1.65']) {
      for (const [height, volumeShown, panShown] of heights) {
        await test.step(`${height} px, line-height ${lineHeight}`, async () => {
          await setSlots(page, `${height}px`, lineHeight);
          await expect(volume).toBeVisible({ visible: volumeShown });
          await expect(pan).toBeVisible({ visible: panShown });
          await expectTargetSizes(page, ['Mute, ', 'Solo, ', ...RAIL]);
          expect(await cutNames(page)).toEqual([]);
        });
      }
    }
  });

  test('the default panel is the same on a page with no border-box rule', async ({
    page,
    baseURL,
  }) => {
    // Its panels have every part: the track menu and the remove button too.
    await page.goto(`${baseURL}/examples/mir-spectrogram`);
    await expect(page.locator('[data-waveform-state="ready"]').first()).toBeVisible({
      timeout: 60_000,
    });
    const boxes = () =>
      page
        .locator('[data-track-controls]')
        .first()
        .evaluate((slot) =>
          [slot, ...slot.querySelectorAll('*')].map((el) => {
            const { x, y, width, height } = el.getBoundingClientRect();
            return `${el.tagName} ${[x, y, width, height].map((n) => n.toFixed(1)).join(' ')}`;
          })
        );
    const before = await boxes();
    expect(before.length).toBeGreaterThan(12);
    // No specificity: it replaces the site's own rule and nothing of the panel's.
    await page.addStyleTag({
      content:
        ':where([data-track-controls], [data-track-controls] *) { box-sizing: content-box; }',
    });
    expect(await boxes()).toEqual(before);
  });

  test('the row of Mute and Solo is 24 px high, on one line, clear of the reorder rail', async ({
    page,
    baseURL,
  }) => {
    const { panel } = await openStems(page, baseURL);
    for (const width of ['200px', '130px', '118px']) {
      await test.step(width, async () => {
        await setSlots(page, '100px', 'normal', width);
        await expect(async () => {
          const measured = await panel.evaluate((el) => {
            const box = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
            const frame = el.querySelector('header')!.parentElement!;
            const group = el.querySelector('button[aria-pressed]')!.parentElement!;
            const content = frame.getBoundingClientRect().right;
            return {
              group: group.getBoundingClientRect().height,
              // From the panel's content box to the rail at its right edge.
              free:
                box('[data-track-reorder-grip]').left -
                (content - parseFloat(getComputedStyle(frame).paddingRight)),
              railAtEdge: content - box('[data-track-reorder-grip]').right,
            };
          });
          expect(measured.group).toBe(24);
          expect(measured.free).toBeGreaterThanOrEqual(0);
          expect(measured.railAtEdge).toBe(0);
        }).toPass({ timeout: 5_000 });
        await expectTargetSizes(page, [...MIX, ...RAIL]);
      });
    }
  });

  test('a press on Mute lands after a focused slider stopped fitting', async ({
    page,
    baseURL,
  }) => {
    const { volume, pan, panel } = await openStems(page, baseURL);
    const mute = panel.getByRole('button', { name: /^Mute, / });
    for (const [slider, height] of [
      [pan, 80],
      [volume, 60],
    ] as const) {
      await setSlots(page, '100px', 'normal');
      await expect(slider).toBeVisible();
      await slider.focus();
      await setSlots(page, `${height}px`, 'normal');
      await expectPressLands(page, mute, height);
      await expect(slider).toHaveCount(0);
      expect(await cutNames(page)).toEqual([]);
    }
  });

  // The row with the name gives its 2 px first, so that Pan, the last row, ends
  // above the 2 px line of the selected track's mark. At 98 px it has none left.
  test("the pan slider ends above the selected track's line from 99 px", async ({
    page,
    baseURL,
  }) => {
    const { pan, volume, panel } = await openStems(page, baseURL);
    for (const [height, top] of [
      [98, 73],
      [99, 73],
      [100, 74],
      [101, 75],
      [130, 75],
    ]) {
      await setSlots(page, `${height}px`, 'normal');
      await expect(pan).toBeVisible();
      const [slot, box] = [(await panel.boundingBox())!, (await pan.boundingBox())!];
      expect([slot.height, box.y - slot.y, box.height], `${height} px`).toEqual([height, top, 24]);
    }
    // Only the pan slider gets the room: nothing moves where another row is last.
    for (const [height, top] of [
      [74, 49],
      [75, 50],
      [76, 51],
      [97, 51],
    ]) {
      await setSlots(page, `${height}px`, 'normal');
      await expect(pan).toHaveCount(0);
      const [slot, box] = [(await panel.boundingBox())!, (await volume.boundingBox())!];
      expect([slot.height, box.y - slot.y], `${height} px, volume`).toEqual([height, top]);
    }
  });

  test.describe("an app's own control below the sliders", () => {
    test.use({ hasTouch: true });
    for (const press of ['mouse', 'tap'] as const) {
      test(`a press on it lands too, by ${press}`, async ({ page, baseURL }) => {
        await openStems(page, baseURL);
        // The last one: the slots grow here, not the rows, so the next covers the others.
        const panel = page.locator('[data-track-controls]').last();
        const pan = panel.getByRole('slider', { name: /^Pan, / });
        // The panel measures its last row, the app's: a button put there is a child.
        await panel.evaluate((slot) => {
          const own = document.createElement('button');
          own.textContent = 'Own';
          own.style.cssText = 'height: 24px; flex: none';
          own.setAttribute('aria-pressed', 'false');
          own.addEventListener('click', () => own.setAttribute('aria-pressed', 'true'));
          slot.querySelector('header')!.parentElement!.lastElementChild!.append(own);
        });
        await setSlots(page, '126px', 'normal');
        await expect(pan).toBeVisible();
        await pan.focus();
        await setSlots(page, '115px', 'normal');
        const own = panel.getByRole('button', { name: 'Own', exact: true });
        if (press === 'mouse') {
          await expectPressLands(page, own, 115);
        } else {
          // A tap takes the focus after its release, just before the click.
          await page.waitForTimeout(200);
          await own.tap();
          await expect(own).toHaveAttribute('aria-pressed', 'true');
        }
        await expect(pan).toHaveCount(0);
      });
    }
  });

  test('a slider being dragged stays when its row gets too short', async ({ page, baseURL }) => {
    const { volume, pan } = await openStems(page, baseURL);
    for (const [slider, height] of [
      [pan, 80],
      [volume, 60],
    ] as const) {
      await setSlots(page, '100px', 'normal');
      await expect(slider).toBeVisible();
      await expectDragKeeps(page, slider, () => setSlots(page, `${height}px`, 'normal'));
    }
  });

  test('a slider that has the focus keeps it when its row gets too short', async ({
    page,
    baseURL,
  }) => {
    const { volume, pan } = await openStems(page, baseURL);
    await setSlots(page, '100px', 'normal');
    await pan.focus();
    await setSlots(page, '80px', 'normal');
    // Let the panel measure its new height.
    await page.waitForTimeout(200);
    await expect(pan).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(volume).toBeFocused();
    await expect(pan).toHaveCount(0);
    await setSlots(page, '60px', 'normal');
    await page.waitForTimeout(200);
    await expect(volume).toBeFocused();
  });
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
    for (const [waveHeight, volumeShown, panShown] of SLIDER_LIMITS) {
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

  test('a row of the default height has room for everything', async ({ page }) => {
    await page.goto(`${DAWCORE_BASE}/basic.html`);
    const pan = page.getByRole('slider', { name: 'Pan, Kick', exact: true });
    await expect(pan).toBeVisible({ timeout: 30_000 });
    await page.locator('daw-editor').evaluate((el) => {
      el.removeAttribute('wave-height');
      el.removeAttribute('clip-headers');
    });
    const kick = page.locator('daw-editor .controls-row').first();
    await expect.poll(async () => (await kick.boundingBox())?.height).toBe(100);
    await expect(pan).toBeVisible();
    await expectTargetSizes(page, [...MIX, 'Remove track']);
  });

  test('a press on Mute lands after a focused slider stopped fitting', async ({ page }) => {
    await page.goto(`${DAWCORE_BASE}/basic.html`);
    const mute = page.getByRole('button', { name: 'Mute, Kick', exact: true });
    const editor = page.locator('daw-editor');
    await expect(mute).toBeVisible({ timeout: 30_000 });
    await editor.evaluate((el) => el.removeAttribute('clip-headers'));
    for (const [name, height] of [
      ['Pan, Kick', 80],
      ['Volume, Kick', 60],
    ] as const) {
      await editor.evaluate((el) => el.setAttribute('wave-height', '100'));
      const slider = page.getByRole('slider', { name, exact: true });
      await expect(slider).toBeVisible();
      await slider.focus();
      await editor.evaluate((el, h) => el.setAttribute('wave-height', String(h)), height);
      await expectPressLands(page, mute, height);
      await expect(slider).toBeHidden();
    }
  });

  test('a slider being dragged stays when its row gets too short', async ({ page }) => {
    await page.goto(`${DAWCORE_BASE}/basic.html`);
    const editor = page.locator('daw-editor');
    await editor.evaluate((el) => el.removeAttribute('clip-headers'));
    for (const [name, height] of [
      ['Pan, Kick', 80],
      ['Volume, Kick', 60],
    ] as const) {
      await editor.evaluate((el) => el.setAttribute('wave-height', '100'));
      const slider = page.getByRole('slider', { name, exact: true });
      await expect(slider).toBeVisible({ timeout: 30_000 });
      await expectDragKeeps(page, slider, () =>
        editor.evaluate((el, h) => el.setAttribute('wave-height', String(h)), height)
      );
    }
  });

  test('a slider that has the focus keeps it when its row gets too short', async ({ page }) => {
    await page.goto(`${DAWCORE_BASE}/basic.html`);
    const volume = page.getByRole('slider', { name: 'Volume, Kick', exact: true });
    const pan = page.getByRole('slider', { name: 'Pan, Kick', exact: true });
    await expect(pan).toBeVisible({ timeout: 30_000 });
    await page.locator('daw-editor').evaluate((el) => {
      el.removeAttribute('clip-headers');
      el.setAttribute('wave-height', '100');
    });
    await pan.focus();
    await page.locator('daw-editor').evaluate((el) => el.setAttribute('wave-height', '80'));
    await expect
      .poll(async () => (await page.locator('.controls-row').first().boundingBox())?.height)
      .toBe(80);
    await expect(pan).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(volume).toBeFocused();
    await expect(pan).toBeHidden();
    await page.locator('daw-editor').evaluate((el) => el.setAttribute('wave-height', '60'));
    await page.waitForTimeout(200);
    await expect(volume).toBeFocused();
  });

  test('a line drawn thicker than 1 px, as a browser zoomed out draws it, hides no slider', async ({
    page,
  }) => {
    await page.goto(`${DAWCORE_BASE}/basic.html`);
    const pan = page.getByRole('slider', { name: 'Pan, Kick', exact: true });
    await expect(pan).toBeVisible({ timeout: 30_000 });
    const editor = page.locator('daw-editor');
    await editor.evaluate((el) => {
      el.removeAttribute('clip-headers');
      el.setAttribute('wave-height', '98');
    });
    const border = (width: string) =>
      page.evaluate((w) => {
        const style = document.createElement('style');
        style.textContent = `daw-editor::part(controls-row) { border-bottom-width: ${w}; }`;
        document.head.append(style);
      }, width);
    // At a zoom of 50 % a border is at least one device pixel: 2 CSS px.
    await border('2px');
    await expect(pan).toBeVisible();
    // A page's own thicker line takes its room from the strip.
    await border('4px');
    await expect(pan).toBeHidden();
  });

  test('the glyphs of the remove button and the grip line up with the rows below', async ({
    page,
  }) => {
    await page.goto(`${DAWCORE_BASE}/multiclip.html`);
    const strip = page.locator('daw-track-controls').first();
    await expect(strip).toBeVisible({ timeout: 30_000 });
    const gaps = await strip.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const of = (name: string) => el.shadowRoot!.querySelector(name)!.getBoundingClientRect();
      return {
        grip: of('daw-track-grip').left - box.left,
        remove: box.right - of('daw-remove-track-button').right,
      };
    });
    // The strip's padding, 12 px at its start (room for the selected track's
    // bar, 6 px at most) and 8 at its end, less the 6 px the targets reach into it.
    expect(gaps).toEqual({ grip: 6, remove: 2 });
  });
});

interface HeaderRow {
  row: number;
  controls: number;
  /** From the row's top to its controls' top. */
  offset: number;
  header: number;
  /** From the header's bottom to the top of the clip's drawing. */
  gap: number;
  /** The drawings of the clip's channels, from the first's top to the last's bottom. */
  drawn: number;
  /** Pixels of the name outside the header. */
  nameCut: number;
}

/** Each row with a clip header on the page: its heights, in order. */
function measureHeaders(page: Page, selectors: Record<string, string>): Promise<HeaderRow[]> {
  return page.evaluate((css) => {
    const everything = (root: Document | ShadowRoot): Element[] =>
      [...root.querySelectorAll('*')].flatMap((el) =>
        el.shadowRoot ? [el, ...everything(el.shadowRoot)] : [el]
      );
    const all = everything(document);
    const controls = all.filter((el) => el.matches(css.controls));
    return all
      .filter((el) => el.matches(css.row))
      .flatMap((row, i) => {
        const clip = row.querySelector(css.clip);
        const name = clip?.querySelector(css.name);
        if (!clip || !name) return [];
        const header = name.parentElement!.getBoundingClientRect();
        const text = name.getBoundingClientRect();
        const channels = [...clip.querySelectorAll(css.channel)].map((el) =>
          el.getBoundingClientRect()
        );
        const top = Math.min(...channels.map((box) => box.top));
        return [
          {
            row: row.getBoundingClientRect().height,
            controls: controls[i].getBoundingClientRect().height,
            offset: controls[i].getBoundingClientRect().top - row.getBoundingClientRect().top,
            header: header.height,
            gap: top - header.bottom,
            drawn: Math.max(...channels.map((box) => box.bottom)) - top,
            nameCut: Math.max(0, header.top - text.top, text.bottom - header.bottom),
          },
        ];
      });
  }, selectors);
}

async function expectHeaderRows(page: Page, selectors: Record<string, string>) {
  await expect(async () => {
    const rows = await measureHeaders(page, selectors);
    expect(rows.length).toBeGreaterThan(1);
    for (const { row, controls, offset, header, gap, drawn, nameCut } of rows) {
      expect(header).toBeCloseTo(MIN_SIZE, 1);
      expect(gap).toBeCloseTo(0, 1);
      expect(row - header).toBeCloseTo(drawn, 1);
      expect(controls).toBeCloseTo(row, 1);
      expect(offset).toBeCloseTo(0, 1);
      expect(nameCut).toBe(0);
    }
  }).toPass({ timeout: 20_000 });
}

test.describe('The clip header is a 24 px target, and its row is that much higher', () => {
  const REACT = {
    row: '[data-track-row]',
    controls: '[data-track-controls]',
    clip: '[data-clip-container]',
    name: '[title]',
    channel: 'canvas',
  };
  const DAWCORE = {
    row: '.track-row',
    controls: '.controls-row',
    clip: '.clip-container',
    name: '.clip-header span',
    channel: 'daw-waveform',
  };

  // Audio, MIDI, and a spectrogram beside a stereo track.
  for (const route of ['multi-clip', 'midi-split', 'mir-spectrogram']) {
    test(`/examples/${route}`, TAGS, async ({ page, baseURL }) => {
      await page.goto(`${baseURL}/examples/${route}`);
      await expect(page.locator('[data-waveform-state="ready"]').first()).toBeVisible({
        timeout: 60_000,
      });
      await expectHeaderRows(page, REACT);
      // A page with no box-sizing rule of its own.
      await page.addStyleTag({ content: '* { box-sizing: content-box; }' });
      await expectHeaderRows(page, REACT);
    });
  }

  test('multiclip.html', WEBCOMPONENTS_TAGS, async ({ page }) => {
    await page.goto(`${DAWCORE_BASE}/multiclip.html`);
    await expect(page.locator('daw-editor .clip-header').first()).toBeVisible({ timeout: 30_000 });
    await expectHeaderRows(page, DAWCORE);
  });

  test("the row's real height decides which sliders fit", WEBCOMPONENTS_TAGS, async ({ page }) => {
    await page.goto(`${DAWCORE_BASE}/basic.html`);
    const pan = page.getByRole('slider', { name: 'Pan, Kick', exact: true });
    const volume = page.getByRole('slider', { name: 'Volume, Kick', exact: true });
    await expect(volume).toBeVisible({ timeout: 30_000 });
    for (const [height, volumeShown, panShown] of SLIDER_LIMITS) {
      await page.locator('daw-editor').evaluate((el, height) => {
        el.setAttribute('clip-headers', '');
        el.setAttribute('wave-height', String(height));
      }, height - MIN_SIZE);
      await expect(volume).toBeVisible({ visible: volumeShown });
      await expect(pan).toBeVisible({ visible: panShown });
      await expectTargetSizes(page, ['Mute, ', 'Solo, ', 'Remove track']);
    }
  });
});

interface Handle {
  /** The box's place and size, its border included. */
  box: { left: number; right: number; width: number; height: number };
  start: { left: number; width: number; height: number; missed: number };
  end: { right: number; width: number; height: number; missed: number };
  /** Whether a press at the box's middle lands on neither handle. */
  body: boolean;
}

/** Each annotation box in view, with what a press on its handles hits (each px across but the outermost, three heights). */
async function measureAnnotationBoxes(page: Page): Promise<Handle[]> {
  return page.evaluate(() => {
    const root: Document | ShadowRoot =
      document.querySelector('daw-editor')?.shadowRoot ?? document;
    const handles = [
      ...root.querySelectorAll<HTMLElement>(
        '.annotation-boundary, [data-scroll-container] [data-edge]'
      ),
    ];
    const boxOf = (handle: HTMLElement) =>
      handle.closest('.annotation-box') ?? (handle.parentElement as HTMLElement);
    const inView = (el: Element) => {
      const r = el.getBoundingClientRect();
      const area = root
        .querySelector('[role="region"][aria-label="Timeline"]')!
        .getBoundingClientRect();
      return r.left > area.left + 1 && r.right < area.right - 1;
    };
    const measure = (handle: HTMLElement) => {
      const r = handle.getBoundingClientRect();
      let missed = 0;
      // A pixel in from the sides: one shared by two boxes that touch is either's.
      for (let x = r.left + 1; x <= r.right - 1; x++) {
        for (const y of [r.top + 1, r.top + r.height / 2, r.bottom - 1]) {
          if (root.elementFromPoint(x, y) !== handle) missed++;
        }
      }
      return { left: r.left, right: r.right, width: r.width, height: r.height, missed };
    };
    return [...new Set(handles.map(boxOf))].filter(inView).map((el) => {
      const r = el.getBoundingClientRect();
      const [start, end] = ['start', 'end'].map(
        (edge) => handles.find((h) => boxOf(h) === el && h.dataset.edge === edge)!
      );
      const middle = root.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        box: { left: r.left, right: r.right, width: r.width, height: r.height },
        start: measure(start),
        end: measure(end),
        body: middle !== start && middle !== end && el.contains(middle),
      };
    });
  });
}

function expectHandles(boxes: Handle[]) {
  for (const { box, start, end, body } of boxes) {
    const about = JSON.stringify(box);
    // Written out: a change of core's rule must fail here.
    const width = Math.min(box.width / 2, Math.max(8, Math.min((box.width - 24) / 2, MIN_SIZE)));
    expect(start.width, about).toBeCloseTo(width, 1);
    expect(end.width, about).toBeCloseTo(width, 1);
    expect(start.height, about).toBeCloseTo(box.height, 1);
    expect(box.height, about).toBeGreaterThanOrEqual(MIN_SIZE);
    // Inside its own box, so two boxes that touch do not share a pixel.
    expect(start.left, about).toBeCloseTo(box.left, 1);
    expect(end.right, about).toBeCloseTo(box.right, 1);
    expect(start.missed + end.missed, about).toBe(0);
    if (box.width >= 40) expect(body, about).toBe(true);
  }
}

test.describe("Pointer targets of the annotation boxes' edge handles", () => {
  test(
    '/examples/annotations',
    { tag: ['@react', '@annotations', '@accessibility'] },
    async ({ page, baseURL }) => {
      await page.goto(`${baseURL}/examples/annotations`);
      const handles = page.locator('[data-scroll-container] [data-edge]');
      await expect(handles).toHaveCount(30, { timeout: 30000 });
      await handles.first().scrollIntoViewIfNeeded();
      const wide = await measureAnnotationBoxes(page);
      expect(wide.length).toBeGreaterThan(3);
      expect(wide.every(({ box }) => box.width >= 72)).toBe(true);
      expectHandles(wide);

      const zoomOut = page.getByRole('button', { name: 'Zoom Out' });
      await zoomOut.click();
      await zoomOut.click();
      await expect
        .poll(async () => (await measureAnnotationBoxes(page)).some(({ box }) => box.width < 72))
        .toBe(true);
      expectHandles(await measureAnnotationBoxes(page));
    }
  );

  test('annotations.html', WEBCOMPONENTS_TAGS, async ({ page }) => {
    await page.goto(`${DAWCORE_BASE}/annotations.html`);
    const editor = page.locator('#editor');
    await expect(editor.locator('.annotation-boundary')).toHaveCount(8, { timeout: 30000 });
    await editor.locator('.annotation-box').first().scrollIntoViewIfNeeded();
    for (const samplesPerPixel of [1024, 4096, 8192]) {
      await editor.evaluate((el, value) => {
        (el as HTMLElement & { samplesPerPixel: number }).samplesPerPixel = value;
      }, samplesPerPixel);
      const four = () => measureAnnotationBoxes(page);
      await expect.poll(async () => (await four()).length).toBeGreaterThan(1);
      expectHandles(await four());
    }
  });

  // The handles take a part of the box a click used to land on.
  const EDITORS = [
    {
      name: 'React',
      tags: { tag: ['@react', '@annotations', '@accessibility'] },
      url: (baseURL: string) => `${baseURL}/examples/annotations`,
      handle: '[data-scroll-container] [data-edge="end"]',
    },
    {
      name: 'dawcore',
      tags: WEBCOMPONENTS_TAGS,
      url: () => `${DAWCORE_BASE}/annotations.html`,
      handle: '.annotation-boundary[data-edge="end"]',
    },
  ];
  for (const { name, tags, url, handle } of EDITORS) {
    test(
      `a click on a handle selects its annotation, a drag of it does not, ${name}`,
      tags,
      async ({ page, baseURL }) => {
        await page.goto(url(baseURL!));
        const handles = page.locator(handle);
        await expect(handles.nth(1)).toBeVisible({ timeout: 30000 });
        await handles.first().scrollIntoViewIfNeeded();
        const selected = () =>
          page
            .locator('[role="option"]')
            .evaluateAll((options) =>
              options.flatMap((el, i) => (el.getAttribute('aria-selected') === 'true' ? [i] : []))
            );
        expect(await selected()).toEqual([]);
        // The inner part of the handle, which draws nothing.
        const inner = async (index: number) => {
          const box = (await handles.nth(index).boundingBox())!;
          return { x: box.x + 4, y: box.y + box.height / 2 };
        };
        // Again until it does: before the engine is ready a click selects nothing.
        await expect(async () => {
          const { x, y } = await inner(0);
          await page.mouse.click(x, y);
          expect(await selected()).toEqual([0]);
        }).toPass({ timeout: 30000 });

        const { x, y } = await inner(1);
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x - 40, y, { steps: 8 });
        await page.mouse.up();
        await expect.poll(async () => (await inner(1)).x).toBeLessThan(x - 30);
        expect(await selected()).toEqual([0]);
        const moved = await inner(1);
        await page.mouse.click(moved.x, moved.y);
        await expect.poll(selected).toEqual([1]);
      }
    );

    test(
      `a press that crosses the line between handle and body is a click, a cancelled drag is none, ${name}`,
      tags,
      async ({ page, baseURL }) => {
        await page.goto(url(baseURL!));
        const handles = page.locator(handle);
        await expect(handles.nth(2)).toBeVisible({ timeout: 30000 });
        await handles.first().scrollIntoViewIfNeeded();
        const options = page.locator('[role="option"]');
        const isSelected = async (index: number) =>
          (await options.nth(index).getAttribute('aria-selected')) === 'true';
        const line = async (index: number) => {
          const box = (await handles.nth(index).boundingBox())!;
          return { x: box.x, y: box.y + box.height / 2 };
        };
        const press = async (index: number, from: number, to: number, cancel = false) => {
          const { x, y } = await line(index);
          await page.mouse.move(x + from, y);
          await page.mouse.down();
          await page.mouse.move(x + to, y, { steps: 5 });
          if (cancel) {
            await expect.poll(async () => (await line(index)).x).toBeLessThan(x - 10);
            await page.keyboard.press('Escape');
            await expect.poll(async () => (await line(index)).x).toBeCloseTo(x, 0);
          }
          await page.mouse.up();
        };
        // Again until it does: before the engine is ready a click selects nothing.
        await expect(async () => {
          await press(0, 1, -1);
          expect(await isSelected(0)).toBe(true);
        }).toPass({ timeout: 30000 });
        await press(1, -1, 1);
        await expect.poll(() => isSelected(1)).toBe(true);
        await press(2, 6, -34, true);
        // Longer than a click needs to select.
        await page.waitForTimeout(300);
        expect(await isSelected(2)).toBe(false);
        expect(await isSelected(1)).toBe(true);
      }
    );
  }

  // The box clips nothing (its handles are as high as its border), so its
  // label may not be wider than it, at its narrowest either.
  test('a label stays inside its box, annotations.html', WEBCOMPONENTS_TAGS, async ({ page }) => {
    await page.goto(`${DAWCORE_BASE}/annotations.html`);
    const editor = page.locator('#editor');
    await expect(editor.locator('.annotation-box')).toHaveCount(4, { timeout: 30000 });
    for (const width of [4, 8, 12, 60]) {
      await editor.evaluate((el, px) => {
        const { effectiveSampleRate, samplesPerPixel } = el as HTMLElement & {
          effectiveSampleRate: number;
          samplesPerPixel: number;
        };
        const seconds = (px * samplesPerPixel) / effectiveSampleRate;
        document.querySelectorAll('daw-annotation').forEach((annotation, i) => {
          annotation.textContent = 'Introduction';
          Object.assign(annotation, { start: 2 * i * seconds, end: (2 * i + 1) * seconds });
        });
      }, width);
      const measure = () =>
        editor.locator('.annotation-box').evaluateAll(
          (boxes, px) =>
            boxes.map((box) => {
              const outer = box.getBoundingClientRect();
              const label = box.querySelector('.annotation-box-text')!.getBoundingClientRect();
              return {
                // A time on the grid can put an edge a pixel off.
                asWide: Math.abs(outer.width - px) <= 1,
                outside: Math.max(0, outer.left - label.left, label.right - outer.right) > 0.01,
              };
            }),
          width
        );
      await expect.poll(measure).toEqual(Array(4).fill({ asWide: true, outside: false }));
    }
  });
});
