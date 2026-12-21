/**
 * A track or clip that leaves `<daw-editor>` leaves nothing the editor kept
 * for it: its load announcements, its waiting declaration, its audio and its
 * peaks. Each test fails with one of those clean-ups left out.
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import {
  appendTrackElement,
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  restoreFetch();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

/** An editor with one page audio track whose clip has loaded. */
async function loadedClip() {
  stubFetch({ '/a.wav': 'ok' });
  const editor: Any = await mountEditor({ before: (e) => stubPeakPipeline(e) });
  const trackEl = await appendTrackElement(editor, { name: 'Vox', clips: [{ src: '/a.wav' }] });
  const clipId: string = trackEl.querySelector('daw-clip').clipId;
  await vi.waitFor(() => expect(editor._clipBuffers.has(clipId)).toBe(true), { timeout: 3000 });
  await vi.waitFor(() => expect(editor._peaksData.has(clipId)).toBe(true), { timeout: 3000 });
  return { editor, trackEl, clipId };
}

describe('what a removal leaves behind', () => {
  it('a failed track removed by removeTrack() and brought back by Undo is announced again', async () => {
    stubFetch({ '/missing.wav': 404 });
    const editor: Any = await mountEditor({ before: (e) => stubPeakPipeline(e) });
    const errors: string[] = [];
    editor.addEventListener('daw-clip-error', (e: CustomEvent) => errors.push(e.detail.clipId));
    const trackEl = await appendTrackElement(editor, {
      name: 'Vox',
      clips: [{ src: '/missing.wav' }],
    });
    const clipId: string = trackEl.querySelector('daw-clip').clipId;
    await vi.waitFor(() => expect(errors).toEqual([clipId]), { timeout: 3000 });
    errors.length = 0;

    editor.removeTrack(trackEl.trackId);
    await tick(2);
    editor.arrangement.undo();

    await vi.waitFor(() => expect(errors).toEqual([clipId]), { timeout: 1500 });
  });

  it('a waiting <daw-track> removed before an adapter: nothing of it enters later', async () => {
    const editor: Any = await mountEditor({
      adapter: null,
      html: '<daw-track name="A" kind="midi"></daw-track>',
    });
    const trackEl = editor.querySelector('daw-track');
    // Fixture guard: it waits.
    expect(editor._pending.has(trackEl.trackId)).toBe(true);

    trackEl.remove();
    await tick(2);
    editor.adapter = makeFakeAdapter().adapter;
    await tick(4);

    expect(editor._pending.size).toBe(0);
    expect(editor.tracks).toEqual([]);
    expect(editor.arrangement.getTracks()).toEqual([]);
  });

  it('removeClip() of a loaded clip on an editor out of the page lets go of its audio and peaks', async () => {
    const { editor, clipId } = await loadedClip();
    editor.remove();
    await tick(2);

    editor.removeClip(clipId);

    expect(editor._clipBuffers.has(clipId)).toBe(false);
    expect(editor._peaksData.has(clipId)).toBe(false);
  });

  it('a <daw-track> the arrangement let go of while the editor was out of the page: the reconnect lets go of its audio and peaks', async () => {
    const { editor, trackEl, clipId } = await loadedClip();
    editor.remove();
    await tick(2);
    editor.arrangement.removeTrack(trackEl.trackId);
    await tick(2);
    // Fixture guard: an editor out of the page follows nothing.
    expect(editor._clipBuffers.has(clipId)).toBe(true);

    trackEl.remove();
    await tick(2);
    expect(editor._clipBuffers.has(clipId)).toBe(true);
    document.body.appendChild(editor);
    await tick(4);

    expect(editor._clipBuffers.has(clipId)).toBe(false);
    expect(editor._peaksData.has(clipId)).toBe(false);
  });
});
