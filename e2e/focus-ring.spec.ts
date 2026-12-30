/**
 * #1108: React's controls turned the browser's focus ring off (`outline:
 * none`) and drew a faint box-shadow in its place: 1.3 to 2.4:1 against what
 * is next to it, and nothing at all in forced colours, which drop
 * box-shadows. The controls of both editors draw a ring of their own: 3 px in
 * the theme's text colour. The browser's own ring is under 3:1 in WebKit's
 * engine, which this suite does not run, so the test also checks that the ring
 * of a button, an input or a select is not the browser's. A clip, an annotation
 * box and the scroll area draw the same ring in a box over what they contain,
 * with a black or white edge on each side: they lie on the waveform, whose
 * colours a theme does not tie to its text's.
 *
 * Each control is focused after a key press (so `:focus-visible` matches) and
 * screenshotted with 10 px around it twice: with its ring, and with every
 * outline on `:focus-visible` hidden by an injected rule. A pixel belongs to
 * the ring when its colour is at least 3:1 (WCAG 1.4.11) against the same
 * pixel without the ring: what is next to the ring. A focus style that is not
 * a ring (an input's border colour) is in both shots and counts for nothing.
 * The test asks for one and a half such pixels for each pixel of the control's
 * perimeter (the ring is 3 px wide). The old faint rings give none.
 *
 * An unavailable button (`aria-disabled`) keeps focus, so its ring is
 * measured too: the button dims its content, not itself, since an opacity
 * would fade the ring with it. Both editors are covered.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';

const TAGS = { tag: ['@react', '@accessibility'] };
const WEBCOMPONENTS_TAGS = { tag: ['@webcomponents', '@accessibility'] };
const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

const SCHEMES = ['light', 'dark'] as const;
const FORCED = [false, true] as const;

/** Space around the control in the screenshots: a slider's ring reaches 9 px out. */
const PAD = 10;

/** A window that shows a whole timeline: what is off the screen is in no screenshot. */
const TALL = { width: 1280, height: 1600 };

/** Ring pixels asked for each pixel of the control's perimeter. The ring is 3 px wide. */
const MIN_RING_SHARE = 1.5;
/** The same for a clip or a box narrower than its ring, which has room for part of it. */
const MIN_NARROW_RING_SHARE = 0.75;

/**
 * How many pixels of `ringed` are at least 3:1 against the same pixel of
 * `bare`, two screenshots of one place. Counted in the page, which decodes
 * them: a whole timeline is millions of pixels.
 */
async function ringPixelsOf(page: Page, ringed: Buffer, bare: Buffer): Promise<number> {
  return page.evaluate(
    async (sources) => {
      const [a, b] = await Promise.all(
        sources.map(async (src) => {
          const img = new Image();
          img.src = src;
          await img.decode();
          const canvas = document.createElement('canvas');
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(img, 0, 0);
          return ctx.getImageData(0, 0, img.width, img.height).data;
        })
      );
      const channel = (c: number) => {
        const v = c / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      const luminance = (px: Uint8ClampedArray, i: number) =>
        0.2126 * channel(px[i]) + 0.7152 * channel(px[i + 1]) + 0.0722 * channel(px[i + 2]);
      let count = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2]) continue;
        const [x, y] = [luminance(a, i), luminance(b, i)];
        if ((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) >= 3) count++;
      }
      return count;
    },
    [ringed, bare].map((png) => `data:image/png;base64,${png.toString('base64')}`)
  );
}

/** The focused element, inside shadow roots too (a dawcore control's inner button). */
async function deepFocus(page: Page) {
  return page.evaluateHandle(() => {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el;
  });
}

/**
 * Hides (or shows again) the ring of what matches `:focus-visible` in the
 * focused element's own tree: the document, or the shadow root it is in. It is
 * an outline, a `::after` (a clip, dawcore's annotation box) or an element of
 * its own (`data-focus-ring`: the scroll area, React's annotation box).
 */
async function hideRings(page: Page, hide: boolean) {
  const focused = await deepFocus(page);
  await focused.evaluate((el, on) => {
    const root = (el as Element).getRootNode() as Document | ShadowRoot;
    const parent = root instanceof ShadowRoot ? root : document.head;
    const existing = parent.querySelector('#focus-ring-probe');
    if (on && !existing) {
      const style = document.createElement('style');
      style.id = 'focus-ring-probe';
      // In a layer an !important declaration wins over every one outside it: a
      // toggle's ring in forced colours is !important itself.
      style.textContent = `@layer probe {
        :focus-visible { outline: none !important; }
        :focus-visible::after, [data-focus-ring] { display: none !important; }
      }`;
      parent.appendChild(style);
    }
    if (!on) existing?.remove();
  }, hide);
}

/**
 * Waits for the page's running CSS transitions to end: the focused control's
 * (an input's border colour) and its ancestors' (the reorder rail fades in on
 * `:focus-within`). Animations are left out: a page may run one for ever.
 */
async function settled(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation instanceof CSSTransition)
        .map((animation) => animation.finished.catch(() => undefined))
    )
  );
}

/**
 * Focuses `control` from the keyboard and counts the pixels of its ring: the
 * pixels whose colour is at least 3:1 against the same pixel with the ring
 * hidden. A focus style that is not the ring (an input's border colour) is in
 * both shots and counts for nothing. Returns the count.
 */
/**
 * `hovered`: the pointer rests on the control while both shots are taken
 * (a solid hover fill under a ring at offset 0 hides it).
 */
async function ringPixels(
  page: Page,
  control: Locator,
  { hovered = false, share = MIN_RING_SHARE } = {}
) {
  await control.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  await control.evaluate((el) => (el as HTMLElement).blur());
  await page.keyboard.press('Shift');
  await control.focus();
  const focused = await deepFocus(page);
  expect(await focused.evaluate((el) => (el as Element).matches(':focus-visible'))).toBe(true);
  const browsersRing = await focused.evaluate((el) => {
    const { outlineStyle, outlineWidth } = getComputedStyle(el as Element);
    const own = matchMedia('(forced-colors: active)').matches || outlineWidth === '3px';
    return (el as Element).matches('button, input, select') && !(own && outlineStyle === 'solid');
  });
  expect(browsersRing, "a ring of the editor's own").toBe(false);
  if (hovered) {
    await control.hover();
    expect(await focused.evaluate((el) => (el as Element).matches(':hover'))).toBe(true);
  }
  let count = 0;
  await expect
    .poll(
      async () => {
        // A focus transition (an input's border colour) ends first: a shot
        // taken halfway through it would count the change as ring pixels.
        await settled(page);
        // Measured for each try: a control that moved (a font or a track
        // that came late) would leave every shot of an old place without it.
        const box = (await control.boundingBox())!;
        const clip = {
          x: Math.max(0, box.x - PAD),
          y: Math.max(0, box.y - PAD),
          width: box.width + 2 * PAD,
          height: box.height + 2 * PAD,
        };
        const ringed = await page.screenshot({ clip });
        await hideRings(page, true);
        await settled(page);
        const bare = await page.screenshot({ clip });
        await hideRings(page, false);
        count = await ringPixelsOf(page, ringed, bare);
        return count / (2 * (box.width + box.height));
      },
      { timeout: 5_000 }
    )
    .toBeGreaterThanOrEqual(share);
  await control.evaluate((el) => (el as HTMLElement).blur());
  await page.mouse.move(0, 0);
  return count;
}

/**
 * Puts an app's icon, an SVG with a fixed fill, into `holder` (a React button,
 * or a dawcore element's light DOM, where it is slotted), and returns its
 * opacity while `control` is unavailable. The maintainer's ruling
 * (2026-12-14): such content is dimmed by an opacity of its own, which leaves
 * the button's ring at full strength (checked after this by the caller).
 */
async function appIconOpacity(holder: Locator, control: Locator, label?: string) {
  await expect(control).toHaveAttribute('aria-disabled', 'true');
  return holder.evaluate((el, text) => {
    const svgNs = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(svgNs, 'svg');
    icon.setAttribute('width', '8');
    icon.setAttribute('height', '8');
    icon.setAttribute('aria-hidden', 'true');
    const square = document.createElementNS(svgNs, 'rect');
    square.setAttribute('width', '8');
    square.setAttribute('height', '8');
    square.setAttribute('fill', '#c00');
    icon.appendChild(square);
    el.appendChild(icon);
    // Slotted content replaces the fallback text, which was the name.
    if (text) el.appendChild(document.createTextNode(text));
    return getComputedStyle(icon).opacity;
  }, label);
}

/**
 * `ringPixels` for a toggle pressed by a click first: its ring must border
 * what is outside the pressed fill (core's offset).
 */
async function pressedRingPixels(page: Page, control: Locator) {
  await control.click();
  await expect(control).toHaveAttribute('aria-pressed', 'true');
  await ringPixels(page, control);
  return ringPixels(page, control, { hovered: true });
}

/**
 * A toggle (Mute, Solo) that is not pressed, focused under the pointer: its
 * ring must border what is outside the hover fill (core's offset).
 */
async function hoveredToggleRingPixels(page: Page, control: Locator) {
  await expect(control).toHaveAttribute('aria-pressed', 'false');
  return ringPixels(page, control, { hovered: true });
}

/**
 * `ringPixels` for a clip or an annotation box made 4 px wide (`sized`: the
 * element with its width). Not in forced colours: there the mark of a selected
 * clip, and a box's border, fill such a width in a system colour already.
 */
async function narrowRingPixels(page: Page, option: Locator, sized = option) {
  await sized.evaluate((el) => (el as HTMLElement).style.setProperty('width', '4px', 'important'));
  return ringPixels(page, option, { share: MIN_NARROW_RING_SHARE });
}

/** `ringPixels` for a control that must be unavailable (`aria-disabled`) and keep focus. */
async function unavailableRingPixels(page: Page, control: Locator) {
  await expect(control).toHaveAttribute('aria-disabled', 'true');
  const count = await ringPixels(page, control);
  // Dimmed through its content, not an opacity, which fades the ring with it
  // (on a dark page a faded ring can still pass 3:1, so this is checked too).
  expect(await control.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  return count;
}

async function openPage(
  page: Page,
  baseURL: string | undefined,
  route: string,
  scheme: (typeof SCHEMES)[number],
  forced: boolean
) {
  await page.emulateMedia({ colorScheme: scheme, forcedColors: forced ? 'active' : 'none' });
  await page.goto(`${baseURL}/examples/${route}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
  await expect(page.locator('[data-waveform-state="ready"]').first()).toBeVisible({
    timeout: 60_000,
  });
}

test.describe('Focus ring of the React controls', TAGS, () => {
  // openPage() waits up to 60 s for the tracks: the default 30 s for a whole
  // test would end that wait, or the first step after it, on a busy machine.
  test.describe.configure({ timeout: 120_000 });

  for (const scheme of SCHEMES) {
    for (const forced of FORCED) {
      const where = `${scheme} scheme${forced ? ', forced colours' : ''}`;

      test(`track controls and transport buttons, ${where}`, async ({ page, baseURL }) => {
        await openPage(page, baseURL, 'stem-tracks', scheme, forced);
        const controls: [string, Locator][] = [
          ['Mute', page.getByRole('button', { name: 'Mute, Kick', exact: true })],
          ['Solo', page.getByRole('button', { name: 'Solo, Kick', exact: true })],
          ['reorder grip', page.getByRole('button', { name: 'Drag to reorder track Kick' })],
          ['move down', page.getByRole('button', { name: 'Move track down Kick' })],
          ['Play', page.getByRole('button', { name: 'Play', exact: true })],
        ];
        for (const [what, control] of controls) {
          await test.step(what, () => ringPixels(page, control));
        }
        const stop = page.getByRole('button', { name: 'Stop', exact: true });
        await test.step('Stop, unavailable while stopped', () => unavailableRingPixels(page, stop));
        await test.step("an app's icon in Stop is dimmed, the ring is not", async () => {
          // In forced colours GrayText is the dimming: the icon keeps opacity 1.
          expect(await appIconOpacity(stop, stop)).toBe(forced ? '1' : '0.4');
          await unavailableRingPixels(page, stop);
        });
        await test.step('move up, unavailable on the first track', () =>
          unavailableRingPixels(page, page.getByRole('button', { name: 'Move track up Loop 1' })));
        await test.step('Mute, under the pointer', () =>
          hoveredToggleRingPixels(
            page,
            page.getByRole('button', { name: 'Mute, Kick', exact: true })
          ));
        await test.step('Mute, pressed (and under the pointer)', () =>
          pressedRingPixels(page, page.getByRole('button', { name: 'Mute, Kick', exact: true })));
      });

      test(`a clip, over what is drawn in it, ${where}`, async ({ page, baseURL }) => {
        await openPage(page, baseURL, 'multi-clip', scheme, forced);
        const clip = page.getByRole('option', { name: /^HiHat/ }).first();
        await ringPixels(page, clip);
        if (!forced)
          await test.step('one that is narrower than its ring', () => narrowRingPixels(page, clip));
      });

      test(`an annotation box, ${where}`, async ({ page, baseURL }) => {
        await openPage(page, baseURL, 'annotations', scheme, forced);
        const box = page.locator('[role="option"][data-annotation-id]').nth(1);
        await ringPixels(page, box);
        if (!forced)
          await test.step('one that is narrower than its ring', () =>
            narrowRingPixels(page, box, box.locator('..')));
      });

      test(`the timeline's scroll area, over its tracks, ${where}`, async ({ page, baseURL }) => {
        await page.setViewportSize(TALL);
        await openPage(page, baseURL, 'multi-clip', scheme, forced);
        await ringPixels(page, page.locator('[data-scroll-container]').first());
      });

      test(`the Loop toggle, off and on, ${where}`, async ({ page, baseURL }) => {
        await openPage(page, baseURL, 'multi-clip', scheme, forced);
        const loop = page.getByRole('button', { name: 'Loop', exact: true });
        await test.step('off', () => ringPixels(page, loop));
        await test.step('off, under the pointer', () => hoveredToggleRingPixels(page, loop));
        await test.step('on (and under the pointer)', () => pressedRingPixels(page, loop));
      });

      test(`the effects page's FX button and the recording page's toolbar, ${where}`, async ({
        page,
        baseURL,
      }) => {
        await openPage(page, baseURL, 'effects', scheme, forced);
        await test.step('FX', () =>
          ringPixels(page, page.getByRole('button', { name: /^FX/ }).first()));
        await page.goto(`${baseURL}/examples/recording`);
        const enableMic = page.getByRole('button', { name: 'Enable Mic' });
        await expect(enableMic).toBeVisible({ timeout: 60_000 });
        await test.step('Rewind', () =>
          ringPixels(page, page.getByRole('button', { name: 'Rewind' })));
        await test.step('Enable Mic (Radix Themes)', () => ringPixels(page, enableMic));
      });

      test(`the spectrogram settings dialog's buttons, ${where}`, async ({ page, baseURL }) => {
        await openPage(page, baseURL, 'mir-spectrogram', scheme, forced);
        await page.getByRole('button', { name: 'Track menu' }).first().click();
        const settings = page.getByRole('button', { name: /Settings/i }).first();
        await test.step('the menu: a radio and its button', async () => {
          await ringPixels(page, page.getByRole('radio', { name: 'Spectrogram' }));
          await ringPixels(page, settings);
        });
        await settings.click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        for (const name of ['Cancel', 'Apply']) {
          await test.step(name, () =>
            ringPixels(page, dialog.getByRole('button', { name, exact: true }))
          );
        }
      });

      test(`sliders and a select, ${where}`, async ({ page, baseURL }) => {
        await openPage(page, baseURL, 'beats-and-bars', scheme, forced);
        const controls: [string, Locator][] = [
          ['track volume', page.getByRole('slider', { name: 'Volume, Kick', exact: true })],
          ['master volume', page.getByRole('slider', { name: 'Master Volume' })],
          ['select', page.getByRole('combobox', { name: 'Scale', exact: true })],
        ];
        for (const [what, control] of controls) {
          await test.step(what, () => ringPixels(page, control));
        }
      });

      test(`annotation download button and a time input, ${where}`, async ({ page, baseURL }) => {
        await openPage(page, baseURL, 'annotations', scheme, forced);
        const controls: [string, Locator][] = [
          ['download', page.getByRole('button', { name: 'Download JSON' })],
          ['time input', page.getByRole('textbox', { name: 'Start of audio selection' })],
          ['annotation box', page.getByRole('option').first()],
        ];
        for (const [what, control] of controls) {
          await test.step(what, () => ringPixels(page, control));
        }
      });
    }
  }
});

async function openDawcore(
  page: Page,
  file: string,
  scheme: (typeof SCHEMES)[number],
  forced: boolean
) {
  await page.emulateMedia({ colorScheme: scheme, forcedColors: forced ? 'active' : 'none' });
  await page.goto(`${DAWCORE_BASE}/${file}`);
  await expect(page.locator('daw-stop-button').first()).toBeVisible({ timeout: 60_000 });
}

test(
  "the custom controls page's Radix controls ring in the text colour",
  TAGS,
  async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await openPage(page, baseURL, 'flexible-api', 'light', false);
    const [ring, text] = await page
      .locator('.radix-themes')
      .first()
      .evaluate((el) => {
        const style = getComputedStyle(el);
        return ['--focus-8', '--ifm-color-content'].map((name) => style.getPropertyValue(name));
      });
    expect(text).not.toBe('');
    expect(ring).toBe(text);
  }
);

test.describe('Focus ring of the dawcore controls', WEBCOMPONENTS_TAGS, () => {
  for (const scheme of SCHEMES) {
    for (const forced of FORCED) {
      const where = `${scheme} scheme${forced ? ', forced colours' : ''}`;

      test(`track and transport buttons, unavailable ones included, ${where}`, async ({ page }) => {
        await openDawcore(page, 'controls-slot.html', scheme, forced);
        const stop = page.getByRole('button', { name: 'Stop', exact: true });
        const moveDown = page.getByRole('button', { name: 'Move track down Bass' });
        await expect(moveDown).toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
        await test.step('mute', () =>
          ringPixels(page, page.getByRole('button', { name: /^Mute/ }).first()));
        await test.step('Stop, unavailable while stopped', () => unavailableRingPixels(page, stop));
        await test.step('a slotted icon in Stop is dimmed, the ring is not', async () => {
          // In forced colours GrayText is the dimming: the icon keeps opacity 1.
          expect(await appIconOpacity(page.locator('daw-stop-button').first(), stop, 'Stop')).toBe(
            forced ? '1' : '0.4'
          );
          await unavailableRingPixels(page, stop);
        });
        await test.step('move down, unavailable on the last track', () =>
          unavailableRingPixels(page, moveDown));
        await test.step('Play, on a white page around the dark controls', async () => {
          await page.addStyleTag({ content: 'body { background: #fff !important; }' });
          await ringPixels(page, page.getByRole('button', { name: 'Play', exact: true }));
        });
        await test.step('mute, under the pointer', () =>
          hoveredToggleRingPixels(page, page.getByRole('button', { name: /^Mute/ }).first()));
        await test.step('mute, pressed (and under the pointer)', () =>
          pressedRingPixels(page, page.getByRole('button', { name: /^Mute/ }).first()));
      });

      test(`a clip, over what is drawn in it, ${where}`, async ({ page }) => {
        await openDawcore(page, 'multiclip.html', scheme, forced);
        const clip = page.getByRole('option', { name: /^HiHat/ }).first();
        await expect(clip).toBeVisible({ timeout: 30_000 });
        // The rows come and move while the tracks load.
        await page.waitForFunction(() => {
          const editor = document.querySelector('daw-editor') as HTMLElement & {
            canPlay: boolean;
            arrangement: { sources: { getSnapshot(): { isLoading: boolean } } };
          };
          return editor.canPlay && !editor.arrangement.sources.getSnapshot().isLoading;
        });
        await ringPixels(page, clip);
        if (!forced)
          await test.step('one that is narrower than its ring', () => narrowRingPixels(page, clip));
        await page.setViewportSize(TALL);
        await test.step("the timeline's scroll area", () =>
          ringPixels(page, page.getByRole('region', { name: 'Timeline' }).first()));
      });

      test(`an annotation box, ${where}`, async ({ page }) => {
        await openDawcore(page, 'annotations.html', scheme, forced);
        const box = page.locator('daw-editor .annotation-box').nth(1);
        await ringPixels(page, box);
        if (!forced)
          await test.step('one that is narrower than its ring', () => narrowRingPixels(page, box));
      });

      test(`a volume slider, ${where}`, async ({ page }) => {
        await openDawcore(page, 'mixer.html', scheme, forced);
        const input = page.locator('daw-volume-slider').first().locator('input');
        await ringPixels(page, input);
        if (forced) {
          // The slider opts out of forced colours, which would keep the
          // theme's ring: the ring is Highlight instead.
          const highlight = await page.evaluate(() => {
            const probe = document.createElement('div');
            probe.style.color = 'Highlight';
            document.body.appendChild(probe);
            const colour = getComputedStyle(probe).color;
            probe.remove();
            return colour;
          });
          await page.keyboard.press('Shift');
          await input.focus();
          const ring = await input.evaluate((el) => {
            const style = getComputedStyle(el);
            return [style.outlineStyle, style.outlineColor];
          });
          expect(ring).toEqual(['solid', highlight]);
        }
      });
    }
  }
});
