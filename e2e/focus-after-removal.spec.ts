import { test, expect, type Page } from '@playwright/test';
import { addTimedMicrophone } from './timed-microphone';

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/**
 * #1115: a track that is removed with the focus in its controls passes it to
 * the same control of the next track, else of the previous one, else to the
 * timeline, and never to <body>. The unit tests of both editors cover the
 * cases; these run the browser's own focus, its key repeat and its scrolling,
 * and the custom rows, whose slots happy-dom does not follow.
 */

/** The spoken name of what has the focus, through open shadow roots; `BODY` when nothing has. */
const focused = (page: Page) =>
  page.evaluate(() => {
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
    if (!at || at === document.body) return 'BODY';
    return at.getAttribute('aria-label') ?? at.textContent!.trim();
  });

/** Removes the first track without a press: `click()` in the page moves no focus. */
const removeFirstTrack = (page: Page) =>
  page
    .getByRole('button', { name: /^Remove track / })
    .first()
    .evaluate((button: HTMLElement) => button.click());

/** Enter held down: the first press and what the keyboard repeats after it. */
async function holdEnter(page: Page): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await page.keyboard.down('Enter');
    await page.waitForTimeout(40);
  }
  await page.keyboard.up('Enter');
}

test.describe(
  'The focus after a track is removed in React',
  { tag: ['@react', '@accessibility'] },
  () => {
    test('one held Enter on Remove takes one track, and the next Remove has the focus', async ({
      page,
      baseURL,
    }) => {
      await page.goto(`${baseURL}/examples/effects`);
      await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
      const names = () => page.locator('[data-track-name]').allTextContents();
      const [first, second, ...rest] = await names();
      await page.getByRole('button', { name: `Remove track ${first}` }).focus();
      await holdEnter(page);
      expect(await names()).toEqual([second, ...rest]);
      expect(await focused(page)).toBe(`Remove track ${second}`);
      const mark = page.locator('[aria-current="true"]');
      await expect(mark).toHaveCount(0);
      // The next press is a new one.
      await page.keyboard.press('Enter');
      await expect.poll(names).toEqual(rest);
      expect(await focused(page)).toBe(`Remove track ${rest[0]}`);
    });

    test('from the last track it goes to the one before it', async ({ page, baseURL }) => {
      await page.goto(`${baseURL}/examples/effects`);
      await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
      const names = await page.locator('[data-track-name]').allTextContents();
      await page.getByRole('button', { name: `Remove track ${names.at(-1)}` }).focus();
      await page.keyboard.press('Enter');
      await expect.poll(() => focused(page)).toBe(`Remove track ${names.at(-2)}`);
    });

    // A key or a click is not `element.focus()`: between `blur` and the new
    // focus the browser runs the microtasks, with the focus on <body>.
    test('after a real Tab, and a real click, to another control of the row', async ({
      page,
      baseURL,
    }) => {
      await page.goto(`${baseURL}/examples/effects`);
      await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
      const [first, second, third] = await page.locator('[data-track-name]').allTextContents();
      await page.getByRole('button', { name: `Mute, ${first}` }).focus();
      await page.keyboard.press('Tab');
      expect(await focused(page)).toBe(`Solo, ${first}`);
      await removeFirstTrack(page);
      await expect.poll(() => focused(page)).toBe(`Solo, ${second}`);
      await page.getByRole('slider', { name: `Volume, ${second}` }).click();
      expect(await focused(page)).toBe(`Volume, ${second}`);
      await removeFirstTrack(page);
      await expect.poll(() => focused(page)).toBe(`Volume, ${third}`);
    });

    test(
      'after a real click in the open menu of the track',
      { tag: '@spectrogram' },
      async ({ page, baseURL }) => {
        await page.goto(`${baseURL}/examples/mir-spectrogram`);
        await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
        const menus = page.getByRole('button', { name: 'Track menu' });
        await menus.first().click();
        // The chosen one: nothing changes, and the menu stays open.
        const chosen = page.getByRole('radio', { checked: true });
        await chosen.click();
        await expect(chosen).toBeFocused();
        const next = await menus.nth(1).elementHandle();
        await removeFirstTrack(page);
        await expect
          .poll(() => page.evaluate((button) => document.activeElement === button, next))
          .toBe(true);
      }
    );

    test(
      'a take keeps its track and the focus; both go on once it is saved',
      { tag: '@recording' },
      async ({ page, baseURL }) => {
        await page.context().grantPermissions(['microphone'], { origin: new URL(baseURL!).origin });
        await addTimedMicrophone(page);
        await page.goto(`${baseURL}/examples/recording`);
        await expect(page.locator('[data-waveform-state="ready"]')).toHaveCount(1, {
          timeout: 30000,
        });
        await page.getByRole('combobox', { name: /Microphone/ }).selectOption('timed');
        const names = page.locator('[data-track-name]');
        for (const count of [1, 2]) {
          await page.getByRole('button', { name: '+ New Track' }).click();
          await expect(names).toHaveCount(count);
        }
        const [first, second] = await names.allTextContents();
        expect(first).not.toBe(second);
        await page.getByRole('button', { name: `Mute, ${first}` }).focus();
        // The focus selects the track, and the take goes on the selected one.
        await expect(page.getByRole('group', { name: first, exact: true })).toHaveAttribute(
          'aria-current',
          'true'
        );
        await page.keyboard.press('r');
        const time = page.locator('[aria-label="Audio position"]');
        await expect
          .poll(async () => Number((await time.textContent())!.split(':').at(-1)), {
            timeout: 15000,
          })
          .toBeGreaterThan(0.5);
        expect(await focused(page)).toBe(`Mute, ${first}`);
        await page.getByRole('button', { name: `Remove track ${first}` }).focus();
        await page.keyboard.press('Enter');
        await expect(names).toHaveCount(2);
        expect(await focused(page)).toBe(`Remove track ${first}`);
        await page.keyboard.press('Escape');
        await expect(
          page.getByRole('button', { name: `Remove track ${first}` })
        ).not.toHaveAttribute('aria-disabled');
        await page.keyboard.press('Enter');
        await expect(names).toHaveCount(1);
        await expect.poll(() => focused(page)).toBe(`Remove track ${second}`);
      }
    );

    test(
      'an Enter held on a track menu opens it once',
      { tag: '@spectrogram' },
      async ({ page, baseURL }) => {
        await page.goto(`${baseURL}/examples/mir-spectrogram`);
        await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
        await page.getByRole('button', { name: 'Track menu' }).nth(1).focus();
        await holdEnter(page);
        await expect(page.getByRole('button', { name: 'Spectrogram Settings...' })).toHaveCount(1);
      }
    );

    test(
      'a track menu that closes gives the focus to its button, also through the settings dialog',
      { tag: '@spectrogram' },
      async ({ page, baseURL }) => {
        await page.goto(`${baseURL}/examples/mir-spectrogram`);
        await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
        const menu = page.getByRole('button', { name: 'Track menu' }).nth(1);
        const settings = page.getByRole('button', { name: 'Spectrogram Settings...' });
        const openMenu = async () => {
          await menu.focus();
          await page.keyboard.press('Enter');
          await settings.focus();
        };
        await openMenu();
        await page.keyboard.press('Escape');
        await expect(settings).toHaveCount(0);
        await expect(menu).toBeFocused();

        await openMenu();
        await page.getByRole('radio', { name: 'Both' }).focus();
        await page.keyboard.press('Space');
        await expect(settings).toHaveCount(0);
        await expect(menu).toBeFocused();

        await openMenu();
        await page.keyboard.press('Enter');
        await expect(page.locator('dialog[open]')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('dialog[open]')).toHaveCount(0);
        await expect(menu).toBeFocused();

        // A press on plain text in the menu leaves the focus nowhere.
        await openMenu();
        await page.getByText('Display', { exact: true }).click();
        await expect(settings).toHaveCount(1);
        expect(await focused(page)).toBe('BODY');
        await page.keyboard.press('Escape');
        await expect(settings).toHaveCount(0);
        await expect(menu).toBeFocused();

        // A press outside keeps what it pressed.
        await openMenu();
        const mute = page.getByRole('button', { name: /^Mute, / }).first();
        await mute.click();
        await expect(settings).toHaveCount(0);
        await expect(mute).toBeFocused();
      }
    );
  }
);

interface Editor extends HTMLElement {
  tracks: Array<{ trackId: string; name: string }>;
  arrangement: {
    removeTrack(id: string): void;
    sources: { getSnapshot(): { isLoading: boolean } };
  } | null;
  canPlay: boolean;
  selectedTrackId: string | null;
  removeTrack(id: string): void;
  undo(): void;
  redo(): void;
}

test.describe(
  'The focus after a track is removed in <daw-editor>',
  { tag: ['@webcomponents', '@accessibility'] },
  () => {
    const names = (page: Page) =>
      page.evaluate(() =>
        (document.querySelector('daw-editor') as unknown as Editor).tracks.map((t) => t.name)
      );
    async function open(page: Page, path: string): Promise<void> {
      await page.goto(`${DAWCORE_BASE}/${path}`);
      await page.waitForFunction(
        () => {
          const editor = document.querySelector('daw-editor') as unknown as Editor;
          return (
            editor.canPlay &&
            editor.arrangement !== null &&
            !editor.arrangement.sources.getSnapshot().isLoading &&
            editor.shadowRoot!.querySelectorAll('.controls-row').length === editor.tracks.length
          );
        },
        undefined,
        { timeout: 30000 }
      );
    }

    test('one held Enter on Remove takes one track; Undo and Redo keep the control', async ({
      page,
    }) => {
      await open(page, 'multiclip.html');
      const [first, second, ...rest] = await names(page);
      await page.getByRole('button', { name: `Remove track ${first}` }).focus();
      await holdEnter(page);
      expect(await names(page)).toEqual([second, ...rest]);
      expect(await focused(page)).toBe(`Remove track ${second}`);
      expect(
        await page.evaluate(
          () => (document.querySelector('daw-editor') as unknown as Editor).selectedTrackId
        )
      ).toBeNull();
      const call = (method: 'undo' | 'redo') =>
        page.evaluate(
          (m) => (document.querySelector('daw-editor') as unknown as Editor)[m](),
          method
        );
      await call('undo');
      await expect.poll(() => names(page)).toEqual([first, second, ...rest]);
      await page.getByRole('slider', { name: `Pan, ${first}` }).focus();
      await call('redo');
      await expect.poll(() => focused(page)).toBe(`Pan, ${second}`);
    });

    test('from the last track to the one before it, and at the end to the timeline', async ({
      page,
    }) => {
      await open(page, 'multiclip.html');
      const all = await names(page);
      // From another control of the strip: no `focusin` of that leaves the strip.
      await page.getByRole('button', { name: `Mute, ${all.at(-1)}` }).focus();
      await page.getByRole('button', { name: `Remove track ${all.at(-1)}` }).focus();
      const before = all.slice(0, -1).reverse();
      for (const expected of [...before.map((name) => `Remove track ${name}`), 'Timeline']) {
        await page.keyboard.press('Enter');
        await expect.poll(() => focused(page)).toBe(expected);
      }
    });

    test('in an editor that scrolls, the control that gets it is on screen, level with its row', async ({
      page,
    }) => {
      await open(page, 'multiclip.html');
      const [second, third] = (await names(page)).slice(-2);
      await page.evaluate(() => {
        document.querySelector<HTMLElement>('daw-editor')!.style.height = '150px';
      });
      await page.getByRole('button', { name: `Remove track ${third}` }).focus();
      await page.evaluate(() => {
        const area = document
          .querySelector('daw-editor')!
          .shadowRoot!.querySelector('.scroll-area')!;
        area.scrollTop = area.scrollHeight;
      });
      await page.keyboard.press('Enter');
      await expect.poll(() => focused(page)).toBe(`Remove track ${second}`);
      await expect
        .poll(() =>
          page.evaluate(() => {
            const root = document.querySelector('daw-editor')!.shadowRoot!;
            const top = (selector: string) =>
              [...root.querySelectorAll(selector)].at(-1)!.getBoundingClientRect().top;
            return Math.abs(top('.controls-row') - top('.track-row'));
          })
        )
        .toBeLessThan(1);
      await expect(page.getByRole('button', { name: `Remove track ${second}` })).toBeInViewport();
    });

    test('after a real Tab, and a real click, to another control of the row', async ({ page }) => {
      await open(page, 'multiclip.html');
      const [first, second, third] = await names(page);
      const removeFirst = () =>
        page.evaluate(() => {
          const editor = document.querySelector('daw-editor') as unknown as Editor;
          editor.removeTrack(editor.tracks[0].trackId);
        });
      await page.getByRole('button', { name: `Mute, ${first}` }).focus();
      await page.keyboard.press('Tab');
      expect(await focused(page)).toBe(`Solo, ${first}`);
      await removeFirst();
      await expect.poll(() => focused(page)).toBe(`Solo, ${second}`);
      await page.getByRole('slider', { name: `Pan, ${second}` }).click();
      expect(await focused(page)).toBe(`Pan, ${second}`);
      await removeFirst();
      await expect.poll(() => focused(page)).toBe(`Pan, ${third}`);
    });

    test('after a click on one button of the row and then on Remove', async ({ page }) => {
      await open(page, 'multiclip.html');
      const [first, second] = await names(page);
      await page.getByRole('button', { name: `Mute, ${first}` }).click();
      await page.getByRole('button', { name: `Remove track ${first}` }).click();
      await expect.poll(() => focused(page)).toBe(`Remove track ${second}`);
    });

    test('left in a field of the closed shadow root the editor is in', async ({ page }) => {
      await open(page, 'multiclip.html');
      // Playwright does not see into a closed root: the presses go by position.
      await page.evaluate(() => {
        const editor = document.querySelector('daw-editor')!;
        const host = document.createElement('div');
        editor.before(host);
        const root = host.attachShadow({ mode: 'closed' });
        root.append(document.createElement('input'), editor);
        Object.assign(window, { closedRoot: root });
      });
      type ClosedWindow = Window & { closedRoot: ShadowRoot };
      const muteAt = () =>
        page.evaluate(() => {
          const root = (window as unknown as ClosedWindow).closedRoot;
          const editor = root.querySelector('daw-editor') as unknown as Editor;
          const strip = editor.shadowRoot!.querySelector('daw-track-controls');
          const mute = strip?.shadowRoot!.querySelector('daw-mute-button');
          if (!editor.canPlay || !mute) return null;
          mute.scrollIntoView({ block: 'center' });
          const { x, y, width, height } = mute.getBoundingClientRect();
          return { x: x + width / 2, y: y + height / 2 };
        });
      await expect.poll(muteAt, { timeout: 30000 }).not.toBeNull();
      const mute = (await muteAt())!;
      await page.mouse.click(mute.x, mute.y);
      const inRoot = () =>
        page.evaluate(
          () => (window as unknown as ClosedWindow).closedRoot.activeElement?.localName
        );
      expect(await inRoot()).toBe('daw-editor');
      const field = await page.evaluate(() => {
        const input = (window as unknown as ClosedWindow).closedRoot.querySelector('input')!;
        input.scrollIntoView({ block: 'center' });
        const { x, y } = input.getBoundingClientRect();
        return { x: x + 5, y: y + 5 };
      });
      await page.mouse.click(field.x, field.y);
      expect(await inRoot()).toBe('input');
      await page.evaluate(async () => {
        const root = (window as unknown as ClosedWindow).closedRoot;
        const editor = root.querySelector('daw-editor') as unknown as Editor & {
          updateComplete: Promise<unknown>;
        };
        editor.removeTrack(editor.tracks[0].trackId);
        await editor.updateComplete;
        await new Promise((resolve) => setTimeout(resolve, 100));
      });
      expect(await inRoot()).toBe('input');
    });

    test('while its row is dragged', async ({ page }) => {
      await open(page, 'multiclip.html');
      const [first, second] = await names(page);
      const grip = page.locator('daw-editor .controls-row daw-track-grip').first();
      await grip.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const box = (await grip.boundingBox())!;
      await page.getByRole('button', { name: `Solo, ${first}` }).focus();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 120, { steps: 10 });
      const held = await focused(page);
      expect(held).not.toBe('BODY');
      await page.evaluate(() => {
        const editor = document.querySelector('daw-editor') as unknown as Editor;
        editor.removeTrack(editor.tracks[0].trackId);
      });
      await expect.poll(() => focused(page)).toBe(held.replace(first, second));
      await page.mouse.up();
      expect(await focused(page)).toBe(held.replace(first, second));
    });

    test(
      'a take keeps its track and the focus; both go on once it is saved',
      { tag: '@recording' },
      async ({ page }) => {
        await addTimedMicrophone(page);
        await page.goto(`${DAWCORE_BASE}/record.html`);
        await page.waitForFunction(
          () => (document.querySelector('daw-editor') as unknown as Editor | null)?.canPlay === true
        );
        await page.evaluate(async () => {
          const editor = document.querySelector('daw-editor') as unknown as {
            addTrack(config: { name: string }): Promise<string>;
          };
          await editor.addTrack({ name: 'First' });
          await editor.addTrack({ name: 'Second' });
        });
        expect(await names(page)).toEqual(['First', 'Second']);
        await page.getByRole('button', { name: 'Enable Mic' }).click();
        await page.waitForFunction(
          () =>
            !!(document.querySelector('daw-editor') as unknown as { recordingStream: unknown })
              .recordingStream
        );
        const mute = page.getByRole('button', { name: 'Mute, First' });
        // Its track is selected by the focus: the take goes on it.
        await mute.focus();
        await page.locator('daw-record-button button').click();
        await page.waitForFunction(() => {
          const editor = document.querySelector('daw-editor') as unknown as {
            isRecording: boolean;
            currentTime: number;
          };
          return editor.isRecording && editor.currentTime > 0.5;
        });
        await mute.focus();
        const refusal = await page.evaluate(async () => {
          const editor = document.querySelector('daw-editor') as unknown as Editor & {
            stopRecording(): Promise<void>;
          };
          let message = '';
          try {
            editor.removeTrack(editor.tracks[0].trackId);
          } catch (error) {
            message = (error as Error).message;
          }
          await editor.stopRecording();
          return message;
        });
        expect(refusal).toContain('First');
        expect(await names(page)).toEqual(['First', 'Second']);
        expect(await focused(page)).toBe('Mute, First');
        await page.evaluate(() => {
          const editor = document.querySelector('daw-editor') as unknown as Editor;
          editor.removeTrack(editor.tracks[0].trackId);
        });
        await expect.poll(() => focused(page)).toBe('Mute, Second');
      }
    );

    test('of an editor the page has moved with moveBefore()', async ({ page }) => {
      await open(page, 'multiclip.html');
      const [first, second] = await names(page);
      const mute = page.getByRole('button', { name: `Mute, ${first}` });
      await mute.focus();
      await page.evaluate(() => {
        const aside = document.body.appendChild(document.createElement('div'));
        const editor = document.querySelector('daw-editor')!;
        (aside as unknown as { moveBefore(node: Node, child: null): void }).moveBefore(
          editor,
          null
        );
      });
      expect(await focused(page)).toBe(`Mute, ${first}`);
      await page.evaluate(() => {
        const editor = document.querySelector('daw-editor') as unknown as Editor;
        editor.removeTrack(editor.tracks[0].trackId);
      });
      await expect.poll(() => focused(page)).toBe(`Mute, ${second}`);
    });

    /** controls-slot.html: Synth 1, Kick and Synth 2 have rows of the page's own, Bass the strip. */
    test.describe('with custom rows', () => {
      test.beforeEach(({ page }) => open(page, 'controls-slot.html'));
      const idOf = (page: Page, selector: string) =>
        page.evaluate(
          (s) => (document.querySelector(s) as unknown as { trackId: string }).trackId,
          selector
        );

      test('the page removes the element: the same control of the next row', async ({ page }) => {
        await page.getByRole('button', { name: 'Mute, Synth 1' }).focus();
        await page.evaluate(() => document.querySelector('#lead')!.remove());
        await expect.poll(() => focused(page)).toBe('Mute, Kick');
        // A button in the shadow root of the page's own element.
        await page.getByRole('button', { name: 'Remove track Kick' }).focus();
        await holdEnter(page);
        expect(await names(page)).toEqual(['Synth 2', 'Bass']);
        expect(await focused(page)).toBe('Remove track Synth 2');
      });

      test('after a click on one button and then on another in a shadow root of the page', async ({
        page,
      }) => {
        await page.getByRole('button', { name: 'Mute, Kick' }).click();
        await page.getByRole('button', { name: 'Remove track Kick' }).click();
        await expect.poll(() => focused(page)).toBe('Remove track Synth 2');
      });

      test('left on a control the page moves away with its track', async ({ page }) => {
        const mute = page.getByRole('button', { name: 'Mute, Synth 1' });
        await mute.click();
        await page.evaluate(() => {
          const aside = document.body.appendChild(document.createElement('div'));
          const lead = document.querySelector('#lead')!;
          (aside as unknown as { moveBefore(node: Node, child: null): void }).moveBefore(
            lead,
            null
          );
          Object.assign(window, { muteOfLead: document.activeElement });
        });
        await expect.poll(() => names(page)).toHaveLength(3);
        await page.waitForTimeout(200);
        expect(
          await page.evaluate(() => {
            const { muteOfLead } = window as unknown as { muteOfLead: Element };
            return muteOfLead !== document.body && document.activeElement === muteOfLead;
          })
        ).toBe(true);
      });

      test('a removal on the arrangement, which leaves the element in the page', async ({
        page,
      }) => {
        await page.getByRole('slider', { name: 'Volume, Synth 1' }).focus();
        const id = await idOf(page, '#lead');
        await page.evaluate((trackId) => {
          (document.querySelector('daw-editor') as unknown as Editor).arrangement!.removeTrack(
            trackId
          );
        }, id);
        // Kick has no slider: the nearest control before it that it has.
        await expect.poll(() => focused(page)).toBe('Mute, Kick');
      });

      test('an open popover of the row: a control of the next row', async ({ page }) => {
        await page.evaluate(() => {
          const menu = document.querySelector<HTMLElement>('#fx-lead')!;
          menu.innerHTML = '<button>Reverb</button>';
          menu.showPopover();
          menu.querySelector('button')!.focus();
        });
        expect(await focused(page)).toBe('Reverb');
        await page.evaluate(() => document.querySelector('#lead')!.remove());
        await expect.poll(() => focused(page)).toMatch(/Kick$/);
      });

      test('left alone when it was elsewhere, or the page took its element out before', async ({
        page,
      }) => {
        await page.getByRole('button', { name: 'Mute, Synth 1' }).focus();
        await page.locator('h1').click();
        expect(await focused(page)).toBe('BODY');
        await page.evaluate(() => document.querySelector('#lead')!.remove());
        await expect.poll(() => names(page)).toHaveLength(3);
        expect(await focused(page)).toBe('BODY');
        await page.getByRole('button', { name: 'More' }).focus();
        await page.evaluate(async () => {
          [...document.querySelectorAll('#pad button')]
            .find((b) => b.textContent === 'More')!
            .remove();
          await new Promise((resolve) => setTimeout(resolve, 100));
          document.querySelector('#pad')!.remove();
        });
        await expect.poll(() => names(page)).toHaveLength(2);
        expect(await focused(page)).toBe('BODY');
      });
    });
  }
);
