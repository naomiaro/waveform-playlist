/**
 * A <daw-editor> that finds the children already inside it when it connects
 * (#981).
 *
 * - Defined late: the page defines the data elements first, their connected
 *   events go out while the editor is a plain element, and the editor is
 *   defined later. Only the connect-time lookup registers them.
 * - Defined together: the package entry from a module script, the common
 *   load. It defines <daw-clip> and <daw-track> before <daw-editor> in one
 *   task, so the connect-time lookup registers the tracks first and their
 *   clips' own deferred events arrive after: each clip enters once.
 *
 * What happy-dom cannot show: a browser upgrades the editor inside
 * `customElements.define()`, in a later task than the children's events.
 *
 * Runs against the dawcore-native Vite example (started by
 * `playwright.config.ts`, port 5273 by default; see dawcore-spectrogram.spec.ts):
 * `editor-defined-late-fixture.html` (a test fixture, not a demo).
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

interface EditorProbe extends HTMLElement {
  engine?: { getState(): { tracks: { clips: unknown[] }[] } };
  _arrangement: { sources: { getSnapshot(): { isLoading: boolean } } };
}

interface Premise {
  editorPlainAfterChildren: boolean;
  tracksDefinedFirst?: boolean;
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

/** The page's track, its two clips and its annotation lane, loaded; then once more a task later. */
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
      };
    });
  const expected = { engineTracks: 1, clips: 2, loading: false, rows: 1, lanes: 1, boxes: 1 };
  await expect(async () => expect(await read()).toEqual(expected)).toPass({ timeout: 30000 });
  // Every connected event has arrived long before the audio decoded; read
  // again after another task to see that none added anything twice.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
  expect(await read()).toEqual(expected);
}

test.describe('dawcore: the editor finds its children on connect (#981)', () => {
  test('an editor defined after its children registers the track and the annotation track', async ({
    page,
  }) => {
    const premise = await openFixture(page, '');
    // The page's premise: the children announced themselves to a plain editor.
    expect(premise.editorPlainAfterChildren).toBe(true);
    await expectEverythingOnce(page);
  });

  test('the package entry loaded after parsing enters each track and clip once', async ({
    page,
  }) => {
    const premise = await openFixture(page, '?together');
    expect(premise.tracksDefinedFirst).toBe(true);
    await expectEverythingOnce(page);
  });
});
