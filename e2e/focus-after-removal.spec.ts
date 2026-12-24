import { test, expect, type Page } from '@playwright/test';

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
