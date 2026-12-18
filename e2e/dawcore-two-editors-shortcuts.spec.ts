/**
 * Two <daw-editor>s on one page (#1170): an annotation widget asks only its
 * own editor's shortcuts before it takes a key. Editor A plays; focus is on an
 * annotation of editor B, in B's lane or in the <daw-annotation-list> of B's
 * track outside it.
 *
 * Runs against the dawcore-native Vite example (`annotations.html`; started
 * by `playwright.config.ts`, port 5273 by default). The second editor is added
 * by the test.
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

interface EditorProbe extends HTMLElement {
  adapter: { constructor: new (context: AudioContext) => unknown };
  canPlay: boolean;
  isPlaying: boolean;
  play(startTime?: number): Promise<void>;
}
interface TrackProbe extends HTMLElement {
  activeAnnotationId: string | null;
}

async function openTwoEditors(page: Page): Promise<void> {
  await page.goto(`${BASE}/annotations.html`);
  await page.waitForFunction(
    () => (document.getElementById('editor') as EditorProbe | null)?.canPlay === true,
    undefined,
    { timeout: 30000 }
  );
  await page.evaluate(() => {
    const holder = document.createElement('div');
    holder.innerHTML =
      '<daw-editor id="editor-b">' +
      '<daw-annotation-track id="sections-b" editable>' +
      '<daw-annotation id="b1" start="0" end="4">One</daw-annotation>' +
      '<daw-annotation id="b2" start="4" end="8">Two</daw-annotation>' +
      '</daw-annotation-track>' +
      '<daw-keyboard-shortcuts playback></daw-keyboard-shortcuts>' +
      '</daw-editor>' +
      '<daw-annotation-list for="sections-b"></daw-annotation-list>';
    document.body.prepend(holder);
    const a = document.getElementById('editor') as EditorProbe;
    const b = document.getElementById('editor-b') as EditorProbe;
    const Adapter = a.adapter.constructor;
    (b as { adapter: unknown }).adapter = new Adapter(new AudioContext());
  });
  await expect(page.locator('#editor-b .annotation-box')).toHaveCount(2);
}

const widgets = {
  lane: (page: Page) => page.locator('#editor-b .annotation-box').first(),
  list: (page: Page) =>
    page.locator('daw-annotation-list[for="sections-b"] .annotation-cell').first(),
};

const playing = (page: Page) =>
  page.evaluate(() => ({
    a: (document.getElementById('editor') as EditorProbe).isPlaying,
    b: (document.getElementById('editor-b') as EditorProbe).isPlaying,
  }));
const selectedInB = (page: Page) =>
  page.evaluate(() => (document.getElementById('sections-b') as TrackProbe).activeAnnotationId);

async function playA(page: Page): Promise<void> {
  await page.evaluate(() => (document.getElementById('editor') as EditorProbe).play(0));
  await expect.poll(() => playing(page)).toEqual({ a: true, b: false });
}

test.describe(
  'dawcore: the shortcuts of two editors on one page',
  { tag: ['@webcomponents', '@annotations', '@accessibility'] },
  () => {
    for (const name of ['lane', 'list'] as const) {
      test(`A plays: Escape in B's ${name} deselects in B, and the next one stops A`, async ({
        page,
      }) => {
        await openTwoEditors(page);
        await widgets[name](page).focus();
        await page.keyboard.press('Home');
        expect(await selectedInB(page)).toBe('b1');
        await playA(page);

        await page.keyboard.press('Escape');
        expect(await selectedInB(page)).toBeNull();
        // The widget used the key: it does not reach A's shortcuts.
        expect(await playing(page)).toEqual({ a: true, b: false });

        // Nothing is selected in B: Escape is not a key of the widget, and the
        // playback shortcuts act on the whole page.
        await page.keyboard.press('Escape');
        await expect.poll(() => playing(page)).toEqual({ a: false, b: false });
      });
    }

    test("A's custom shortcut does not take B's annotation key, and B's own does", async ({
      page,
    }) => {
      await openTwoEditors(page);
      await page.evaluate(() => {
        const log: string[] = [];
        (window as unknown as { ran: string[] }).ran = log;
        for (const id of ['editor', 'editor-b']) {
          const el = document.querySelector(`#${id} daw-keyboard-shortcuts`) as HTMLElement & {
            customShortcuts: unknown[];
          };
          const key = id === 'editor' ? 'ArrowDown' : 'End';
          el.customShortcuts = [{ key, action: () => log.push(id) }];
        }
      });
      const ran = () => page.evaluate(() => (window as unknown as { ran: string[] }).ran);
      await widgets.lane(page).focus();
      await page.keyboard.press('Home');
      await page.keyboard.press('ArrowDown');
      expect(await selectedInB(page)).toBe('b2');
      expect(await ran()).toEqual([]);

      await page.keyboard.press('Home');
      await page.keyboard.press('End');
      expect(await selectedInB(page)).toBe('b1');
      expect(await ran()).toEqual(['editor-b']);
    });
  }
);
