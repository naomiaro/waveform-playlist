import { test, expect } from '@playwright/test';

/**
 * How fast the first player's position advances against the clock, over about
 * a second. Both readings of each pair are taken inside the page, so runner
 * delays between calls do not enter the ratio.
 */
async function playbackSpeed(page: import('@playwright/test').Page): Promise<number> {
  return page.evaluate(async () => {
    const element = document.querySelector('[aria-label="Audio position"]');
    // Read as the text changes: on a loaded machine the page can go a second
    // without a frame, and the text is then older than the clock.
    const nextReading = () =>
      new Promise<{ position: number; clock: number }>((resolve, reject) => {
        const observer = new MutationObserver(() => {
          clearTimeout(limit);
          observer.disconnect();
          const [hours, minutes, rest] = (element?.textContent ?? '').split(':');
          resolve({
            position: Number(hours) * 3600 + Number(minutes) * 60 + Number(rest),
            clock: performance.now() / 1000,
          });
        });
        const limit = setTimeout(() => {
          observer.disconnect();
          reject(new Error('The time readout has not changed for 10 s: is it playing?'));
        }, 10000);
        observer.observe(element!, { childList: true, characterData: true, subtree: true });
      });
    const before = await nextReading();
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const after = await nextReading();
    return (after.position - before.position) / (after.clock - before.clock);
  });
}
/**
 * Media Element Playout tests
 *
 * The Media Element example renders two independent players:
 * 1. Default playhead (simple vertical line)
 * 2. Custom playhead (PlayheadWithMarker) + Timescale
 *
 * The custom playhead exercises the hook isolation pattern
 * (the shared CustomPlayhead wrapper) that prevents
 * "Rendered more hooks" errors.
 */

test.describe('Media Element Example', { tag: ['@react', '@media-element'] }, () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/media-element`);
    await page.waitForSelector('h1:has-text("Media Element")', { timeout: 30000 });
  });

  // A media key, or the page on the element. `<daw-player>`: dawcore-player.spec.ts.
  test.describe('Played and paused on the audio element (#1341)', () => {
    type Made = { __audio: { element: HTMLAudioElement; context: BaseAudioContext | null }[] };

    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() => {
        const made: Made['__audio'] = [];
        Object.assign(window, { __audio: made });
        const Native = window.Audio;
        window.Audio = function (src?: string) {
          const element = new Native(src);
          made.push({ element, context: null });
          return element;
        } as unknown as typeof Audio;
        const createSource = AudioContext.prototype.createMediaElementSource;
        AudioContext.prototype.createMediaElementSource = function (element) {
          for (const entry of made) if (entry.element === element) entry.context = this;
          return createSource.call(this, element);
        };
      });
      await page.reload();
    });

    const position = (page: import('@playwright/test').Page) =>
      page.evaluate(() =>
        Math.max(...(window as unknown as Made).__audio.map(({ element }) => element.currentTime))
      );
    /** On the element that has played. */
    const onElement = (page: import('@playwright/test').Page, call: 'pause' | 'play') =>
      page.evaluate((name) => {
        const { __audio } = window as unknown as Made;
        void __audio.find(({ element }) => element.currentTime > 0)!.element[name]();
      }, call);

    test('is followed: the button, the readout and Stop', async ({ page }) => {
      const button = page.locator('button', { hasText: /^(Play|Pause)$/ }).first();
      await expect(button).toHaveText('Play');
      await button.click();
      await expect.poll(() => position(page)).toBeGreaterThan(0.3);

      await onElement(page, 'pause');
      await expect(button).toHaveText('Play');
      const paused = await position(page);
      await onElement(page, 'play');
      await expect(button).toHaveText('Pause');
      // Carried on from there, and the readout runs with it.
      await expect.poll(() => position(page)).toBeGreaterThan(paused + 0.3);
      expect(await playbackSpeed(page)).toBeGreaterThan(0.5);
      // The provider's own pause, then a play from outside, and its Stop.
      await button.click();
      await expect(button).toHaveText('Play');
      await onElement(page, 'play');
      await expect(button).toHaveText('Pause');
      await page
        .locator('button', { hasText: /^Stop$/ })
        .first()
        .click();
      await expect(button).toHaveText('Play');
      const stopped = await position(page);
      await page.waitForTimeout(300);
      expect(await position(page)).toBe(stopped);
    });

    test('a paused selection played on stops at its end, as with the Play button', async ({
      page,
    }) => {
      const container = page.locator('[data-scroll-container]').first();
      await expect(container.locator('canvas').first()).toBeVisible({ timeout: 30000 });
      const button = page.locator('button', { hasText: /^(Play|Pause)$/ }).first();
      await expect(button).toHaveText('Play');
      const box = (await container.boundingBox())!;
      const y = box.y + box.height / 2;
      await page.mouse.move(box.x + 40, y);
      await page.mouse.down();
      await page.mouse.move(box.x + 120, y, { steps: 5 });
      await page.mouse.up();
      await expect(page.locator('[data-selection]').first()).toBeVisible();

      await button.click();
      await expect.poll(() => position(page)).toBeGreaterThan(0);
      const start = await position(page);
      await page.waitForTimeout(300);
      await onElement(page, 'pause');
      await expect(button).toHaveText('Play');
      await onElement(page, 'play');
      await expect(button).toHaveText('Pause');
      // Its end is reached without a press, and the cursor is back at its start.
      await expect(button).toHaveText('Play', { timeout: 15000 });
      expect(await position(page)).toBeLessThanOrEqual(start);
      await page.waitForTimeout(300);
      expect(await position(page)).toBeLessThanOrEqual(start);
    });

    test('a play while the audio context is suspended has it resumed', async ({ page }) => {
      const heard = () =>
        page.evaluate(() => {
          const { __audio } = window as unknown as Made;
          const routed = __audio.find(({ context }) => context !== null);
          return {
            context: routed?.context?.state,
            isMoving: (routed?.element.currentTime ?? 0) > 0.2,
          };
        });
      await expect(page.locator('button', { hasText: /^Play$/ }).first()).toBeVisible();
      await expect.poll(async () => (await heard()).context).toBeDefined();
      // A click elsewhere on the page allows sound.
      await page.locator('h1').first().click();
      await page.evaluate(async () => {
        const { __audio } = window as unknown as Made;
        const { element, context } = __audio.find((entry) => entry.context !== null)!;
        await (context as AudioContext).suspend();
        void element.play().catch(() => {});
      });
      await expect.poll(heard).toEqual({ context: 'running', isMoving: true });
    });
  });

  test.describe('Selection', () => {
    // The drag is followed on the window: the pointer may leave the waveform and
    // the button may be released anywhere.
    test('a drag keeps following the pointer outside the waveform', async ({ page }) => {
      const container = page.locator('[data-scroll-container]').first();
      await expect(container).toBeVisible();
      await expect(container.locator('canvas').first()).toBeVisible({ timeout: 30000 });
      let box: { x: number; y: number; width: number; height: number } | null = null;
      await expect(async () => {
        box = await container.boundingBox();
        expect(box).toBeTruthy();
      }).toPass({ timeout: 5000 });

      const y = box!.y + box!.height / 2;
      const anchorX = box!.x + 100;
      const selection = page.locator('[data-selection]').first();
      const expectSelection = async (left: number, width: number) => {
        await expect(async () => {
          const selectionBox = await selection.boundingBox();
          expect(selectionBox).toBeTruthy();
          expect(Math.abs(selectionBox!.x - left)).toBeLessThanOrEqual(2);
          expect(Math.abs(selectionBox!.width - width)).toBeLessThanOrEqual(2);
        }).toPass({ timeout: 5000 });
      };
      const heading = await page.locator('h1').first().boundingBox();
      expect(heading).toBeTruthy();
      const outsideY = heading!.y + heading!.height / 2;

      await page.mouse.move(anchorX, y);
      await page.mouse.down();
      await page.mouse.move(anchorX + 40, y, { steps: 4 });
      // Leave upwards, then keep dragging right while outside.
      await page.mouse.move(anchorX + 40, outsideY, { steps: 5 });
      await page.mouse.move(anchorX + 200, outsideY, { steps: 8 });
      await expectSelection(anchorX, 200);

      // Released outside: the range is kept and the drag is over.
      await page.mouse.up();
      await expectSelection(anchorX, 200);
      for (let i = 0; i <= 5; i++) {
        await page.mouse.move(anchorX + 300 + i * 20, y);
      }
      await page.waitForTimeout(200);
      await expectSelection(anchorX, 200);

      // Dragging over the page did not select its text.
      expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('');
    });

    test('a drag past the left edge of the waveform selects from the start', async ({ page }) => {
      const container = page.locator('[data-scroll-container]').first();
      await expect(container).toBeVisible();
      await expect(container.locator('canvas').first()).toBeVisible({ timeout: 30000 });
      let box: { x: number; y: number; width: number; height: number } | null = null;
      await expect(async () => {
        box = await container.boundingBox();
        expect(box).toBeTruthy();
      }).toPass({ timeout: 5000 });

      const y = box!.y + box!.height / 2;
      const anchorX = box!.x + 100;
      const selection = page.locator('[data-selection]').first();
      const expectSelection = async (left: number, width: number) => {
        await expect(async () => {
          const selectionBox = await selection.boundingBox();
          expect(selectionBox).toBeTruthy();
          expect(Math.abs(selectionBox!.x - left)).toBeLessThanOrEqual(2);
          expect(Math.abs(selectionBox!.width - width)).toBeLessThanOrEqual(2);
        }).toPass({ timeout: 5000 });
      };
      const heading = await page.locator('h1').first().boundingBox();
      expect(heading).toBeTruthy();
      const outsideY = heading!.y + heading!.height / 2;

      await page.mouse.move(anchorX, y);
      await page.mouse.down();
      // One jump from inside to well left of the waveform, as a fast drag does.
      await page.mouse.move(Math.max(box!.x - 150, 1), outsideY);
      await expectSelection(box!.x, 100);
      await page.mouse.up();
      await expectSelection(box!.x, 100);
    });
  });

  test.describe('Custom Playhead (PlayheadWithMarker)', () => {
    test('playback with custom playhead produces no console errors', async ({ page }) => {
      const consoleErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrors.push(msg.text());
        }
      });

      // The second player has the custom playhead (PlayheadWithMarker)
      // Find its Play button — there are two sets of controls
      const playButtons = page.getByRole('button', { name: /Play/ });
      await expect(playButtons.nth(1)).toBeVisible();

      // Start playback on the custom playhead player
      await playButtons.nth(1).click();

      // Let it play briefly
      await page.waitForTimeout(1000);

      // Stop playback
      const stopButtons = page.getByRole('button', { name: /Stop/ });
      await stopButtons.nth(1).click();

      // Check for hook-related errors
      const hookErrors = consoleErrors.filter(
        (e) => e.includes('Rendered more hooks') || e.includes('Rendered fewer hooks')
      );
      expect(hookErrors).toHaveLength(0);
    });
  });

  test.describe('Playback Controls', () => {
    test('play and stop work on default playhead player', async ({ page }) => {
      const playButtons = page.getByRole('button', { name: /Play/ });
      const stopButtons = page.getByRole('button', { name: /Stop/ });

      await expect(playButtons.first()).toBeVisible();

      // Start playback
      await playButtons.first().click();
      await page.waitForTimeout(500);

      // Stop playback
      await stopButtons.first().click();
    });

    // #769: the provider's one animation loop draws the playhead and the
    // progress overlay; they run no loop of their own. Since #688 the time
    // display is the library's AudioPosition, on the same loop.
    test('one provider loop moves the playhead and the progress overlay', async ({ page }) => {
      const player = page.locator('[data-scroll-container]').first();
      await expect(player.locator('canvas').first()).toBeVisible({ timeout: 30000 });
      const playhead = player.locator('[data-playhead]');
      const play = page.getByRole('button', { name: /Play/ }).first();
      const stop = page.getByRole('button', { name: /Stop/ }).first();
      await expect(play).toBeEnabled();

      // Count animation-frame requests and distinct frames from here on.
      await page.evaluate(() => {
        const counter = { calls: 0, frames: 0, last: -1 };
        (window as unknown as { __raf: typeof counter }).__raf = counter;
        const original = window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame = (cb) =>
          original((t) => {
            counter.calls++;
            if (t !== counter.last) {
              counter.frames++;
              counter.last = t;
            }
            cb(t);
          });
      });

      const playheadX = () =>
        playhead.evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41);
      const progressScale = () =>
        player.evaluate((el) => {
          const overlay = Array.from(el.querySelectorAll<HTMLElement>('div')).find((d) =>
            d.style.transform.startsWith('scaleX')
          );
          return overlay ? Number(overlay.style.transform.slice(7, -1)) : -1;
        });

      expect(await playheadX()).toBe(0);
      expect(await progressScale()).toBe(0);

      await play.click();
      await expect(async () => {
        expect(await playheadX()).toBeGreaterThan(5);
        expect(await progressScale()).toBeGreaterThan(0);
      }).toPass({ timeout: 10000 });

      const first = await playheadX();
      await expect(async () => {
        expect(await playheadX()).toBeGreaterThan(first + 5);
      }).toPass({ timeout: 10000 });

      const raf = await page.evaluate(
        () => (window as unknown as { __raf: { calls: number; frames: number } }).__raf
      );
      expect(raf.frames).toBeGreaterThan(10);
      // One per frame: the provider's loop. (Four before #769: the playhead
      // and the overlay had their own; two until #688: the page's own time
      // display.)
      expect(raf.calls / raf.frames).toBeLessThan(1.5);

      await stop.click();
      await expect(async () => {
        expect(await playheadX()).toBe(0);
        expect(await progressScale()).toBe(0);
      }).toPass({ timeout: 5000 });
    });

    // #769: a position asked for before the player has loaded (`?t=8` on this
    // page, from a child's effect) is stored, shown, and is where Play starts.
    // The real media element must not report 0 over it while it loads.
    test('a start position set before the player is ready is kept, and Play starts there', async ({
      page,
      baseURL,
    }) => {
      await page.goto(`${baseURL}/examples/media-element?t=8`);
      const player = page.locator('[data-scroll-container]').first();
      await expect(player.locator('canvas').first()).toBeVisible({ timeout: 30000 });
      const playhead = player.locator('[data-playhead]');
      const timeDisplay = page.getByLabel('Audio position').first();
      const play = page.getByRole('button', { name: /Play/ }).first();
      const stop = page.getByRole('button', { name: /Stop/ }).first();
      const playheadX = () =>
        playhead.evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41);
      const shownSeconds = async () => {
        // hh:mm:ss.uuu, whole seconds
        const [hours, minutes, seconds] = ((await timeDisplay.textContent()) ?? '').split(':');
        return Number(hours) * 3600 + Number(minutes) * 60 + Math.floor(Number(seconds));
      };

      // At rest, before any Play: the cursor and the time display are at 8 s (of 16).
      await expect(timeDisplay).toHaveText('00:00:08.000', { timeout: 10000 });
      let restingX = 0;
      await expect(async () => {
        restingX = await playheadX();
        expect(restingX).toBeGreaterThan(100);
      }).toPass({ timeout: 5000 });

      // Still there after the media element has had time to load and report.
      await page.waitForTimeout(1500);
      expect(await playheadX()).toBe(restingX);
      expect(await shownSeconds()).toBe(8);

      await play.click();
      await expect(async () => {
        expect(await playheadX()).toBeGreaterThan(restingX + 5);
      }).toPass({ timeout: 10000 });
      // It went on from 8 s; it did not start again from 0.
      expect(await shownSeconds()).toBeGreaterThanOrEqual(8);

      // Stop returns the cursor to where playback started (#688): 8 s, not 0.
      await stop.click();
      await expect(async () => {
        expect(Math.abs((await playheadX()) - restingX)).toBeLessThanOrEqual(1);
        expect(await shownSeconds()).toBe(8);
      }).toPass({ timeout: 5000 });
    });

    // #688: the MediaElement provider follows the WebAudio provider's rules.
    test('Stop returns the cursor to where playback started; a seek while stopped stays put', async ({
      page,
    }) => {
      const player = page.locator('[data-scroll-container]').first();
      await expect(player.locator('canvas').first()).toBeVisible({ timeout: 30000 });
      const playhead = player.locator('[data-playhead]');
      const play = page.getByRole('button', { name: /Play/ }).first();
      const stop = page.getByRole('button', { name: /Stop/ }).first();
      const playheadX = () =>
        playhead.evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41);
      let box: { x: number; y: number; width: number; height: number } | null = null;
      await expect(async () => {
        box = await player.boundingBox();
        expect(box).toBeTruthy();
      }).toPass({ timeout: 5000 });
      const y = box!.y + box!.height / 2;

      // A click while stopped moves the cursor there.
      await page.mouse.click(box!.x + 120, y);
      await expect(async () => {
        expect(Math.abs((await playheadX()) - 120)).toBeLessThanOrEqual(1);
      }).toPass({ timeout: 5000 });

      await play.click();
      await expect(async () => {
        expect(await playheadX()).toBeGreaterThan(140);
      }).toPass({ timeout: 10000 });

      await stop.click();
      await expect(async () => {
        expect(Math.abs((await playheadX()) - 120)).toBeLessThanOrEqual(1);
      }).toPass({ timeout: 5000 });
      // It rests there: the media element does not report another position.
      await page.waitForTimeout(600);
      expect(Math.abs((await playheadX()) - 120)).toBeLessThanOrEqual(1);

      // Play again starts from the same place.
      await play.click();
      await expect(async () => {
        expect(await playheadX()).toBeGreaterThan(140);
      }).toPass({ timeout: 10000 });
      expect(await playheadX()).toBeLessThan(400);
      await stop.click();
    });

    // Until 2026-11 the press moved playback at once and no range could be
    // drawn while playing. Nothing is committed before the release now.
    test('during playback a drag draws a range without disturbing playback, and the release plays it until playback stops at its end', async ({
      page,
    }) => {
      const player = page.locator('[data-scroll-container]').first();
      await expect(player.locator('canvas').first()).toBeVisible({ timeout: 30000 });
      const playhead = player.locator('[data-playhead]');
      const selection = player.locator('[data-selection]');
      // The first player's Play/Pause toggle, whatever its name: the page has
      // three players, so a name locator would find another player's button.
      const toggle = page.getByRole('button', { name: /^(Play|Pause)$/ }).first();
      const playheadX = () =>
        playhead.evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41);

      await toggle.click();
      await expect(async () => {
        expect(await playheadX()).toBeGreaterThan(5);
      }).toPass({ timeout: 10000 });
      // Measured after Play was clicked: clicking it may scroll the page.
      let box: { x: number; y: number; width: number; height: number } | null = null;
      await expect(async () => {
        box = await player.boundingBox();
        expect(box).toBeTruthy();
      }).toPass({ timeout: 5000 });
      const y = box!.y + box!.height / 2;

      // Press far ahead and hold: playback stays where it was.
      await page.mouse.move(box!.x + 300, y);
      await page.mouse.down();
      await page.waitForTimeout(400);
      expect(await playheadX()).toBeLessThan(250);
      await expect(selection).toHaveCount(0);

      // The drag is drawn; playback is still the old play.
      await page.mouse.move(box!.x + 420, y, { steps: 4 });
      await page.mouse.move(box!.x + 540, y, { steps: 4 });
      await expect(async () => {
        const selectionBox = await selection.boundingBox();
        expect(selectionBox).toBeTruthy();
        expect(Math.abs(selectionBox!.width - 240)).toBeLessThanOrEqual(2);
      }).toPass({ timeout: 5000 });
      expect(await playheadX()).toBeLessThan(250);

      // The release makes it the selection and plays it from its start...
      await page.mouse.up();
      await expect(async () => {
        const x = await playheadX();
        expect(x).toBeGreaterThanOrEqual(299);
        expect(x).toBeLessThanOrEqual(541);
      }).toPass({ timeout: 3000 });
      await expect(selection).toHaveCount(1);
      // It is playing, not resting at the range's start: the playhead moves on.
      await expect(async () => {
        expect(await playheadX()).toBeGreaterThan(340);
      }).toPass({ timeout: 3000 });
      // ...to its end, where playback stops: the toggle is named Play again.
      await expect(toggle).toHaveAccessibleName('Play', { timeout: 8000 });
    });

    test('during playback a click moves playback there on the release, and Stop returns to it', async ({
      page,
    }) => {
      const player = page.locator('[data-scroll-container]').first();
      await expect(player.locator('canvas').first()).toBeVisible({ timeout: 30000 });
      const playhead = player.locator('[data-playhead]');
      const play = page.getByRole('button', { name: /Play/ }).first();
      const pause = page.getByRole('button', { name: /Pause/ }).first();
      const stop = page.getByRole('button', { name: /Stop/ }).first();
      const playheadX = () =>
        playhead.evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41);

      await play.click();
      await expect(async () => {
        expect(await playheadX()).toBeGreaterThan(5);
      }).toPass({ timeout: 10000 });
      let box: { x: number; y: number; width: number; height: number } | null = null;
      await expect(async () => {
        box = await player.boundingBox();
        expect(box).toBeTruthy();
      }).toPass({ timeout: 5000 });
      const y = box!.y + box!.height / 2;

      await page.mouse.move(box!.x + 300, y);
      await page.mouse.down();
      await page.waitForTimeout(500);
      expect(await playheadX()).toBeLessThan(250);
      await page.mouse.up();

      await expect(async () => {
        expect(await playheadX()).toBeGreaterThanOrEqual(300);
      }).toPass({ timeout: 3000 });
      await expect(page.locator('[data-selection]')).toHaveCount(0);
      await expect(pause).toBeEnabled();

      // Stop returns to where this play began: the click.
      await stop.click();
      await expect(async () => {
        expect(Math.abs((await playheadX()) - 300)).toBeLessThanOrEqual(1);
      }).toPass({ timeout: 5000 });
    });

    test('a source that cannot be loaded is reported', async ({ page, baseURL }) => {
      const warnings: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'warning') warnings.push(msg.text());
      });
      await page.route('**/*.opus', (route) => route.abort());
      await page.goto(`${baseURL}/examples/media-element`);
      await expect(async () => {
        expect(warnings.some((text) => text.includes('Media failed to load'))).toBe(true);
      }).toPass({ timeout: 30000 });
    });

    // #688, part 2: the page's transport is the library's, on the shared hooks.
    test('the speed dropdown lists the speeds and changes the playback rate', async ({ page }) => {
      const speed = page.getByRole('combobox', { name: 'Playback speed' }).first();
      await expect(speed).toBeVisible();
      await expect(speed).toHaveValue('1');
      expect(
        await speed.evaluate((el) => [...(el as HTMLSelectElement).options].map((o) => o.value))
      ).toEqual(['0.5', '0.75', '1', '1.25', '1.5', '2']);

      // The media element is not in the document, so the rate is read from
      // what it does: how fast the position advances against the clock.
      const position = page.getByLabel('Audio position').first();
      await page.getByRole('button', { name: 'Play' }).first().click();
      await expect(position).not.toHaveText('00:00:00.000', { timeout: 10000 });
      await page.waitForTimeout(200);
      const normal = await playbackSpeed(page);
      expect(normal).toBeGreaterThan(0.8);
      expect(normal).toBeLessThan(1.2);

      await speed.selectOption('2');
      await expect(speed).toHaveValue('2');
      await page.waitForTimeout(200);
      const doubled = await playbackSpeed(page);
      expect(doubled).toBeGreaterThan(1.7);
      expect(doubled).toBeLessThan(2.3);
      await page.getByRole('button', { name: 'Stop' }).first().click();
    });

    // Review of #688 part 2: a replaced player (here: the Preserve Pitch
    // toggle recreates it) runs at the speed the user chose, which is what
    // the dropdown goes on showing. Before, it ran at the provider's prop.
    test('the chosen speed survives a replaced player', async ({ page }) => {
      const speed = page.getByRole('combobox', { name: 'Playback speed' }).first();
      const position = page.getByLabel('Audio position').first();
      await speed.selectOption('2');
      await page.getByRole('button', { name: 'Off', exact: true }).first().click();
      await expect(speed).toHaveValue('2');

      await page.getByRole('button', { name: 'Play' }).first().click();
      await expect(position).not.toHaveText('00:00:00.000', { timeout: 10000 });
      await page.waitForTimeout(200);
      const replaced = await playbackSpeed(page);
      expect(replaced).toBeGreaterThan(1.7);
      expect(replaced).toBeLessThan(2.3);
      await page.getByRole('button', { name: 'Stop' }).first().click();
    });

    // #726: Stop is unavailable only while stopped; while paused it is
    // available (it returns the cursor to where playback started).
    test('Stop is unavailable only while stopped; after Pause the cursor stays where it paused', async ({
      page,
    }) => {
      // The first player's Play/Pause toggle (the page has three players).
      const toggle = page.getByRole('button', { name: /^(Play|Pause)$/ }).first();
      const stop = page.getByRole('button', { name: 'Stop' }).first();
      const position = page.getByLabel('Audio position').first();

      await expect(toggle).toHaveAccessibleName('Play');
      await expect(stop).toBeDisabled();

      await toggle.click();
      await expect(toggle).toHaveAccessibleName('Pause');
      await expect(stop).toBeEnabled();
      await expect(position).not.toHaveText('00:00:00.000', { timeout: 10000 });
      await toggle.click();
      await expect(toggle).toHaveAccessibleName('Play');
      await expect(stop).toBeEnabled();
      const paused = await position.textContent();
      expect(paused).not.toBe('00:00:00.000');
      await page.waitForTimeout(300);
      await expect(position).toHaveText(paused ?? '');

      // Stop from the paused state: stopped, so Stop is unavailable again.
      await stop.click();
      await expect(stop).toBeDisabled();
      await expect(toggle).toHaveAccessibleName('Play');
    });

    // The library Play button plays a highlighted range and stops at its end
    // with the cursor back at its start (#688; unit tests only until the page
    // had a button that passes a duration).
    test('Play plays a dragged selection and returns the cursor to its start', async ({ page }) => {
      const player = page.locator('[data-scroll-container]').first();
      await expect(player.locator('canvas').first()).toBeVisible({ timeout: 30000 });
      await player.scrollIntoViewIfNeeded();
      // The first player's Play/Pause toggle (the page has three players).
      const toggle = page.getByRole('button', { name: /^(Play|Pause)$/ }).first();
      const position = page.getByLabel('Audio position').first();
      const playhead = player.locator('[data-playhead]');
      const playheadX = () =>
        playhead.evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41);

      let box: { x: number; y: number; width: number; height: number } | null = null;
      await expect(async () => {
        box = await player.boundingBox();
        expect(box).toBeTruthy();
      }).toPass();
      const y = box!.y + box!.height / 2;
      // Left to right, about one second of audio wide.
      await page.mouse.move(box!.x + 100, y);
      await page.mouse.down();
      await page.mouse.move(box!.x + 130, y, { steps: 5 });
      await page.mouse.move(box!.x + 160, y, { steps: 5 });
      await page.mouse.up();

      // At rest with a range highlighted the playhead is at its start (the same
      // rule as the multitrack view and <daw-editor>).
      const selection = player.locator('[data-selection]');
      await expect(selection).toHaveCount(1);
      await expect(playhead).toHaveCount(1);
      const selectionLeft = () => selection.evaluate((el) => (el as HTMLElement).offsetLeft);
      let startX = 0;
      await expect(async () => {
        startX = await selectionLeft();
        expect(Math.abs(startX - 100)).toBeLessThanOrEqual(2);
        expect(Math.abs((await playheadX()) - startX)).toBeLessThanOrEqual(1);
      }).toPass({ timeout: 5000 });
      const startText = await position.textContent();
      expect(startText).not.toBe('00:00:00.000');

      // During playback the playhead moves through the range.
      await toggle.click();
      await expect(async () => {
        expect(await playheadX()).toBeGreaterThan(startX + 5);
      }).toPass({ timeout: 10000 });

      // It stops by itself at the end of the range: the toggle is named Play again, and the
      // cursor and the playhead are back at the start of the selection, not at its end.
      await expect(toggle).toHaveAccessibleName('Play', { timeout: 15000 });
      await expect(async () => {
        expect(Math.abs((await playheadX()) - startX)).toBeLessThanOrEqual(1);
      }).toPass({ timeout: 5000 });
      await expect(position).toHaveText(startText ?? '');

      // A click collapses the selection: the playhead is where the click was.
      await page.mouse.click(box!.x + 240, y);
      await expect(selection).toHaveCount(0);
      await expect(playhead).toHaveCount(1);
      await expect(async () => {
        expect(Math.abs((await playheadX()) - 240)).toBeLessThanOrEqual(2);
      }).toPass({ timeout: 5000 });
    });
  });
});
