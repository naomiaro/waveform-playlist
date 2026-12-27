import { test, expect, type Page } from '@playwright/test';
import { holdEnter } from './hold-enter';

/**
 * Annotations example tests
 *
 * These tests verify the annotation functionality:
 * - Annotation display and structure
 * - Adding and removing annotations
 * - Editing annotation text and boundaries
 * - Keyboard navigation
 * - Continuous play and link endpoints
 * - JSON import/export
 */

test.describe('Annotations Example', { tag: ['@react', '@annotations'] }, () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/annotations`);
    // Wait for page to load
    await page.waitForSelector('h1:has-text("Annotations")', { timeout: 30000 });
    // Wait for playlist to be ready (track loaded)
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
    // Wait for annotations to load
    await page.waitForSelector('text=f000001', { timeout: 30000 });
  });

  // #686: a row of the list did nothing when clicked.
  test('a click on a row plays its annotation; a click in a field being edited does not', async ({
    page,
  }) => {
    await page.getByRole('checkbox', { name: 'Continuous Play', exact: true }).uncheck();
    const play = page.getByRole('button', { name: 'Play', exact: true });
    const pause = page.getByRole('button', { name: 'Pause', exact: true });
    // Stopped: the one toggle is named Play, no button is named Pause.
    await expect(play).toBeVisible();
    await expect(pause).toHaveCount(0);

    // The page starts with Editable on: the text of a row is a field.
    await page.getByText('But as the riper should by time decease,').click();
    await page.waitForTimeout(500);
    await expect(play).toBeVisible();
    await expect(pause).toHaveCount(0);
    await page.keyboard.press('Escape');

    // The time range of annotation 4 is not a field.
    await page.getByText('0:09.240 - 0:11.920').click();
    await expect(pause).toBeEnabled();
    // Continuous play is off: playback ends with the annotation (2.68 s long).
    await expect(play).toBeEnabled({ timeout: 10000 });
  });

  // #1080: the selection is the user's, the playing highlight is playback's.
  test('the selected annotation stays selected through playback and Stop; the playing row is marked', async ({
    page,
  }) => {
    // Continuous play is on: playback runs on past the clicked annotation.
    await expect(
      page.getByRole('checkbox', { name: 'Continuous Play', exact: true })
    ).toBeChecked();
    const selectedTimes = '0:09.240 - 0:11.920';
    await page.getByText(selectedTimes).click();
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled();

    // The playing row is the one with aria-current. Wait until playback has
    // left the clicked annotation (2.68 s long) and is in a later one.
    const playing = page.locator('[aria-current="true"]').filter({ hasText: ' - ' });
    await expect(async () => {
      await expect(playing).toHaveCount(1);
      await expect(playing).not.toContainText(selectedTimes);
    }).toPass({ timeout: 15000 });

    // A boundary key still acts on the clicked annotation, not on the one
    // the playhead is in: its start moves 10 ms earlier.
    await page.keyboard.press('[');
    await expect(page.getByText('0:09.230 - 0:11.920')).toBeVisible();

    // Stop: nothing is playing, and the selection is still there. The Stop
    // click took focus; the boundary keys act in the list (#723).
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(page.locator('[aria-current="true"]')).toHaveCount(0);
    await page.getByRole('gridcell', { selected: true }).focus();
    await page.keyboard.press('[');
    await expect(page.getByText('0:09.220 - 0:11.920')).toBeVisible();
  });

  // #1084: while paused the mark follows the cursor.
  test('paused, a click on the timeline moves the playing mark to the annotation there', async ({
    page,
  }) => {
    await page.getByText('0:09.240 - 0:11.920').click();
    const playing = page.locator('[aria-current="true"]').filter({ hasText: ' - ' });
    await expect(playing).toContainText('0:09.240 - 0:11.920');
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(playing).toContainText('0:09.240 - 0:11.920');

    const boxes = page.locator('[role="option"]');
    await boxes.nth(4).scrollIntoViewIfNeeded();
    const box = (await boxes.nth(4).boundingBox())!;
    const row = (await page.locator('[data-track-row]').first().boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, row.y + row.height / 2);
    await expect(playing).toHaveCount(1);
    await expect(playing).toContainText('f000005');
    await expect(boxes.nth(4)).toHaveAttribute('aria-current', 'true');

    // The click selected the track, whose controls carry aria-current too.
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(playing).toHaveCount(0);
    await expect(boxes.nth(4)).not.toHaveAttribute('aria-current', 'true');
  });

  test.describe('Page Structure', () => {
    test('displays annotations with text content', async ({ page }) => {
      // Check for annotation text content (Shakespeare sonnet lines)
      await expect(page.getByText('From fairest creatures we desire increase,')).toBeVisible();
      await expect(page.getByText("That thereby beauty's rose might never die,")).toBeVisible();
    });

    test('displays annotation IDs', async ({ page }) => {
      // Annotations have IDs like f000001, f000002, etc.
      await expect(page.getByText('f000001').first()).toBeVisible();
      await expect(page.getByText('f000002').first()).toBeVisible();
    });

    test('displays annotation timestamps', async ({ page }) => {
      // Check for timestamp separators (annotations show time ranges)
      const timeSeparators = page.getByText(' - ');
      const count = await timeSeparators.count();
      expect(count).toBeGreaterThan(0);
    });

    test('has multiple annotations loaded', async ({ page }) => {
      // Count annotation IDs (f000001 through f000015)
      const annotationIds = page.locator('text=/f00000[1-9]|f00001[0-5]/');
      const count = await annotationIds.count();
      expect(count).toBeGreaterThanOrEqual(10);
    });
  });

  test.describe('Annotation Controls', () => {
    test('each annotation has action buttons', async ({ page }) => {
      // Check for action buttons (−, +, ✂, 🗑)
      const minusButtons = page.getByRole('button', { name: '−' });
      const plusButtons = page.getByRole('button', { name: '+' });
      const splitButtons = page.getByRole('button', { name: '✂' });
      const deleteButtons = page.getByRole('button', { name: '🗑' });

      await expect(async () => {
        expect(await minusButtons.count()).toBeGreaterThan(0);
        expect(await plusButtons.count()).toBeGreaterThan(0);
        expect(await splitButtons.count()).toBeGreaterThan(0);
        expect(await deleteButtons.count()).toBeGreaterThan(0);
      }).toPass({ timeout: 5000 });
    });

    test('annotation boundaries are draggable', async ({ page }) => {
      // Each annotation has two edge handles (start and end); the page starts
      // with Editable on.
      const options = page
        .getByRole('listbox', { name: 'Annotations', exact: true })
        .getByRole('option');
      await expect(async () => {
        const boxes = await options.count();
        expect(boxes).toBeGreaterThan(0);
        await expect(page.locator('[data-scroll-container] [data-edge]')).toHaveCount(boxes * 2);
      }).toPass();
    });
  });

  // #704 close-out: an edge drag is shown through the provider's preview and
  // reported once, on release.
  test.describe('Dragging an annotation edge', () => {
    // The right edge of the box labelled `id`: the first handle to the right
    // of its label.
    const rightEdgeOf = async (page: Page, id: string) => {
      const container = page.locator('[data-scroll-container]');
      const label = container.getByText(id, { exact: true });
      await expect(label).toBeVisible();
      const labelBox = await label.boundingBox();
      expect(labelBox).toBeTruthy();
      const centre = labelBox!.x + labelBox!.width / 2;
      const boxes = await container.locator('[data-edge]').evaluateAll((elements) =>
        elements.map((element) => {
          const rect = element.getBoundingClientRect();
          return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, height: rect.height };
        })
      );
      const edges = boxes.filter((b) => b.x > centre).sort((a, b) => a.x - b.x);
      expect(edges.length).toBeGreaterThan(0);
      return edges[0];
    };
    // "0:09.240 - 0:11.920" from the list row of an annotation.
    const timesOf = async (page: Page, id: string) => {
      // The id is the label of the box too; the list comes after the waveform.
      const row = page.getByText(id, { exact: true }).last().locator('xpath=..');
      const text = ((await row.textContent()) ?? '').replace(id, '');
      const match = text.match(/(\d+:\d{2}\.\d{3})\s*-\s*(\d+:\d{2}\.\d{3})/);
      expect(match, 'times in "' + text + '"').toBeTruthy();
      return { start: match![1], end: match![2] };
    };
    const pressAndMove = async (page: Page, from: { x: number; y: number }, distance: number) => {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      for (let i = 1; i <= 12; i++) {
        await page.mouse.move(from.x + (distance * i) / 12, from.y);
        await page.waitForTimeout(30);
      }
    };

    test.beforeEach(async ({ page }) => {
      await expect(page.locator('[data-scroll-container] [data-edge]')).toHaveCount(30);
    });

    test('the list and the linked neighbour follow the drag, and keep it on release', async ({
      page,
    }) => {
      const before = await timesOf(page, 'f000004');
      const start = await rightEdgeOf(page, 'f000004');

      await pressAndMove(page, start, -40);

      // Still held: the list already shows the new time, and the linked
      // neighbour's start with it.
      let during = before;
      await expect(async () => {
        during = await timesOf(page, 'f000004');
        expect(during.end).not.toBe(before.end);
        expect((await timesOf(page, 'f000005')).start).toBe(during.end);
      }).toPass({ timeout: 5000 });

      await page.mouse.up();

      await expect(async () => {
        const moved = await rightEdgeOf(page, 'f000004');
        expect(Math.abs(start.x - moved.x - 40)).toBeLessThanOrEqual(2);
        expect((await timesOf(page, 'f000004')).end).toBe(during.end);
        expect((await timesOf(page, 'f000005')).start).toBe(during.end);
      }).toPass({ timeout: 5000 });
    });

    test('Escape puts back every annotation the drag moved', async ({ page }) => {
      const four = await timesOf(page, 'f000004');
      const five = await timesOf(page, 'f000005');
      const start = await rightEdgeOf(page, 'f000004');

      await pressAndMove(page, start, -40);
      await expect(async () => {
        expect((await timesOf(page, 'f000005')).start).not.toBe(five.start);
      }).toPass({ timeout: 5000 });

      await page.keyboard.press('Escape');
      await page.mouse.up();

      await expect(async () => {
        expect(await timesOf(page, 'f000004')).toEqual(four);
        expect(await timesOf(page, 'f000005')).toEqual(five);
        const back = await rightEdgeOf(page, 'f000004');
        expect(Math.abs(start.x - back.x)).toBeLessThanOrEqual(1);
      }).toPass({ timeout: 5000 });
    });

    // #1099: 192 ticks to a beat with the Tone.js adapter, at its 120 bpm.
    test('a list in ticks is edited in ticks, by a drag and by a key', async ({ page }) => {
      const TICKS_PER_SECOND = 384;
      const inTicks = (id: string, startTick: number, endTick: number) => ({
        id,
        start: startTick / TICKS_PER_SECOND,
        end: endTick / TICKS_PER_SECOND,
        startTick,
        endTick,
        lines: [id],
      });
      await page.locator('input[type="file"][accept*="json"]').setInputFiles({
        name: 'ticks.json',
        mimeType: 'application/json',
        buffer: Buffer.from(
          JSON.stringify([inTicks('verse', 768, 1536), inTicks('chorus', 1536, 2304)])
        ),
      });
      await expect(page.locator('[data-scroll-container] [data-edge]')).toHaveCount(4);
      expect(await timesOf(page, 'verse')).toEqual({ start: '0:02.000', end: '0:04.000' });
      /** The whole tick a time shown is, to the millisecond. */
      const tickOf = (time: string) => {
        const [minutes, seconds] = time.split(':').map(Number);
        const ticks = (minutes * 60 + seconds) * TICKS_PER_SECOND;
        // Half a millisecond is a fifth of a tick.
        expect(Math.abs(ticks - Math.round(ticks)), time).toBeLessThan(0.2);
        return Math.round(ticks);
      };

      // 1024 samples a pixel at 48000: 40 px are 327.68 ticks.
      await pressAndMove(page, await rightEdgeOf(page, 'verse'), -40);
      await page.mouse.up();
      let dragged = 0;
      await expect(async () => {
        const { end } = await timesOf(page, 'verse');
        expect((await timesOf(page, 'chorus')).start).toBe(end);
        dragged = tickOf(end);
        expect(Math.abs(1536 - dragged - 328)).toBeLessThanOrEqual(9);
      }).toPass({ timeout: 5000 });

      // 10 ms are 3.84 ticks: the key moves the edge by 4.
      const boxes = page.getByRole('listbox', { name: 'Annotations', exact: true });
      await boxes.getByRole('option').first().focus();
      await page.keyboard.press('Home');
      await page.keyboard.press('Shift+BracketRight');
      await expect(async () => {
        const { end } = await timesOf(page, 'verse');
        expect(tickOf(end)).toBe(dragged + 4);
        expect((await timesOf(page, 'chorus')).start).toBe(end);
      }).toPass({ timeout: 5000 });
    });
  });

  test.describe('Toolbar Controls', () => {
    test('add annotation button exists', async ({ page }) => {
      const addButton = page.getByRole('button', { name: '+ Add Annotation' });
      await expect(addButton).toBeVisible();
    });

    test('download JSON button exists', async ({ page }) => {
      const downloadButton = page.getByRole('button', { name: 'Download JSON' });
      await expect(downloadButton).toBeVisible();
    });

    test('upload JSON button exists', async ({ page }) => {
      const uploadButton = page.getByRole('button', { name: 'Upload JSON' });
      await expect(uploadButton).toBeVisible();
    });

    test('clear all button exists', async ({ page }) => {
      const clearButton = page.getByRole('button', { name: 'Clear All' });
      await expect(clearButton).toBeVisible();
    });
  });

  test.describe('Checkboxes', () => {
    test('automatic scroll checkbox exists and is checked', async ({ page }) => {
      const checkbox = page.getByRole('checkbox', { name: 'Automatic Scroll' });
      await expect(checkbox).toBeVisible();
      await expect(checkbox).toBeChecked();
    });

    test('continuous play checkbox exists and is checked', async ({ page }) => {
      const checkbox = page.getByRole('checkbox', { name: 'Continuous Play' });
      await expect(checkbox).toBeVisible();
      await expect(checkbox).toBeChecked();
    });

    test('link endpoints checkbox exists and is checked', async ({ page }) => {
      const checkbox = page.getByRole('checkbox', { name: 'Link Endpoints' });
      await expect(checkbox).toBeVisible();
      await expect(checkbox).toBeChecked();
    });

    test('editable annotations checkbox exists and is checked', async ({ page }) => {
      const checkbox = page.getByRole('checkbox', { name: 'Editable Annotations' });
      await expect(checkbox).toBeVisible();
      await expect(checkbox).toBeChecked();
    });

    test('can toggle continuous play', async ({ page }) => {
      const checkbox = page.getByRole('checkbox', { name: 'Continuous Play' });

      await checkbox.uncheck();
      await expect(checkbox).not.toBeChecked();

      await checkbox.check();
      await expect(checkbox).toBeChecked();
    });

    test('can toggle link endpoints', async ({ page }) => {
      const checkbox = page.getByRole('checkbox', { name: 'Link Endpoints' });

      await checkbox.uncheck();
      await expect(checkbox).not.toBeChecked();

      await checkbox.check();
      await expect(checkbox).toBeChecked();
    });
  });

  test.describe('Playback Controls', () => {
    test('play/pause toggle and stop buttons exist', async ({ page }) => {
      // Stopped: the toggle is named Play; there is no separate Pause button.
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Pause' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
    });

    test('rewind and fast forward buttons exist', async ({ page }) => {
      await expect(page.getByRole('button', { name: 'Rewind' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Fast Forward' })).toBeVisible();
    });

    test('play button starts playback', async ({ page }) => {
      await page.getByRole('button', { name: 'Play' }).click();
      await page.waitForTimeout(200);

      // Time display should advance
      const timeDisplay = page.getByText(/^\d{2}:\d{2}:\d{2}\.\d{3}$/);
      const time = await timeDisplay.textContent();
      expect(time).not.toBe('00:00:00.000');

      await page.getByRole('button', { name: 'Stop' }).click();
    });
  });

  test.describe('Annotation Actions', () => {
    test('split button is clickable', async ({ page }) => {
      // Click split on first annotation - verify it doesn't error
      const splitButton = page.getByRole('button', { name: '✂' }).first();
      await expect(splitButton).toBeVisible();
      await splitButton.click();

      // Page should still be functional after split
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
    });

    test('plus button is clickable', async ({ page }) => {
      // Click + to adjust annotation
      const plusButton = page.getByRole('button', { name: '+' }).first();
      await expect(plusButton).toBeVisible();
      await plusButton.click();

      // Page should still be functional
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
    });

    test('minus button is clickable', async ({ page }) => {
      // Click - to adjust annotation
      const minusButton = page.getByRole('button', { name: '−' }).first();
      await expect(minusButton).toBeVisible();
      await minusButton.click();

      // Page should still be functional
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
    });

    test('delete button removes annotation', async ({ page }) => {
      // Count annotations before
      const deleteButtons = page.getByRole('button', { name: '🗑' });
      const countBefore = await deleteButtons.count();

      // Click delete on first annotation
      await deleteButtons.first().click();

      // Wait for delete
      await page.waitForTimeout(100);

      // Should have one fewer annotation
      const countAfter = await page.getByRole('button', { name: '🗑' }).count();
      expect(countAfter).toBe(countBefore - 1);
    });
  });

  test.describe('Keyboard Shortcuts', { tag: '@accessibility' }, () => {
    test('Space toggles play/pause', async ({ page }) => {
      const timeDisplay = page.getByText(/^\d{2}:\d{2}:\d{2}\.\d{3}$/);

      // Use Play button for reliable AudioContext init
      await page.getByRole('button', { name: 'Play' }).click();

      // Wait for time to advance (tolerates AudioContext init delay)
      await expect(async () => {
        const time = await timeDisplay.textContent();
        expect(time).not.toBe('00:00:00.000');
      }).toPass({ timeout: 10000 });

      // Press Space to pause (tests keyboard shortcut after audio init)
      await page.keyboard.press('Space');
    });

    test('A key adds annotation at playhead', async ({ page }) => {
      const boxes = page
        .getByRole('listbox', { name: 'Annotations', exact: true })
        .getByRole('option');
      await expect(boxes.first()).toBeVisible();
      const annotationsBefore = await boxes.count();

      // The page's annotations fill the timeline, so A finds no gap until one
      // is made: unlink the endpoints, then move the first annotation's end
      // 0.6 s earlier with the boundary key (10 ms a press; the page needs
      // 0.5 s for a new annotation).
      await page.getByRole('checkbox', { name: 'Link Endpoints', exact: true }).uncheck();
      await boxes.first().focus();
      await page.keyboard.press('Home');
      await expect(boxes.first()).toHaveAttribute('aria-selected', 'true');
      for (let i = 0; i < 60; i++) await page.keyboard.press('Shift+BracketLeft');

      // The playhead is at 0; A adds in the next gap after it. The lane does
      // not take A, so it reaches the page's own listener.
      await page.keyboard.press('a');

      await expect(boxes).toHaveCount(annotationsBefore + 1);
      // The page labels a box with its id; the new one fills the gap.
      await expect(boxes.nth(1)).toHaveAccessibleName(
        /^annotation_[0-9a-f-]{36} 0:02\.080–0:02\.680$/
      );
    });
  });

  test.describe('Time Format', () => {
    test('time format dropdown exists', async ({ page }) => {
      const dropdown = page.getByRole('combobox', { name: 'Time format selection' });
      await expect(dropdown).toBeVisible();
    });

    test('can change time format', async ({ page }) => {
      const dropdown = page.getByRole('combobox', { name: 'Time format selection' });

      // Change to seconds format
      await dropdown.selectOption('seconds');
      await expect(dropdown).toHaveValue('seconds');

      // Change back to milliseconds
      await dropdown.selectOption('hh:mm:ss + milliseconds');
    });
  });

  test.describe('Master Volume', () => {
    test('master volume slider exists', async ({ page }) => {
      const slider = page.getByRole('slider', { name: 'Master Volume' });
      await expect(slider).toBeVisible();
    });

    test('master volume defaults to 100', async ({ page }) => {
      const slider = page.getByRole('slider', { name: 'Master Volume' });
      await expect(slider).toHaveValue('100');
    });
  });

  test.describe('Track Controls', () => {
    test('track has mute and solo buttons', async ({ page }) => {
      await expect(page.getByRole('button', { name: 'Mute' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Solo' })).toBeVisible();
    });

    test('track name is displayed', async ({ page }) => {
      await expect(page.getByText('Sonnet', { exact: true })).toBeVisible();
    });
  });

  test.describe('Selection Inputs', () => {
    test('start and end selection inputs exist', async ({ page }) => {
      const startInput = page.getByRole('textbox', { name: 'Start of audio selection' });
      const endInput = page.getByRole('textbox', { name: 'End of audio selection' });

      await expect(startInput).toBeVisible();
      await expect(endInput).toBeVisible();
    });

    test('selection inputs default to 00:00:00.000', async ({ page }) => {
      const startInput = page.getByRole('textbox', { name: 'Start of audio selection' });
      const endInput = page.getByRole('textbox', { name: 'End of audio selection' });

      await expect(startInput).toHaveValue('00:00:00.000');
      await expect(endInput).toHaveValue('00:00:00.000');
    });

    // #717: '1.5' typed in an hh:mm:ss.uuu field became 00:00:00.000.
    test('a time typed in a shorter form sets the selection edge', async ({ page }) => {
      const startInput = page.getByRole('textbox', { name: 'Start of audio selection' });
      const endInput = page.getByRole('textbox', { name: 'End of audio selection' });

      await endInput.fill('3.25');
      await endInput.press('Enter');
      await expect(endInput).toHaveValue('00:00:03.250');

      await startInput.fill('1.5');
      await startInput.press('Enter');
      await expect(startInput).toHaveValue('00:00:01.500');
      await expect(endInput).toHaveValue('00:00:03.250');

      await endInput.fill('0:04');
      await endInput.press('Enter');
      await expect(endInput).toHaveValue('00:00:04.000');
    });

    // #815: text that is not a time moved the edge to 0.
    test('text that is not a time leaves the selection as it was', async ({ page }) => {
      const startInput = page.getByRole('textbox', { name: 'Start of audio selection' });
      const endInput = page.getByRole('textbox', { name: 'End of audio selection' });
      await endInput.fill('00:00:03.250');
      await endInput.press('Enter');
      await startInput.fill('00:00:01.500');
      await startInput.press('Enter');
      await expect(startInput).toHaveValue('00:00:01.500');

      for (const text of ['abc', '00:75:00', '-1', '']) {
        await startInput.fill(text);
        await startInput.press('Enter');
        await expect(startInput).toHaveValue(text);
        await expect(startInput).toHaveAttribute('aria-invalid', 'true');
        await expect(endInput).toHaveValue('00:00:03.250');
        await startInput.press('Escape');
        await expect(startInput).toHaveValue('00:00:01.500');
      }
    });

    test('Enter keeps the focus, and a text that is not a time stays with its message', async ({
      page,
    }) => {
      const startInput = page.getByRole('textbox', { name: 'Start of audio selection' });
      const endInput = page.getByRole('textbox', { name: 'End of audio selection' });
      const message = page.getByRole('alert').filter({ hasText: 'Not a time' });

      await endInput.fill('3');
      await endInput.press('Enter');
      await expect(endInput).toBeFocused();
      await expect(endInput).toHaveValue('00:00:03.000');

      await startInput.fill('soon');
      await startInput.press('Tab');
      await expect(endInput).toBeFocused();
      await expect(startInput).toHaveValue('soon');
      await expect(message).toHaveText('Not a time. Write it like 00:01:23.500');
      await expect(startInput).toHaveAccessibleDescription(
        'Not a time. Write it like 00:01:23.500'
      );

      await startInput.fill('1');
      await expect(message).toHaveCount(0);
      await startInput.press('Enter');
      await expect(startInput).toBeFocused();
      await expect(startInput).toHaveValue('00:00:01.000');
    });

    // A press takes the focus out of the input, which refuses the text: the
    // message must not move the button before the release makes the click.
    test('a button below or beside the input is clicked right after a text that is not a time', async ({
      page,
    }) => {
      const startInput = page.getByRole('textbox', { name: 'Start of audio selection' });
      const message = page.getByRole('alert').filter({ hasText: 'Not a time' });
      // The input in its box, then one button beside it and one under both.
      await startInput.evaluate((input) => {
        const field = input.parentElement!;
        field.dataset.testid = 'field';
        const make = (name: string) => {
          const button = document.createElement('button');
          button.textContent = name;
          button.addEventListener('click', () => (button.dataset.clicked = 'yes'));
          return button;
        };
        field.after(make('Beside'));
        input.closest('div')!.parentElement!.after(make('Below'));
      });
      const field = page.getByTestId('field');
      const before = await field.boundingBox();

      for (const name of ['Beside', 'Below']) {
        const button = page.getByRole('button', { name, exact: true });
        await button.scrollIntoViewIfNeeded();
        await startInput.fill('soon');
        const box = (await button.boundingBox())!;
        // The top edge: the first to leave the pointer when the button moves down.
        await page.mouse.move(box.x + box.width / 2, box.y + 2);
        await page.mouse.down();
        await expect(message).toHaveText('Not a time. Write it like 00:01:23.500');
        await page.mouse.up();
        await expect(button).toHaveAttribute('data-clicked', 'yes');
        const during = (await field.boundingBox())!;
        expect(during.width).toBeCloseTo(before!.width, 1);
        expect(during.height).toBeCloseTo(before!.height, 1);
        await startInput.press('Escape');
        await expect(message).toHaveCount(0);
        const after = (await field.boundingBox())!;
        expect(after.width).toBeCloseTo(before!.width, 1);
        expect(after.height).toBeCloseTo(before!.height, 1);
      }
    });

    test('the message fits the space that is kept for it, on however many lines', async ({
      page,
    }) => {
      const startInput = page.getByRole('textbox', { name: 'Start of audio selection' });
      // One width in every browser, in which the message needs two lines.
      await startInput.evaluate((el) => (el.style.width = '150px'));
      await startInput.fill('soon');
      await startInput.press('Enter');
      const message = startInput.locator('xpath=..').getByRole('alert');
      const input = (await startInput.boundingBox())!;
      const text = (await message.boundingBox())!;
      const space = (await message.locator('..').boundingBox())!;
      expect(text.width).toBeLessThanOrEqual(input.width);
      expect(text.y).toBeGreaterThanOrEqual(input.y + input.height);
      expect(space.height).toBeCloseTo(text.height, 0);
      // Two lines here: a space of one line would be too low.
      const fontSize = await message.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(text.height).toBeGreaterThan(2 * fontSize);

      // The kept text itself is never drawn.
      const reserved = message.locator('..');
      expect(await reserved.evaluate((el) => getComputedStyle(el, '::before').visibility)).toBe(
        'hidden'
      );

      // In a toolbar that does not wrap its text, the message still does.
      await startInput.evaluate((el) => (el.closest('div')!.style.whiteSpace = 'nowrap'));
      expect(await message.boundingBox()).toEqual(text);
      expect(await reserved.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(
        Math.ceil(input.width)
      );

      // A word wider than the input, as a translation can have, breaks.
      const wide = await message.evaluate((el) => {
        const word = 'Zeitangabe'.repeat(12);
        el.textContent = word;
        el.parentElement!.dataset.message = word;
        return [el, el.parentElement!].map((box) => box.scrollWidth);
      });
      expect(Math.max(...wide)).toBeLessThanOrEqual(Math.ceil(input.width));
      const kept = (await message.locator('..').boundingBox())!;
      expect(kept.height).toBeCloseTo((await message.boundingBox())!.height, 0);
      expect(kept.height).toBeGreaterThan(text.height);
      expect((await startInput.boundingBox())!.width).toBe(input.width);
    });

    test('a held Enter sets the time and stays in the input; on the button beside it adds one annotation', async ({
      page,
    }) => {
      const startInput = page.getByRole('textbox', { name: 'Start of audio selection' });
      const endInput = page.getByRole('textbox', { name: 'End of audio selection' });
      const rows = page
        .getByRole('grid', { name: 'Annotations', exact: true })
        .getByRole('gridcell');
      // The annotations fill the audio: taking two out makes room for one.
      for (let i = 0; i < 2; i++) await rows.nth(1).getByRole('button', { name: '🗑' }).click();
      const before = await rows.count();
      await endInput.fill('3');
      await holdEnter(page);
      await expect(endInput).toBeFocused();
      await expect(endInput).toHaveValue('00:00:03.000');
      expect(await rows.count()).toBe(before);

      await startInput.fill('soon');
      await page.getByRole('button', { name: '+ Add Annotation' }).focus();
      await holdEnter(page);
      await expect(rows).toHaveCount(before + 1);
      await expect(startInput).toHaveValue('soon');
    });

    test('Enter in a selection input does not submit a form around it', async ({ page }) => {
      const startInput = page.getByRole('textbox', { name: 'Start of audio selection' });
      // The page has no form: put one around the group of the two inputs, with
      // a plain input to show that Enter does submit this form.
      await startInput.evaluate((input) => {
        const group = input.closest('div')!;
        const form = document.createElement('form');
        form.dataset.submits = '0';
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          form.dataset.submits = String(Number(form.dataset.submits) + 1);
        });
        group.before(form);
        form.append(group);
        form.insertAdjacentHTML('beforeend', '<input aria-label="Plain"><button>Go</button>');
      });
      const form = page.locator('form[data-submits]');

      await startInput.press('Enter');
      await startInput.fill('soon');
      await startInput.press('Enter');
      await startInput.fill('0');
      await holdEnter(page);
      await expect(startInput).toHaveValue('00:00:00.000');
      // One submit, from the plain input: the ones before would be counted too.
      await page.getByRole('textbox', { name: 'Plain' }).press('Enter');
      await expect(form).toHaveAttribute('data-submits', '1');
    });

    // #825: a start typed after the end was shown in order, and the cursor
    // went to the far end of the range (the position read 00:00:05.000).
    test('a start typed after the end: the cursor goes to the start of the range', async ({
      page,
    }) => {
      const startInput = page.getByRole('textbox', { name: 'Start of audio selection' });
      const endInput = page.getByRole('textbox', { name: 'End of audio selection' });
      const position = page.getByLabel('Audio position').first();

      await endInput.fill('3');
      await endInput.press('Enter');
      await startInput.fill('1');
      await startInput.press('Enter');
      await startInput.fill('5');
      await startInput.press('Enter');

      await expect(startInput).toHaveValue('00:00:03.000');
      await expect(endInput).toHaveValue('00:00:05.000');
      await expect(position).toHaveText('00:00:03.000');
    });
  });

  test.describe('Documentation', () => {
    test('keyboard shortcuts documentation is visible', async ({ page }) => {
      await expect(page.getByRole('heading', { name: 'Keyboard Shortcuts' })).toBeVisible();
      await expect(page.getByText('Add new annotation at playhead')).toBeVisible();
      await expect(page.getByText('Select previous annotation')).toBeVisible();
      await expect(page.getByText('Select next annotation')).toBeVisible();
    });

    test('features documentation is visible', async ({ page }) => {
      await expect(page.getByRole('heading', { name: 'Features' })).toBeVisible();
      await expect(page.getByText('Toggle to enable/disable annotation editing')).toBeVisible();
    });
  });

  // #723: the annotation keys belong to the lane (a listbox) and the list (a
  // grid), and act only while focus is in one of them.
  test.describe('the lane and the list are keyboard widgets', () => {
    test('the lane: one Tab stop; the first arrow selects the focused box, the next moves on', async ({
      page,
    }) => {
      const lane = page.getByRole('listbox', { name: 'Annotations', exact: true });
      const options = lane.getByRole('option');
      await expect(options.first()).toHaveAttribute('tabindex', '0');
      await expect(options.nth(1)).toHaveAttribute('tabindex', '-1');
      await expect(options.first()).toHaveAttribute('aria-selected', 'false');

      await options.first().focus();
      await page.keyboard.press('ArrowRight');
      await expect(options.first()).toHaveAttribute('aria-selected', 'true');
      await expect(options.first()).toBeFocused();

      await page.keyboard.press('ArrowRight');
      await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
      await expect(options.nth(1)).toBeFocused();
      await expect(options.nth(1)).toHaveAttribute('tabindex', '0');

      // The list follows the selection: its Tab stop moves, focus does not.
      const cells = page
        .getByRole('grid', { name: 'Annotations', exact: true })
        .getByRole('gridcell');
      await expect(cells.nth(1)).toHaveAttribute('aria-selected', 'true');
      await expect(cells.nth(1)).toHaveAttribute('tabindex', '0');

      // Escape deselects; focus and the Tab stop stay on the box.
      await page.keyboard.press('Escape');
      await expect(options.nth(1)).toHaveAttribute('aria-selected', 'false');
      await expect(options.nth(1)).toBeFocused();
      await expect(options.nth(1)).toHaveAttribute('tabindex', '0');
    });

    test('the lane boxes are named by their label and time range, and their handles take no focus', async ({
      page,
    }) => {
      const lane = page.getByRole('listbox', { name: 'Annotations', exact: true });
      await expect(lane.getByRole('option').first()).toHaveAccessibleName(/0:00\.000–0:/);
      // Nothing in the lane is a Tab stop but its one option.
      await expect(lane.locator('[tabindex="0"]')).toHaveCount(1);
    });

    test('a key with focus outside both widgets does nothing', async ({ page }) => {
      const options = page
        .getByRole('listbox', { name: 'Annotations', exact: true })
        .getByRole('option');
      await options.first().focus();
      await page.keyboard.press('ArrowRight');
      await expect(options.first()).toHaveAttribute('aria-selected', 'true');

      await page.getByRole('heading', { name: 'Annotations', level: 1 }).click();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Escape');
      await expect(options.first()).toHaveAttribute('aria-selected', 'true');
      await expect(options.nth(1)).toHaveAttribute('aria-selected', 'false');
    });

    test('the list: arrows move between rows; F2 enters a row, Escape returns to it', async ({
      page,
    }) => {
      const cells = page
        .getByRole('grid', { name: 'Annotations', exact: true })
        .getByRole('gridcell');
      await expect(cells.first()).toHaveAttribute('tabindex', '0');
      await cells.first().focus();
      await page.keyboard.press('ArrowDown');
      await expect(cells.first()).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press('ArrowDown');
      await expect(cells.nth(1)).toHaveAttribute('aria-selected', 'true');
      await expect(cells.nth(1)).toBeFocused();

      // The row's fields and buttons are out of the Tab order until F2.
      const field = cells.nth(1).locator('[contenteditable="true"]').first();
      await expect(field).toHaveAttribute('tabindex', '-1');
      await page.keyboard.press('F2');
      await expect(field).toBeFocused();
      await expect(field).toHaveAttribute('tabindex', '0');
      // A key in the field is the field's: the selection stays.
      await page.keyboard.press('ArrowDown');
      await expect(cells.nth(1)).toHaveAttribute('aria-selected', 'true');

      await page.keyboard.press('Escape');
      await expect(cells.nth(1)).toBeFocused();
      await expect(field).toHaveAttribute('tabindex', '-1');
    });

    test('the list: an edited id keeps focus in its row, after Enter and after Tab', async ({
      page,
    }) => {
      const cells = page
        .getByRole('grid', { name: 'Annotations', exact: true })
        .getByRole('gridcell');
      // The second row, selected: the first is the Tab stop when none is.
      const cell = cells.nth(1);
      const idField = cell.locator('[contenteditable="true"]').first();
      await cell.focus();
      await page.keyboard.press('ArrowDown');
      await expect(cell).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press('F2');
      await expect(idField).toBeFocused();
      // F2 puts the caret at the start of the id.
      await page.keyboard.type('x');
      await page.keyboard.press('Enter');
      await expect(cell).toHaveAttribute('data-annotation-id', 'xf000002');
      await expect(cell).toBeFocused();
      await expect(cell).toHaveAttribute('aria-selected', 'true');
      await expect(cell).toHaveAttribute('tabindex', '0');

      await page.keyboard.press('F2');
      await page.keyboard.type('y');
      await page.keyboard.press('Tab');
      await expect(cell).toHaveAttribute('data-annotation-id', 'yxf000002');
      const buttons = cell.getByRole('button');
      await expect(buttons.first()).toBeFocused();
      // The row is still entered: the next Tab goes on through it.
      await expect(buttons.first()).toHaveAttribute('tabindex', '0');
      await page.keyboard.press('Tab');
      await expect(buttons.nth(1)).toBeFocused();

      await cell.focus();
      await page.keyboard.press('ArrowDown');
      await expect(cells.nth(2)).toBeFocused();
    });

    test('the list: an action button clicked straight from an edited id runs its action', async ({
      page,
    }) => {
      const cells = page
        .getByRole('grid', { name: 'Annotations', exact: true })
        .getByRole('gridcell');
      const cell = cells.first();
      const count = await cells.count();
      await cell.focus();
      await page.keyboard.press('F2');
      await page.keyboard.type('x');
      await cell.getByRole('button', { name: '✂' }).click();
      await expect(cell).toHaveAttribute('data-annotation-id', /^xf000001/);
      await expect(cells).toHaveCount(count + 1);
    });
  });
});
