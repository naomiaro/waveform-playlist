/**
 * A pressed Mute and Solo in both editors, measured on the rendered pixels
 * (skill `accessibility`): a screenshot of the button and of the ground beside
 * it, drawn into a canvas in the page and read with `getImageData`. The word
 * is the button's computed `color` (the fill under it is opaque).
 *
 * WCAG 1.4.3 asks 4.5:1 for the word on its fill, and the project's rule
 * (skill `accessibility`, "Colour and state") 3:1 for a pressed fill against
 * what is around it. Run in headless Chromium before #493: dawcore's pressed
 * Mute was a 25 % tint, its word 3.87:1 on it and the tint 1.47:1 against the
 * strip (Solo 4.89 and 1.64); React's solid fills passed.
 *
 * Forced colours: the browser paints every button in its button colours, so
 * before #493 a pressed and an unpressed button looked the same in both
 * editors (dawcore, run: both fills sampled white). A pressed button now
 * takes core's `FORCED_SYSTEM_COLORS.pressedFill` / `pressedText`
 * (`Highlight` / `HighlightText`); the test checks the pressed fill against
 * an unpressed button's and the word on it.
 *
 * A pressed button that opts out of forced colours also keeps the browser's
 * focus ring in its normal colour, drawn on the button's edge, over the fill
 * (run before the fix: dawcore's ring was the browser's blue on the
 * `Highlight` fill, React's the variant's faint shadow). In forced colours a
 * keyboard focus on a pressed button rings it in core's
 * `FORCED_SYSTEM_COLORS.focusRing`, 1 px outside the button: the test checks
 * the ring against the ground past it and against the 1 px gap that keeps it
 * apart from the fill.
 *
 * axe scans the pages with nothing pressed, so it cannot see these states.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';

const REACT_TAGS = { tag: ['@react', '@accessibility'] };
const WEBCOMPONENTS_TAGS = { tag: ['@webcomponents', '@accessibility'] };
const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/** WCAG 1.4.3, text contrast. */
const TEXT_MIN_RATIO = 4.5;
/** A pressed fill against its ground, and against an unpressed button in forced colours. */
const FILL_MIN_RATIO = 3;
/** Longer than the React buttons' 0.15 s colour transition. */
const SETTLE_MS = 300;

type Rgb = [number, number, number];

const lum = ([r, g, b]: Rgb) => {
  const ch = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
};
const ratio = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** The rendered colour of one page pixel. */
async function pixel(page: Page, x: number, y: number): Promise<Rgb> {
  const png = (
    await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } })
  ).toString('base64');
  return page.evaluate(async (png) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]] as Rgb;
  }, png);
}

interface Sample {
  pressed: string | null;
  fill: Rgb;
  ground: Rgb;
  text: Rgb;
}

/**
 * A button's fill (inside its left padding), its word's colour, and the
 * ground just left of `groundBeside` (the first button of the pair: Solo's
 * left neighbour is Mute, which may be pressed).
 */
async function sample(page: Page, button: Locator, groundBeside = button): Promise<Sample> {
  await button.evaluate((b) => (b as HTMLElement).blur());
  await page.mouse.move(0, 0);
  await page.waitForTimeout(SETTLE_MS);
  const box = (await button.boundingBox())!;
  const y = box.y + box.height / 2;
  const text = await button.evaluate((b) => {
    const m = getComputedStyle(b)
      .color.match(/\d+(\.\d+)?/g)!
      .map(Number);
    return [m[0], m[1], m[2]];
  });
  return {
    pressed: await button.getAttribute('aria-pressed'),
    fill: await pixel(page, box.x + 3, y),
    ground: await pixel(page, (await groundBeside.boundingBox())!.x - 2, y),
    text: text as Rgb,
  };
}

function expectPressedContrast(s: Sample, what: string) {
  expect(s.pressed, what).toBe('true');
  const word = ratio(s.text, s.fill);
  const fill = ratio(s.fill, s.ground);
  expect(word, `${what}: word ${s.text} on fill ${s.fill}`).toBeGreaterThanOrEqual(TEXT_MIN_RATIO);
  expect(fill, `${what}: fill ${s.fill} on ground ${s.ground}`).toBeGreaterThanOrEqual(
    FILL_MIN_RATIO
  );
}

function expectForcedPressed(pressed: Sample, unpressed: Sample, what: string) {
  expect(pressed.pressed, what).toBe('true');
  expect(unpressed.pressed, what).toBe('false');
  const apart = ratio(pressed.fill, unpressed.fill);
  expect(
    apart,
    `${what}: pressed ${pressed.fill} against unpressed ${unpressed.fill}`
  ).toBeGreaterThanOrEqual(FILL_MIN_RATIO);
  expect(
    ratio(pressed.text, pressed.fill),
    `${what}: word ${pressed.text} on fill ${pressed.fill}`
  ).toBeGreaterThanOrEqual(TEXT_MIN_RATIO);
}

/** Where the ring is read: inside a 2 px outline drawn 1 px outside the button. */
const RING_OUTSIDE_PX = 2;
/** Where the gap between the ring and the fill is read. */
const GAP_OUTSIDE_PX = 1;
/** Where the ground beside it is read: past the ring. */
const GROUND_OUTSIDE_PX = 8;

/**
 * A keyboard focus on a pressed button in forced colours: the ring beside
 * the button against the ground past it, and the same pixel unfocused.
 */
async function expectForcedFocusRing(page: Page, button: Locator, what: string) {
  expect(await button.getAttribute('aria-pressed'), what).toBe('true');
  await page.mouse.move(0, 0);
  await button.evaluate((b) => (b as HTMLElement).blur());
  await page.keyboard.press('Shift');
  await button.focus();
  expect(await button.evaluate((b) => b.matches(':focus-visible')), what).toBe(true);
  await page.waitForTimeout(SETTLE_MS);
  const box = (await button.boundingBox())!;
  const y = box.y + box.height / 2;
  const ring = await pixel(page, box.x - RING_OUTSIDE_PX, y);
  const ground = await pixel(page, box.x - GROUND_OUTSIDE_PX, y);
  expect(ratio(ring, ground), `${what}: ring ${ring} on ground ${ground}`).toBeGreaterThanOrEqual(
    FILL_MIN_RATIO
  );
  // The ring is the fill's colour: a gap of the ground keeps it apart from the fill.
  const gap = await pixel(page, box.x - GAP_OUTSIDE_PX, y);
  expect(ratio(ring, gap), `${what}: ring ${ring} beside gap ${gap}`).toBeGreaterThanOrEqual(
    FILL_MIN_RATIO
  );
}

// --- dawcore -------------------------------------------------------------

/** A dawcore-native page whose editor strip has drawn its Mute and Solo. */
async function openDawcore(page: Page, file: string) {
  await page.goto(`${DAWCORE_BASE}/${file}`);
  await expect(
    page
      .locator('daw-editor daw-track-controls daw-mute-button button:not([aria-disabled])')
      .first()
  ).toBeVisible({ timeout: 60_000 });
}

test.describe('dawcore: a pressed Mute and Solo', WEBCOMPONENTS_TAGS, () => {
  test('meet their contrast in the editor strip', async ({ page }) => {
    await openDawcore(page, 'basic.html');
    const strip = page.locator('daw-editor daw-track-controls').first();
    for (const tag of ['daw-mute-button', 'daw-solo-button']) {
      const button = strip.locator(`${tag} button`);
      await button.click();
      expectPressedContrast(
        await sample(page, button, strip.locator('daw-mute-button button')),
        `dawcore strip ${tag}`
      );
      // The pointer over a pressed button keeps its fill.
      await button.hover();
      await page.waitForTimeout(SETTLE_MS);
      const box = (await button.boundingBox())!;
      const hovered = await pixel(page, box.x + 3, box.y + box.height / 2);
      const rest = await sample(page, button);
      expect(hovered, `dawcore strip ${tag} under the pointer`).toEqual(rest.fill);
    }
  });

  test('meet their contrast on the page (mixer.html)', async ({ page }) => {
    await openDawcore(page, 'mixer.html');
    const channel = page.locator('.channel').first();
    for (const tag of ['daw-mute-button', 'daw-solo-button']) {
      const button = channel.locator(`${tag} button`);
      await button.click();
      expectPressedContrast(
        await sample(page, button, channel.locator('daw-mute-button button')),
        `dawcore mixer ${tag}`
      );
    }
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`forced colours: a pressed button differs from an unpressed one, ${scheme} scheme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme, forcedColors: 'active' });
      await openDawcore(page, 'basic.html');
      const strip = page.locator('daw-editor daw-track-controls').first();
      const mute = strip.locator('daw-mute-button button');
      await mute.click();
      expectForcedPressed(
        await sample(page, mute),
        await sample(page, strip.locator('daw-solo-button button')),
        `dawcore forced ${scheme}`
      );
    });

    test(`forced colours: a keyboard focus rings a pressed button, ${scheme} scheme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme, forcedColors: 'active' });
      await openDawcore(page, 'basic.html');
      const mute = page
        .locator('daw-editor daw-track-controls')
        .first()
        .locator('daw-mute-button button');
      await mute.click();
      await expectForcedFocusRing(page, mute, `dawcore forced focus ${scheme}`);
    });
  }
});

// --- React ---------------------------------------------------------------

async function openReact(page: Page, baseURL: string | undefined) {
  await page.goto(`${baseURL}/examples/stem-tracks`);
  await expect(page.locator('[data-waveform-state="ready"]').first()).toBeVisible({
    timeout: 60_000,
  });
}

const reactButton = (page: Page, word: 'Mute' | 'Solo') =>
  page.getByRole('button', { name: `${word}, Kick`, exact: true });

test.describe('React: a pressed Mute and Solo', REACT_TAGS, () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`meet their contrast, ${scheme} theme`, async ({ page, baseURL }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openReact(page, baseURL);
      for (const word of ['Mute', 'Solo'] as const) {
        const button = reactButton(page, word);
        await button.click();
        expectPressedContrast(
          await sample(page, button, reactButton(page, 'Mute')),
          `React ${scheme} ${word}`
        );
      }
    });

    test(`forced colours: a pressed button differs from an unpressed one, ${scheme} scheme`, async ({
      page,
      baseURL,
    }) => {
      await page.emulateMedia({ colorScheme: scheme, forcedColors: 'active' });
      await openReact(page, baseURL);
      const mute = reactButton(page, 'Mute');
      await mute.click();
      expectForcedPressed(
        await sample(page, mute),
        await sample(page, reactButton(page, 'Solo')),
        `React forced ${scheme}`
      );
    });

    test(`forced colours: a keyboard focus rings a pressed button, ${scheme} scheme`, async ({
      page,
      baseURL,
    }) => {
      await page.emulateMedia({ colorScheme: scheme, forcedColors: 'active' });
      await openReact(page, baseURL);
      const mute = reactButton(page, 'Mute');
      await mute.click();
      await expectForcedFocusRing(page, mute, `React forced focus ${scheme}`);
    });
  }
});
