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
  const clipId: string = trackEl.querySelector('daw-audio-clip').clipId;
  await vi.waitFor(() => expect(editor._clipSources.has(clipId)).toBe(true), { timeout: 3000 });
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
    const clipId: string = trackEl.querySelector('daw-audio-clip').clipId;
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

    expect(editor._clipSources.has(clipId)).toBe(false);
    expect(editor._peaksData.has(clipId)).toBe(false);
  });

  it('a <daw-track> the arrangement let go of while the editor was out of the page: the reconnect lets go of its audio and peaks', async () => {
    const { editor, trackEl, clipId } = await loadedClip();
    editor.remove();
    await tick(2);
    editor.arrangement.removeTrack(trackEl.trackId);
    await tick(2);
    // Fixture guard: an editor out of the page follows nothing.
    expect(editor._clipSources.has(clipId)).toBe(true);

    trackEl.remove();
    await tick(2);
    expect(editor._clipSources.has(clipId)).toBe(true);
    document.body.appendChild(editor);
    await tick(4);

    expect(editor._clipSources.has(clipId)).toBe(false);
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
    expect(editor._clipSources.has(clipId)).toBe(true);

    editor.removeTrack(trackEl.trackId);

    expect(editor._clipSources.has(clipId)).toBe(false);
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

      expect(editor._clipSources.has(clip.id)).toBe(true);
      expect(editor._peaksData.has(clip.id)).toBe(true);
    });
  }
);

describe('a track removeTrack() removed and an Undo brought back is the page’s again', () => {
  /** Two page tracks; the first was removed and is back, its element out of the page. */
  async function broughtBack() {
    const { editor, trackEl: el, clipId } = await loadedClip();
    const own = editor.arrangement;
    editor.removeTrack(el.trackId);
    await tick(3);
    own.undo();
    await tick(2);
    const removed: string[] = [];
    editor.addEventListener('daw-track-removed', (e: CustomEvent) =>
      removed.push(e.detail.trackId)
    );
    const isThere = () => own.getTracks().some((t: Any) => t.id === el.trackId);
    expect(isThere()).toBe(true);
    return { editor, own, el, clipId, removed, isThere };
  }

  it('its element put back, the track let go of, the element taken out: gone for good, and said', async () => {
    const { editor, own, el, removed, isThere } = await broughtBack();
    editor.append(el);
    await tick(3);
    own.removeTrack(el.trackId);
    await tick(2);
    el.remove();
    await tick(3);
    expect(removed).toEqual([el.trackId]);
    while (own.canUndo) own.undo();
    expect(isThere()).toBe(false);
  });

  it('its element put back, then removed on an editor out of the page: its clip id is free', async () => {
    const { editor, own, el, clipId } = await broughtBack();
    const saved = own.getTracks();
    editor.append(el);
    await tick(3);
    editor.remove();
    await tick(2);
    editor.removeTrack(el.trackId);
    await tick(2);
    expect(editor._elementClipIds.has(clipId)).toBe(false);
    document.body.append(editor);
    await tick(3);
    while (own.canUndo) own.undo();
    while (own.canRedo) own.redo();
    expect(own.getTracks()).toEqual([]);
    expect(() => (editor.arrangement = createArrangement({ tracks: saved }))).not.toThrow();
  });

  it('its element put back, a <daw-audio-clip> taken out while the editor is out of the page: the clip goes', async () => {
    const { editor, own, el } = await broughtBack();
    editor.append(el);
    await tick(3);
    editor.remove();
    await tick(2);
    el.querySelector('daw-audio-clip')!.remove();
    document.body.append(editor);
    await tick(3);
    expect(own.getTracks().map((t: Any) => t.clips)).toEqual([[]]);
  });

  it.each([true, false])(
    'its element put back with another <daw-audio-clip> in it (in the page: %s): the clip enters, and goes with its element',
    async (inPage) => {
      const { editor, own, el, clipId } = await broughtBack();
      const added: Any = document.createElement('daw-audio-clip');
      added.setAttribute('src', '/a.wav');
      added.setAttribute('start', '20');
      el.append(added);
      editor.append(el);
      await tick(4);
      const held = () => own.getTracks()[0].clips.map((c: Any) => c.id);
      expect(held()).toEqual([clipId, added.clipId]);
      expect([...editor._extras.get(el.trackId).peaksSrc.keys()].sort()).toEqual(
        [clipId, added.clipId].sort()
      );
      if (!inPage) editor.remove();
      await tick(2);
      added.remove();
      if (!inPage) document.body.append(editor);
      await tick(3);
      expect(held()).toEqual([clipId]);
    }
  );

  // On a reconnect the track registers before its clips announce themselves.
  it.each([
    ['/a.wav', 'daw-clip-ready', 2],
    [null, 'daw-clip-error', 1],
  ])(
    'its element put back with another <daw-audio-clip> (src %s) while the editor is out of the page: %s',
    async (src, event, count) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { editor, own, el } = await broughtBack();
      editor.remove();
      await tick(2);
      const added: Any = document.createElement('daw-audio-clip');
      if (src) added.setAttribute('src', src);
      added.setAttribute('start', '20');
      const heard: string[] = [];
      editor.addEventListener(event, (e: CustomEvent) => heard.push(e.detail.clipId));
      el.append(added);
      editor.append(el);
      document.body.append(editor);
      await vi.waitFor(() => expect(heard).toContain(added.clipId), { timeout: 3000 });
      expect(own.getTracks()[0].clips).toHaveLength(count);
    }
  );

  it.each([
    ['a spectrogram config', { spectrogramConfig: { fftSize: 512 } }],
    ['a name', { name: 'Edited' }],
  ])('given %s, then let go of: its element put back is a new track', async (_what, change) => {
    const { editor, own, el } = await broughtBack();
    editor.updateTrack(el.trackId, change);
    own.removeTrack(el.trackId);
    await tick(2);
    editor.append(el);
    await tick(3);
    expect(editor._trackLinkState(el.trackId)).toBe('live');
    expect(own.getTracks().map((t: Any) => [t.name, t.spectrogramConfig])).toEqual([
      ['Vox', undefined],
    ]);
  });

  it('a waiting <daw-track> taken out and put back is listed where it is now', async () => {
    const editor: Any = await mountEditor({
      adapter: null,
      html: '<daw-track name="A"></daw-track><daw-track name="B"></daw-track>',
    });
    const a = editor.querySelector('daw-track');
    expect(editor.tracks.map((t: Any) => t.name)).toEqual(['A', 'B']);
    a.remove();
    await tick(3);
    editor.append(a);
    await tick(3);
    expect(editor.tracks.map((t: Any) => t.name)).toEqual(['B', 'A']);
  });
});
