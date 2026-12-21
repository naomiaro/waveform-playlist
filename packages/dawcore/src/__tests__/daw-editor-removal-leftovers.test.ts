/**
 * A track or clip that leaves `<daw-editor>` leaves nothing the editor kept
 * for it: its load announcements, its waiting declaration, its audio and its
 * peaks. Each test fails with one of those clean-ups left out.
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import {
  appendTrackElement,
  makeAudioFile,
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

describe('a page track the arrangement let go of, removed while the editor is out of the page', () => {
  /** `loadedClip`, its tracks saved, out of the page, the arrangement letting go of the track. */
  async function letGoOutOfPage() {
    const fixture = await loadedClip();
    const { editor, trackEl } = fixture;
    const own = editor.arrangement;
    const saved = own.getTracks();
    editor.remove();
    await tick(2);
    own.removeTrack(trackEl.trackId);
    await tick(2);
    return { ...fixture, own, saved };
  }

  it('removeTrack() lets go of its audio and peaks at once', async () => {
    const { editor, trackEl, clipId } = await letGoOutOfPage();
    // Fixture guard: out of the page the editor follows nothing.
    expect(editor._clipBuffers.has(clipId)).toBe(true);

    editor.removeTrack(trackEl.trackId);

    expect(editor._clipBuffers.has(clipId)).toBe(false);
    expect(editor._peaksData.has(clipId)).toBe(false);
  });

  it.each([
    ['removeTrack()', (_trackEl: Any, editor: Any) => editor.removeTrack(_trackEl.trackId)],
    ['the page removing the <daw-track>', (trackEl: Any) => trackEl.remove()],
  ])('%s, then a reconnect: its ids are no longer the page’s', async (_, removeIt) => {
    const { editor, trackEl, clipId, saved } = await letGoOutOfPage();
    removeIt(trackEl, editor);
    await tick(2);
    document.body.appendChild(editor);
    await tick(4);
    // Fixture guard: nothing is left of the track.
    expect(editor.querySelector('daw-track')).toBeNull();
    expect(editor.arrangement.getTracks()).toEqual([]);

    const underNewTrack = createArrangement({
      tracks: saved.map((t: Any) => ({ ...t, id: crypto.randomUUID() })),
    });
    expect(() => (editor.arrangement = underNewTrack)).not.toThrow();
    expect(editor.arrangement.getTracks()[0].clips[0].id).toBe(clipId);
    editor.arrangement = null;
    expect(() => (editor.arrangement = createArrangement({ tracks: saved }))).not.toThrow();
  });

  it('in the page: the page removing the <daw-track>, then its ids are no longer the page’s', async () => {
    const { editor, trackEl } = await loadedClip();
    const own = editor.arrangement;
    const saved = own.getTracks();
    own.removeTrack(trackEl.trackId);
    await tick(2);
    trackEl.remove();
    await tick(2);

    expect(() => (editor.arrangement = createArrangement({ tracks: saved }))).not.toThrow();
  });
});

describe('a track removed whose take record names a clip another track holds', () => {
  it('keeps that clip its audio and peaks, and its id as one a <daw-clip> declared', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const editor: Any = await mountEditor({ before: (e) => stubPeakPipeline(e) });
    const a = await appendTrackElement(editor, { name: 'A', clips: [{ src: '/a.wav' }] });
    const b = await appendTrackElement(editor, { name: 'B' });
    const clipEl = a.querySelector('daw-clip');
    const clipId: string = clipEl.clipId;
    await vi.waitFor(() => expect(editor._peaksData.has(clipId)).toBe(true), { timeout: 3000 });
    const own = editor.arrangement;
    const holder = () =>
      own.getTracks().find((t: Any) => t.clips.some((c: Any) => c.id === clipId))?.id;
    // The page moves the clip's element into B (its clip follows), and an
    // Undo puts the clip back in A: the element, and the record of the
    // take, stay with B.
    b.appendChild(clipEl);
    await vi.waitFor(() => expect(holder()).toBe(b.trackId));
    own.undo();
    await tick(2);
    expect(holder()).toBe(a.trackId);
    expect(editor._extras.get(b.trackId).peaksSrc.has(clipId)).toBe(true);
    // B is let go of, then removed while the editor is out of the page (no
    // child of it is handled then).
    own.removeTrack(b.trackId);
    await tick(2);
    editor.remove();
    await tick(2);

    editor.removeTrack(b.trackId);

    expect(holder()).toBe(a.trackId);
    expect(editor._clipBuffers.has(clipId)).toBe(true);
    expect(editor._peaksData.has(clipId)).toBe(true);

    // Its element went with B, and the editor still counts it as a clip a
    // <daw-clip> declared: removeClip() takes it out as the page's removal,
    // for good, so no Undo brings it back.
    document.body.appendChild(editor);
    await tick(4);
    editor.removeClip(clipId);
    await tick(2);
    expect(holder()).toBeUndefined();
    while (own.canUndo) own.undo();
    await tick(2);
    expect(holder()).toBeUndefined();
  });
});

describe.each([
  ['the own arrangement', false],
  ['an arrangement handed in', true],
])(
  '%s: a file track removed whose take record names a clip the app moved to another track',
  (_, handIn) => {
    it('keeps that clip its audio and peaks', async () => {
      const editor: Any = await mountEditor({ before: (e) => stubPeakPipeline(e) });
      if (handIn) {
        editor.arrangement = createArrangement();
        await tick(2);
      }
      const played = editor.arrangement;
      const [t1] = (await editor.loadFiles([makeAudioFile('one.wav')])).loaded;
      const [t2] = (await editor.loadFiles([makeAudioFile('two.wav')])).loaded;
      const clip = played.getTracks().find((t: Any) => t.id === t2).clips[0];
      await vi.waitFor(() => expect(editor._peaksData.has(clip.id)).toBe(true), { timeout: 3000 });
      // The app moves t2's clip into t1: the record of the take stays with t2.
      played.updateTrack(t2, (t: Any) => ({ ...t, clips: [] }));
      played.updateTrack(t1, (t: Any) => ({ ...t, clips: [...t.clips, { ...clip, start: 10 }] }));
      played.removeTrack(t2);
      await tick(2);
      // Fixture guards: t1 holds it; t2's record names it.
      expect(played.getTracks().map((t: Any) => t.id)).toEqual([t1]);
      expect(played.getTracks()[0].clips.map((c: Any) => c.id)).toContain(clip.id);
      expect(editor._extras.get(t2).peaksSrc.has(clip.id)).toBe(true);

      editor.removeTrack(t2);
      await tick(2);

      expect(editor._clipBuffers.has(clip.id)).toBe(true);
      expect(editor._peaksData.has(clip.id)).toBe(true);
    });
  }
);
