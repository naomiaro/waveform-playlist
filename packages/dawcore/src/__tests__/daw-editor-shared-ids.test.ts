/**
 * A handed-in arrangement can hold the ids of the page's tracks (one built
 * from the editor's own: `createArrangement({ tracks: own.getTracks() })`).
 * The page's elements declare the own arrangement (P7), and the editor never
 * changes an arrangement it was handed except through its methods: a page
 * removal acts on the own one; `removeTrack()` and the strip's remove button
 * act on the arrangement played. What the editor keeps by track id (extras,
 * peaks) stays with the track played (maintainer, 2026-11-29, #966).
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import { appendTrackElement, mountEditor, tick } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-clip');
  await import('../elements/daw-piano-roll');
});

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('fetch should not be called')));
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const NOTES = [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }];
const ids = (a: Any) => a.getTracks().map((t: Any) => t.id);

async function sharedSetup() {
  const editor: Any = await mountEditor();
  const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
  const snare = await appendTrackElement(editor, { name: 'Snare', midi: { notes: NOTES } });
  const own = editor.arrangement;
  const handed = createArrangement({ tracks: own.getTracks() });
  editor.arrangement = handed;
  await editor.updateComplete;
  return { editor, own, handed, kick, snare };
}

describe('a handed-in arrangement sharing the page tracks ids', () => {
  it('a page <daw-track> removal acts on the own arrangement; the played one keeps the track', async () => {
    const { editor, own, handed, kick } = await sharedSetup();
    const id = kick.trackId;
    kick.remove();
    await vi.waitFor(() => expect(ids(own)).not.toContain(id));
    expect(ids(handed)).toContain(id);
    expect(editor.tracks.map((t: Any) => t.trackId)).toContain(id);
    expect(own.canUndo).toBe(true);
    // What the editor keeps by id stays with the track played.
    expect(editor._extras.has(id)).toBe(true);
  });

  it('removeTrack of a shared id removes the played track and leaves the page element', async () => {
    const { editor, own, handed, kick } = await sharedSetup();
    const id = kick.trackId;
    editor.removeTrack(id);
    await tick(2);
    expect(ids(handed)).not.toContain(id);
    expect(ids(own)).toContain(id);
    expect(kick.isConnected).toBe(true);
  });

  it("the strip's remove button of a shared id does the same", async () => {
    const { editor, own, handed, kick } = await sharedSetup();
    const id = kick.trackId;
    const strip = [...editor.shadowRoot.querySelectorAll('daw-track-controls')].find(
      (s: Any) => s.trackId === id
    ) as Any;
    await strip.updateComplete;
    strip.shadowRoot.querySelector('.remove-btn').click();
    await tick(2);
    expect(ids(handed)).not.toContain(id);
    expect(ids(own)).toContain(id);
    expect(kick.isConnected).toBe(true);
  });

  it('a page <daw-clip> removal acts on the own arrangement too', async () => {
    const { own, handed, kick } = await sharedSetup();
    const id = kick.trackId;
    const clipEl = kick.querySelector('daw-clip');
    const clipId = clipEl.clipId;
    const clipsOf = (a: Any) =>
      a
        .getTracks()
        .find((t: Any) => t.id === id)
        ?.clips.map((c: Any) => c.id);
    clipEl.remove();
    await vi.waitFor(() => expect(clipsOf(own)).not.toContain(clipId));
    expect(clipsOf(handed)).toContain(clipId);
  });
});
