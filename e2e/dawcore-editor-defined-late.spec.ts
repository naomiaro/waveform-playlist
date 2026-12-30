/**
 * A <daw-editor> that finds the children already inside it when it connects
 * (#981).
 *
 * - Defined late: the page defines the data elements first, their connected
 *   events go out while the editor is a plain element, and the editor is
 *   defined in a later task. Only the connect-time lookup registers them.
 * - Defined together: the package entry from a module script, the common
 *   load. It defines <daw-audio-clip> and <daw-track> before <daw-editor> in one
 *   task, so the connect-time lookup registers the tracks first and their
 *   clips' own deferred events arrive after: each clip enters once.
 * - Set with innerHTML into the page, everything defined: Chromium connects
 *   the editor before its children are upgraded, so the lookup must skip
 *   them (they announce themselves when they upgrade).
 * - <daw-audio-clip> defined after its track entered: the entry skips the plain
 *   clip elements, and each clip enters from its own event once defined,
 *   with no daw-clip-error, and with no undo step (like an appended clip).
 *
 * Why a browser run as well: the real module loading, the package entry's
 * definition order, a browser's parent-first connectedCallback order (happy-dom
 * runs the children first when a built tree is appended), and the attributes
 * an upgraded element reads (happy-dom calls no attributeChangedCallback at an
 * upgrade).
 *
 * Runs against the dawcore-native Vite example (started by
 * `playwright.config.ts`, port 5273 by default; see dawcore-spectrogram.spec.ts):
 * `editor-defined-late-fixture.html` (a test fixture, not a demo).
 */
import { test, expect, type Page } from '@playwright/test';

// Area tags (e2e/areas.ts), named here where the line would not fit.
const ANNOTATIONS = { tag: '@annotations' };
const WEBCOMPONENTS = { tag: '@webcomponents' };

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

interface EditorProbe extends HTMLElement {
  engine?: { getState(): { tracks: { clips: unknown[] }[] } };
  _arrangement: { sources: { getSnapshot(): { isLoading: boolean } } };
}

interface Premise {
  editorPlainAfterChildren: boolean;
  tracksDefinedFirst?: boolean;
  trackEnteredBeforeClips?: boolean;
}

async function openFixture(page: Page, query: string): Promise<Premise> {
  await page.goto(`${BASE}/editor-defined-late-fixture.html${query}`);
  await page.waitForFunction(
    () => (window as unknown as { __late?: { ready?: boolean } }).__late?.ready === true,
    undefined,
    { timeout: 30000 }
  );
  return page.evaluate(() => (window as unknown as { __late: Premise }).__late);
}

/** The page's track, its two clips and its annotation lane, loaded, with no
 *  daw-clip-error; then once more a task later. */
async function expectEverythingOnce(page: Page): Promise<void> {
  const read = () =>
    page.evaluate(() => {
      const editor = document.getElementById('editor') as EditorProbe;
      const tracks = editor.engine?.getState().tracks;
      return {
        engineTracks: tracks?.length ?? -1,
        clips: tracks?.[0]?.clips.length ?? -1,
        loading: editor._arrangement.sources.getSnapshot().isLoading,
        rows: editor.shadowRoot?.querySelectorAll('.track-row').length ?? 0,
        lanes: editor.shadowRoot?.querySelectorAll('.annotation-lane').length ?? 0,
        boxes: editor.shadowRoot?.querySelectorAll('.annotation-box').length ?? 0,
        clipErrors: (window as unknown as { __clipErrors: string[] }).__clipErrors,
      };
    });
  const expected = {
    engineTracks: 1,
    clips: 2,
    loading: false,
    rows: 1,
    lanes: 1,
    boxes: 1,
    clipErrors: [],
  };
  await expect(async () => expect(await read()).toEqual(expected)).toPass({ timeout: 30000 });
  // Every connected event has arrived long before the audio decoded; read
  // again after another task to see that none added anything twice.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
  expect(await read()).toEqual(expected);
}

test.describe('dawcore: the editor finds its children on connect (#981)', WEBCOMPONENTS, () => {
  test(
    'an editor defined after its children registers the track and the annotation track',
    ANNOTATIONS,
    async ({ page }) => {
      const premise = await openFixture(page, '');
      // The page's premise: the children announced themselves to a plain editor.
      expect(premise.editorPlainAfterChildren).toBe(true);
      await expectEverythingOnce(page);
    }
  );

  test('the package entry loaded after parsing enters each track and clip once', async ({
    page,
  }) => {
    const premise = await openFixture(page, '?together');
    expect(premise.tracksDefinedFirst).toBe(true);
    await expectEverythingOnce(page);
  });

  test('clips defined after their track entered enter once, with no daw-clip-error', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.text().includes('arrangement subscriber')) errors.push(message.text());
    });
    const premise = await openFixture(page, '?clip-late');
    expect(premise.trackEnteredBeforeClips).toBe(true);
    await expectEverythingOnce(page);
    expect(errors).toEqual([]);
    // Rule (#994): a late clip is no undo step, like any clip the page
    // appends (until then each was one, and two Undos took the two clips out).
    const afterUndo = await page.evaluate(() => {
      const editor = document.getElementById('editor') as unknown as EditorProbe & {
        undo(): void;
        canUndo: boolean;
      };
      const canUndo = editor.canUndo;
      editor.undo();
      return { canUndo, clips: editor.engine?.getState().tracks[0]?.clips.length ?? -1 };
    });
    expect(afterUndo).toEqual({ canUndo: false, clips: 2 });
  });

  test('markup set with innerHTML registers its children once, without errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await openFixture(page, '?together');
    const state = await page.evaluate(async () => {
      const host = document.createElement('div');
      document.body.append(host);
      host.innerHTML =
        '<daw-editor id="second">' +
        '<daw-track name="Second"></daw-track>' +
        '<daw-annotation-track><daw-annotation start="0" end="1">A</daw-annotation></daw-annotation-track>' +
        '</daw-editor>';
      const second = document.getElementById('second') as HTMLElement & {
        tracks: unknown[];
        updateComplete: Promise<boolean>;
      };
      await new Promise((resolve) => setTimeout(resolve, 100));
      await second.updateComplete;
      return {
        tracks: second.tracks.length,
        lanes: second.shadowRoot?.querySelectorAll('.annotation-lane').length ?? 0,
      };
    });
    expect(state).toEqual({ tracks: 1, lanes: 1 });
    expect(errors).toEqual([]);
  });
});
