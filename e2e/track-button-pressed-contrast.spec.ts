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
 * an unpressed button's, the word's colour on it, and the word's pixels
 * (the opt-out is what keeps Chromium's text backplate off the word).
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
/** Under this ratio a pixel counts as the fill's colour. */
const SAME_COLOUR_RATIO = 1.2;
/** The least share of a word's box that is glyph, and that is fill. */
const MIN_SHARE = 0.1;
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

/** The share of the word's box that is a glyph, and the share that is the fill. */
interface WordPixels {
  glyph: number;
  fill: number;
}

/**
 * The pixels of a button's word box (the box of its text, from a Range),
 * sorted against the fill: a glyph pixel is at least 4.5:1 against it, a fill
 * pixel under 1.2:1. The computed colours cannot show a word that vanished:
 * without `forced-color-adjust: none` Chromium keeps the author's system
 * colours but paints its forced-colours backplate (`Canvas`) over the word's
 * box, and the `HighlightText` word is drawn on it in the same colour. The box
 * is then one block of the backplate colour, with no fill inside it; a word
 * drawn on the fill leaves fill between and around its strokes.
 */
async function wordPixels(page: Page, button: Locator, fill: Rgb): Promise<WordPixels> {
  const found = await button.evaluate((b) => {
    const texts: Node[] = [];
    const visit = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) texts.push(node);
      if (node instanceof HTMLSlotElement) node.assignedNodes({ flatten: true }).forEach(visit);
      node.childNodes.forEach(visit);
    };
    visit(b);
    if (texts.length === 0) return { texts: 0, rect: null };
    const range = document.createRange();
    range.setStartBefore(texts[0]);
    range.setEndAfter(texts[texts.length - 1]);
    const r = range.getBoundingClientRect();
    return { texts: texts.length, rect: { x: r.x, y: r.y, width: r.width, height: r.height } };
  });
  expect(found.texts, 'the pressed button has no text to measure').toBeGreaterThan(0);
  const rect = found.rect!;
  const clip = {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.max(1, Math.round(rect.width)),
    height: Math.max(1, Math.round(rect.height)),
  };
  const png = (await page.screenshot({ clip })).toString('base64');
  const pixels = await page.evaluate(async (png) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    return Array.from(ctx.getImageData(0, 0, img.width, img.height).data);
  }, png);
  let glyph = 0;
  let fillLike = 0;
  const count = pixels.length / 4;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = ratio([pixels[i], pixels[i + 1], pixels[i + 2]], fill);
    if (r >= TEXT_MIN_RATIO) glyph++;
    else if (r < SAME_COLOUR_RATIO) fillLike++;
  }
  return { glyph: glyph / count, fill: fillLike / count };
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

/** A pressed button's word is drawn on its fill, not on a backplate. */
async function expectForcedWord(page: Page, button: Locator, fill: Rgb, what: string) {
  const { glyph, fill: around } = await wordPixels(page, button, fill);
  expect(glyph, `${what}: share of the word box in glyphs`).toBeGreaterThanOrEqual(MIN_SHARE);
  expect(around, `${what}: share of the word box in the fill`).toBeGreaterThanOrEqual(MIN_SHARE);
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
/**
 * Where the ground beside it is read: past the ring, and before the bar of
 * the selected track, which is the ring's colour.
 */
const GROUND_OUTSIDE_PX = 5;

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
      const pressed = await sample(page, mute);
      expectForcedPressed(
        pressed,
        await sample(page, strip.locator('daw-solo-button button')),
        `dawcore forced ${scheme}`
      );
      await expectForcedWord(page, mute, pressed.fill, `dawcore forced ${scheme}`);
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

/** `LoopButton`, filled while on and outlined while off (`BaseControlButton`). */
test.describe('React: the Loop toggle', REACT_TAGS, () => {
  const openLoop = async (page: Page, baseURL: string | undefined) => {
    await page.goto(`${baseURL}/examples/multi-clip`);
    await expect(page.locator('[data-waveform-state="ready"]').first()).toBeVisible({
      timeout: 60_000,
    });
    return page.getByRole('button', { name: 'Loop', exact: true });
  };

  for (const scheme of ['light', 'dark'] as const) {
    test(`on and off meet their contrast and differ, ${scheme} theme`, async ({
      page,
      baseURL,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      const loop = await openLoop(page, baseURL);
      const inside = async (what: string) => {
        const s = await sample(page, loop);
        const box = (await loop.boundingBox())!;
        // Past the frame, which `sample` may read.
        const fill = await pixel(page, box.x + 6, box.y + box.height / 2);
        const edge = await pixel(page, box.x + 1, box.y + box.height / 2);
        expect(ratio(s.text, fill), `${what}: word`).toBeGreaterThanOrEqual(TEXT_MIN_RATIO);
        expect(
          ratio(edge, s.ground),
          `${what}: edge ${edge} on ${s.ground}`
        ).toBeGreaterThanOrEqual(FILL_MIN_RATIO);
        return { ...s, fill };
      };
      const off = await inside(`Loop off ${scheme}`);
      await loop.click();
      const on = await inside(`Loop on ${scheme}`);
      expect([off.pressed, on.pressed]).toEqual(['false', 'true']);
      expect(ratio(on.fill, off.fill)).toBeGreaterThanOrEqual(FILL_MIN_RATIO);
    });

    test(`forced colours: on differs from off, and shows its focus, ${scheme} scheme`, async ({
      page,
      baseURL,
    }) => {
      await page.emulateMedia({ colorScheme: scheme, forcedColors: 'active' });
      const loop = await openLoop(page, baseURL);
      const off = await sample(page, loop);
      await loop.click();
      const on = await sample(page, loop);
      expectForcedPressed(on, off, `Loop forced ${scheme}`);
      await expectForcedWord(page, loop, on.fill, `Loop forced ${scheme}`);
      await expectForcedFocusRing(page, loop, `Loop forced focus ${scheme}`);
    });
  }

  test("an app's class colours it in both states, as any control button", async ({
    page,
    baseURL,
  }) => {
    const loop = await openLoop(page, baseURL);
    await page.addStyleTag({
      content: `.app-look { background: rgb(1, 2, 3); color: rgb(4, 5, 6); }
        .app-look:focus-visible { outline-offset: 7px; }
        .app-look[aria-pressed='true'] { background: rgb(7, 8, 9); }`,
    });
    const look = () =>
      loop.evaluate((el) => {
        const { backgroundColor, color, boxShadow, outlineOffset } = getComputedStyle(el);
        return [backgroundColor, color, boxShadow, outlineOffset];
      });
    // The frame that tells off from on is drawn in the word's colour, the app's too.
    const FRAME = 'rgb(4, 5, 6) 0px 0px 0px 2px inset';
    // At rest: a pointer over it takes the library's hover colours.
    await page.mouse.move(0, 0);
    const own = await look();
    await loop.evaluate((el) => {
      (el as HTMLElement).style.transition = 'none';
      el.classList.add('app-look');
    });
    expect(await look()).toEqual(['rgb(1, 2, 3)', 'rgb(4, 5, 6)', FRAME, '0px']);
    expect(own).not.toEqual(await look());
    await loop.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(loop).toBeFocused();
    expect((await look())[3]).toBe('7px');
    await page.keyboard.press('Enter');
    await expect(loop).toHaveAttribute('aria-pressed', 'true');
    expect(await look()).toEqual(['rgb(7, 8, 9)', 'rgb(4, 5, 6)', 'none', '7px']);
    // Forced colours: no rule of the app's for the state hides it, nor its ring,
    // however many classes it names.
    await page.addStyleTag({
      content: `body .app-look.app-look.app-look[aria-pressed='true'] {
          background: rgb(7, 8, 9); color: rgb(4, 5, 6); }
        body .app-look.app-look.app-look[aria-pressed='true']:focus-visible {
          outline: 1px dotted rgb(7, 8, 9); }`,
    });
    expect((await look())[0]).toBe('rgb(7, 8, 9)');
    await page.emulateMedia({ forcedColors: 'active' });
    await expect(loop).toBeFocused();
    await expectForcedFocusRing(page, loop, "Loop with an app's class, forced focus");
    const forced = await loop.evaluate((el) => {
      const probe = document.createElement('span');
      probe.style.cssText =
        'forced-color-adjust: none; background: Highlight; color: HighlightText;';
      document.body.append(probe);
      return [el, probe].map((one) => {
        const { backgroundColor, color } = getComputedStyle(one);
        return { backgroundColor, color };
      });
    });
    expect(forced[0]).toEqual(forced[1]);
  });

  test('forced colours: off and unavailable is GrayText', async ({ page, baseURL }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    const loop = await openLoop(page, baseURL);
    const colours = await loop.evaluate((el) => {
      const gray = document.createElement('span');
      gray.style.color = 'GrayText';
      document.body.append(gray);
      (el as HTMLElement).style.transition = 'none';
      el.setAttribute('aria-disabled', 'true');
      return [getComputedStyle(el).color, getComputedStyle(gray).color];
    });
    expect(colours[0]).toBe(colours[1]);
  });
});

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
      const pressed = await sample(page, mute);
      expectForcedPressed(
        pressed,
        await sample(page, reactButton(page, 'Solo')),
        `React forced ${scheme}`
      );
      await expectForcedWord(page, mute, pressed.fill, `React forced ${scheme}`);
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
