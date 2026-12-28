/**
 * An arrangement handed in (`editor.arrangement`) shares no track id and no
 * clip id with the editor's own arrangement, whose tracks the page's
 * elements declare: one that does is refused (maintainer, 2026-12-21), with
 * an error naming the id, and the editor keeps what it played. A copy with
 * new ids (COMPONENTS.md, "The Arrangement") is accepted. While one is
 * played, a page removal acts on the own arrangement; `removeTrack()`,
 * `removeClip()` and the strip's remove button act on the arrangement
 * played alone (maintainer, 2026-11-29, #966).
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';
import type { ClipRegistration } from '@dawcore/spectrogram';
import { resetOrchestratorRecord } from './helpers/stand-in-orchestrator';
import {
  appendTrackElement,
  makeAudioFile,
  mountEditor,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';

// happy-dom has no Worker for the spectrogram's pool: a stand-in orchestrator
// takes the registrations, so the editor's registration runs.
const orchestrator = vi.hoisted(() => ({
  held: new Map<string, ClipRegistration>(),
  registered: [] as string[],
  released: [] as string[],
  unknown: [] as string[],
}));
vi.mock('@dawcore/spectrogram', async (importActual) =>
  (await import('./helpers/stand-in-orchestrator')).withStandInOrchestrator(
    await importActual<typeof import('@dawcore/spectrogram')>(),
    orchestrator
  )
);

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
  await import('../elements/daw-piano-roll');
});

beforeEach(() => {
  resetOrchestratorRecord(orchestrator);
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
/**
 * A track the editor adds as one undo step, on the arrangement played: one
 * file through `loadFiles()`. #994: `editor.addTrack()` is no longer an undo
 * step, so the tests whose Undo took such a track out load a file instead.
 */
async function loadOneFile(editor: Any, name: string): Promise<string> {
  stubPeakPipeline(editor);
  const { loaded } = await editor.loadFiles([makeAudioFile(name + '.wav')]);
  expect(loaded).toHaveLength(1);
  return loaded[0];
}

/** The copy COMPONENTS.md documents: the own arrangement's tracks and mix, with new ids. */
function copyWithNewIds(own: Any) {
  const mix = own.getMixer();
  return createArrangement({
    tracks: own.getTracks().map((track: Any) => ({
      ...track,
      ...mix.get(track.id),
      id: crypto.randomUUID(),
      clips: track.clips.map((clip: Any) => ({ ...clip, id: crypto.randomUUID() })),
    })),
  });
}

/** An editor with two page tracks (one MIDI clip each), and a copy of them with new ids played. */
async function copyPlayed() {
  const editor: Any = await mountEditor();
  const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
  const snare = await appendTrackElement(editor, { name: 'Snare', midi: { notes: NOTES } });
  const own = editor.arrangement;
  const copy = copyWithNewIds(own);
  editor.arrangement = copy;
  await editor.updateComplete;
  return { editor, own, copy, kick, snare };
}

describe('the documented copy with new ids (COMPONENTS.md, "The Arrangement")', () => {
  it('shares no id with the page, keeps the mix, and a page removal leaves it alone', async () => {
    const editor: Any = await mountEditor();
    const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    editor.updateTrack(kick.trackId, { volume: 0.4 });
    const own = editor.arrangement;
    const copy = copyWithNewIds(own);
    editor.arrangement = copy;
    await tick(2);
    const pageIds = new Set([kick.trackId, kick.querySelector('daw-midi-clip').clipId]);
    const copyIds = copy.getTracks().flatMap((t: Any) => [t.id, ...t.clips.map((c: Any) => c.id)]);
    expect(copyIds.some((id: string) => pageIds.has(id))).toBe(false);
    expect(editor.arrangement).toBe(copy);
    expect(editor.tracks).toHaveLength(1);
    expect(editor.tracks[0]).toMatchObject({ name: 'Kick', volume: 0.4 });
    kick.remove();
    await tick(3);
    expect(copy.getTracks()).toHaveLength(1);
    expect(ids(own)).toHaveLength(0);
  });
});

describe('an arrangement that shares an id with the own one is refused', () => {
  /** What a refused set must leave as it was. */
  function stateOf(editor: Any) {
    return {
      arrangement: editor.arrangement,
      handedIn: editor._handedIn,
      engine: editor._engine,
      tracks: editor.tracks.map((t: Any) => t.trackId),
    };
  }

  it('a track id: throws naming it, and the editor keeps playing its own arrangement', async () => {
    const editor: Any = await mountEditor();
    const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    const own = editor.arrangement;
    const before = stateOf(editor);
    const changed = vi.fn();
    editor.addEventListener('daw-arrangement-change', changed);

    expect(() => (editor.arrangement = createArrangement({ tracks: own.getTracks() }))).toThrow(
      'track id "' + kick.trackId + '"'
    );
    await tick(2);

    expect(stateOf(editor)).toEqual(before);
    expect(editor._engine).toBe(before.engine);
    expect(changed).not.toHaveBeenCalled();
    // The page's elements are not shown detached.
    expect(editor._trackLinkState(kick.trackId)).toBe('live');
  });

  it('a clip id under a new track id: throws naming the clip id', async () => {
    const editor: Any = await mountEditor();
    const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    const clipId = kick.querySelector('daw-midi-clip').clipId;
    const own = editor.arrangement;
    const before = stateOf(editor);
    const sharing = createArrangement({
      tracks: own.getTracks().map((t: Any) => ({ ...t, id: crypto.randomUUID() })),
    });

    expect(() => (editor.arrangement = sharing)).toThrow('clip id "' + clipId + '"');

    expect(stateOf(editor)).toEqual(before);
  });

  it('while another arrangement is played, that one stays', async () => {
    const { editor, own, copy } = await copyPlayed();
    const before = stateOf(editor);

    expect(() => (editor.arrangement = createArrangement({ tracks: own.getTracks() }))).toThrow(
      Error
    );

    expect(editor.arrangement).toBe(copy);
    expect(stateOf(editor)).toEqual(before);
  });

  it('the error says what to hand in instead', async () => {
    const editor: Any = await mountEditor();
    await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    const own = editor.arrangement;
    expect(() => (editor.arrangement = createArrangement({ tracks: own.getTracks() }))).toThrow(
      /^\[dawcore\] editor\.arrangement was not changed: .*Hand in a copy with new ids/
    );
  });
});

describe('the ids the page holds outside the own arrangement are refused too', () => {
  it('a page track the own arrangement let go of: its track id', async () => {
    const editor: Any = await mountEditor();
    const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    const own = editor.arrangement;
    const saved = own.getTracks();
    own.removeTrack(kick.trackId);
    await tick(2);
    // Fixture guard: the element stays, detached.
    expect(editor._trackLinkState(kick.trackId)).toBe('detached');

    expect(() => (editor.arrangement = createArrangement({ tracks: saved }))).toThrow(
      'track id "' + kick.trackId + '"'
    );
    expect(editor.arrangement).toBe(own);
  });

  it('a page track the own arrangement let go of: its clip id', async () => {
    const editor: Any = await mountEditor();
    const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    const clipId = kick.querySelector('daw-midi-clip').clipId;
    const own = editor.arrangement;
    const saved = own.getTracks().map((t: Any) => ({ ...t, id: crypto.randomUUID() }));
    own.removeTrack(kick.trackId);
    await tick(2);

    expect(() => (editor.arrangement = createArrangement({ tracks: saved }))).toThrow(
      'clip id "' + clipId + '"'
    );
    expect(editor.arrangement).toBe(own);
  });

  it('a <daw-track src> the own arrangement let go of: the clip id of its shorthand', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const editor: Any = await mountEditor({
      before: (e) => stubPeakPipeline(e),
      html: '<daw-track name="S" src="/a.wav"></daw-track>',
    });
    const trackEl = editor.querySelector('daw-track');
    const own = editor.arrangement;
    await vi.waitFor(() => expect(own.getTracks()[0]?.clips).toHaveLength(1));
    const clipId = own.getTracks()[0].clips[0].id;
    const saved = own.getTracks().map((t: Any) => ({ ...t, id: crypto.randomUUID() }));
    own.removeTrack(trackEl.trackId);
    await tick(2);
    // Fixture guard: no <daw-midi-clip> declared it; the editor's record of the take names it.
    expect(editor.querySelector('daw-audio-clip, daw-midi-clip')).toBeNull();
    expect(editor._extras.get(trackEl.trackId).peaksSrc.has(clipId)).toBe(true);

    expect(() => (editor.arrangement = createArrangement({ tracks: saved }))).toThrow(
      'clip id "' + clipId + '"'
    );
    expect(editor.arrangement).toBe(own);
  });

  it('a page track waiting for an adapter: its track id', async () => {
    const editor: Any = await mountEditor({
      adapter: null,
      html: '<daw-track name="A" kind="midi"></daw-track>',
    });
    const trackEl = editor.querySelector('daw-track');
    const own = editor.arrangement;
    // Fixture guard: listed, not in the own arrangement yet.
    expect(editor.tracks.map((t: Any) => t.trackId)).toEqual([trackEl.trackId]);
    expect(ids(own)).toEqual([]);
    const handed = createArrangement({
      tracks: [{ ...createTrack({ name: 'X', kind: 'midi', clips: [] }), id: trackEl.trackId }],
    });

    expect(() => (editor.arrangement = handed)).toThrow('track id "' + trackEl.trackId + '"');
    expect(editor.arrangement).toBe(own);
  });

  it('a <daw-audio-clip> of a page track waiting for an adapter: its clip id', async () => {
    const editor: Any = await mountEditor({
      adapter: null,
      html: '<daw-track name="A"><daw-audio-clip src="/a.wav" duration="1"></daw-audio-clip></daw-track>',
    });
    const clipId = editor.querySelector('daw-audio-clip').clipId;
    const own = editor.arrangement;
    const handed = createArrangement({
      tracks: [
        {
          ...createTrack({ name: 'X', kind: 'audio', clips: [] }),
          id: 'handed-1',
          clips: [{ id: clipId, src: '/a.wav', start: 0, duration: 1 }],
        },
      ],
    });

    expect(() => (editor.arrangement = handed)).toThrow('clip id "' + clipId + '"');
    expect(editor.arrangement).toBe(own);
  });
});

describe('ids the app’s arrangements share with each other are not the page’s', () => {
  it('two arrangements of file tracks with the same ids: A, then B, then A again', async () => {
    const editor: Any = await mountEditor();
    const a = createArrangement();
    editor.arrangement = a;
    await tick(2);
    const fileTrack = await loadOneFile(editor, 'one');
    // Fixture guard: the editor's record of the take names the file's clip.
    const clipId = a.getTracks()[0].clips[0].id;
    expect(editor._extras.get(fileTrack).peaksSrc.has(clipId)).toBe(true);
    const b = createArrangement({ tracks: a.getTracks() });

    expect(() => (editor.arrangement = b)).not.toThrow();
    expect(editor.arrangement).toBe(b);
    expect(() => (editor.arrangement = a)).not.toThrow();
    expect(editor.arrangement).toBe(a);
  });
});

describe('where the shared id is', () => {
  /**
   * A page track, Kick, then a track with no element (`addTrack`), whose ids
   * only the own arrangement holds; one MIDI clip each.
   */
  async function twoTracks() {
    const editor: Any = await mountEditor();
    const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    const added: string = await editor.addTrack({ name: 'Added', midi: { notes: NOTES } });
    const own = editor.arrangement;
    // Fixture guard: the second track of the own arrangement, no element.
    expect(ids(own)).toEqual([kick.trackId, added]);
    return { editor, own, kick, added };
  }
  const fresh = (id: string, clips: Any[] = []) => ({
    ...createTrack({ name: 'X', kind: 'audio', clips: [] }),
    id,
    clips,
  });

  it("the own arrangement's second track", async () => {
    const { editor, own, added } = await twoTracks();
    const handed = createArrangement({ tracks: [{ ...own.getTracks()[1], clips: [] }] });
    expect(() => (editor.arrangement = handed)).toThrow('track id "' + added + '"');
  });

  it("the handed-in arrangement's second track", async () => {
    const { editor, own, kick } = await twoTracks();
    const handed = createArrangement({
      tracks: [fresh('handed-1'), { ...own.getTracks()[0], clips: [] }],
    });
    expect(() => (editor.arrangement = handed)).toThrow('track id "' + kick.trackId + '"');
  });

  it("a clip of the own arrangement's second track, second in its handed-in track", async () => {
    const { editor, own } = await twoTracks();
    const clipId = own.getTracks()[1].clips[0].id;
    const handed = createArrangement({
      tracks: [
        fresh('handed-1', [
          { id: 'handed-clip', src: '/a.wav', start: 0, duration: 1 },
          { id: clipId, src: '/a.wav', start: 2, duration: 1 },
        ]),
      ],
    });
    expect(() => (editor.arrangement = handed)).toThrow('clip id "' + clipId + '"');
  });
});

describe('setting the arrangement played again', () => {
  it('changes nothing, also after the app made an id shared', async () => {
    const { editor, own, copy } = await copyPlayed();
    // The app's to avoid: an id of the own arrangement added to the copy.
    copy.addTrack(own.getTracks()[0]);
    await tick(2);
    const changed = vi.fn();
    editor.addEventListener('daw-arrangement-change', changed);
    const engine = editor._engine;

    expect(() => (editor.arrangement = copy)).not.toThrow();
    await tick(2);

    expect(editor.arrangement).toBe(copy);
    expect(editor._engine).toBe(engine);
    expect(changed).not.toHaveBeenCalled();
  });
});

describe('an id the app makes shared after hand-in (the app’s to avoid)', () => {
  it('a page <daw-track> removal acts on the own arrangement; the copy keeps its track', async () => {
    const { editor, own, copy, kick } = await copyPlayed();
    const kickTrack = own.getTracks().find((t: Any) => t.id === kick.trackId);
    copy.addTrack(kickTrack);
    await tick(2);

    kick.remove();
    await tick(3);

    expect(ids(own)).not.toContain(kick.trackId);
    expect(ids(copy)).toContain(kick.trackId);
    expect(editor.arrangement).toBe(copy);
  });

  it('a page track the own arrangement let go of goes from its undo states, not the copy', async () => {
    const { editor, own, copy, kick } = await copyPlayed();
    const kickTrack = own.getTracks().find((t: Any) => t.id === kick.trackId);
    own.removeTrack(kick.trackId);
    copy.addTrack(kickTrack);
    await tick(2);

    kick.remove();
    await tick(3);
    editor.arrangement = null;
    await tick(2);
    own.undo();
    await tick(2);

    expect(ids(own)).not.toContain(kick.trackId);
    expect(ids(copy)).toContain(kick.trackId);
  });

  /** The copy played also holds a track under Kick's id, with a clip of its own. */
  async function sharedId() {
    const s = await copyPlayed();
    const id: string = s.kick.trackId;
    const track = s.own.getTracks()[0];
    s.copy.addTrack({
      ...track,
      name: 'Shared',
      clips: [{ ...track.clips[0], id: 'shared-clip' }],
    });
    await tick(2);
    const removed: string[] = [];
    s.editor.addEventListener('daw-track-removed', (e: Any) => removed.push(e.detail.trackId));
    return { ...s, id, removed, ownBefore: s.own.getTracks() };
  }

  it('removeTrack() removes the track of the copy, one undo step; the page keeps its own', async () => {
    const { editor, own, copy, kick, id, removed, ownBefore } = await sharedId();
    editor.removeTrack(id);
    await tick(3);
    expect(ids(copy)).not.toContain(id);
    expect(own.getTracks()).toBe(ownBefore);
    expect(own.canUndo).toBe(false);
    expect(kick.isConnected).toBe(true);
    expect(removed).toEqual([id]);

    copy.undo();
    await tick(2);
    expect(ids(copy)).toContain(id);
    editor.removeTrack(id);

    // The page's track is live again, drawn, and goes with its element.
    editor.arrangement = null;
    await tick(3);
    expect(editor._trackLinkState(id)).toBe('live');
    expect(editor._extras.has(id)).toBe(true);
    kick.name = 'Kick 2';
    await tick(2);
    expect(own.getTracks()[0].name).toBe('Kick 2');
    kick.remove();
    await tick(3);
    expect(ids(own)).not.toContain(id);
  });

  it('a <daw-midi-clip> put into the page track enters the own arrangement', async () => {
    const { own, copy, kick, id } = await sharedId();
    const played = copy.getTracks();
    const el: Any = document.createElement('daw-midi-clip');
    el.midiNotes = NOTES;
    el.start = 4;
    kick.append(el);
    await tick(3);
    expect(own.getTracks().find((t: Any) => t.id === id).clips).toHaveLength(2);
    expect(copy.getTracks()).toBe(played);
  });

  it('addClip() goes by the kind of the track in the copy', async () => {
    const { editor, copy, kick } = await copyPlayed();
    copy.addTrack({
      ...createTrack({ name: 'Audio', kind: 'audio', clips: [] }),
      id: kick.trackId,
    });
    await tick(2);
    void editor.addClip(kick.trackId, { src: '/a.wav' }).catch(() => {});
    expect(copy.getTracks()[2].clips).toHaveLength(1);
  });

  /** Kick taken out of the page, then an arrangement handed in with a track of its id. */
  async function idLeftBehind() {
    const editor: Any = await mountEditor();
    const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    const id: string = kick.trackId;
    const own = editor.arrangement;
    kick.remove();
    await tick(3);
    const handed = createArrangement({
      tracks: [{ ...createTrack({ name: 'App', kind: 'midi', clips: [] }), id }],
    });
    editor.arrangement = handed;
    await tick(2);
    return { editor, own, handed, kick, id };
  }

  it.each([
    ['', false],
    [', also when the app’s track was removed meanwhile', true],
  ])(
    'a <daw-track> put back enters the own arrangement after the swap%s',
    async (_title, removes) => {
      const { editor, own, handed, kick, id } = await idLeftBehind();
      const played = handed.getTracks();
      editor.append(kick);
      await tick(3);
      expect(handed.getTracks()).toBe(played);
      expect(ids(own)).toEqual([]);
      if (removes) {
        editor.removeTrack(id);
        await tick(2);
        expect(ids(handed)).toEqual([]);
      }

      editor.arrangement = null;
      await tick(3);
      expect(own.getTracks().map((t: Any) => [t.id, t.name, t.clips.length])).toEqual([
        [id, 'Kick', 1],
      ]);
      expect(editor._trackLinkState(id)).toBe('live');
    }
  );

  it.each(['before', 'after'])(
    'a <daw-track> put back %s the swap back enters also when the app’s track was given settings',
    async (when) => {
      const { editor, own, kick, id } = await idLeftBehind();
      editor.updateTrack(id, { spectrogramConfig: { fftSize: 512 } });
      expect(editor._extras.has(id)).toBe(true);
      if (when === 'before') editor.append(kick);
      await tick(3);
      editor.arrangement = null;
      await tick(2);
      if (when === 'after') editor.append(kick);
      await tick(3);
      expect(ids(own)).toEqual([id]);
      expect(editor._trackLinkState(id)).toBe('live');
    }
  );

  it('the same for a <daw-track> that removeTrack() took out', async () => {
    const editor: Any = await mountEditor();
    const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    const own = editor.arrangement;
    editor.removeTrack(kick.trackId);
    await tick(3);
    editor.arrangement = createArrangement({
      tracks: [{ ...createTrack({ name: 'App', kind: 'midi', clips: [] }), id: kick.trackId }],
    });
    editor.updateTrack(kick.trackId, { spectrogramConfig: { fftSize: 512 } });
    editor.arrangement = null;
    editor.append(kick);
    await tick(3);
    expect(ids(own)).toEqual([kick.trackId]);
  });

  it('a property set in the task of the put-back is the element’s, not the app’s track’s', async () => {
    const { editor, own, handed, kick } = await idLeftBehind();
    const mix = handed.getMixer();
    editor.append(kick);
    kick.volume = 0.3;
    await tick(3);
    expect(handed.getMixer()).toEqual(mix);
    editor.arrangement = null;
    await tick(3);
    expect(own.getMixer().get(kick.trackId).volume).toBe(0.3);
  });

  it('a <daw-track> put back and taken out at once leaves the track of the copy', async () => {
    const { editor, handed, kick, id } = await idLeftBehind();
    const played = handed.getTracks();
    const removed = vi.fn();
    editor.addEventListener('daw-track-removed', removed);
    editor.updateTrack(id, { spectrogramConfig: { fftSize: 512 } });
    editor.append(kick);
    kick.remove();
    await tick(3);
    expect(editor._extras.get(id).spectrogramConfig).toEqual({ fftSize: 512 });
    expect(handed.getTracks()).toBe(played);
    expect(handed.canUndo).toBe(false);
    expect(removed).not.toHaveBeenCalled();
  });

  it('a move of the page track the own arrangement let go of does not enter it again', async () => {
    const { editor, own, copy, kick } = await copyPlayed();
    const kickTrack = own.getTracks()[0];
    own.removeTrack(kick.trackId);
    copy.addTrack(kickTrack);
    await tick(2);
    editor.append(kick);
    await tick(3);
    editor.arrangement = null;
    await tick(3);
    expect(ids(own)).not.toContain(kick.trackId);
  });

  it('a <daw-midi-clip> of a shared id: its element acts on the clip of the own arrangement', async () => {
    const { own, copy, kick } = await copyPlayed();
    const clipsOf = (a: Any) => a.getTracks().find((t: Any) => t.id === kick.trackId).clips;
    copy.addTrack(own.getTracks()[0]);
    await tick(2);
    const played = copy.getTracks();
    const clipEl = kick.querySelector('daw-midi-clip');
    clipEl.remove();
    await tick(3);
    expect(clipsOf(own)).toHaveLength(0);
    kick.append(clipEl);
    await tick(3);
    expect(clipsOf(own)).toHaveLength(1);
    // Let go of by the own arrangement, then taken out of the page.
    own.updateTrack(kick.trackId, (t: Any) => ({ ...t, clips: [] }));
    await tick(2);
    clipEl.remove();
    await tick(3);
    expect(copy.getTracks()).toBe(played);
  });

  it('addClip() on the track of the copy goes on, and it is not ready again, when the page’s element goes', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const editor: Any = await mountEditor({ before: (e) => stubPeakPipeline(e) });
    const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    const handed = createArrangement();
    editor.arrangement = handed;
    handed.addTrack({
      ...createTrack({ name: 'App', kind: 'audio', clips: [] }),
      id: kick.trackId,
    });
    await tick(3);
    const added = editor.addClip(kick.trackId, { src: '/a.wav' });
    kick.remove();
    await expect(added).resolves.toEqual(expect.any(String));
    await tick(3);

    const ready = vi.fn();
    editor.addEventListener('daw-track-ready', (e: Any) => ready(e.detail.trackId));
    handed.addTrack({ ...createTrack({ name: 'Other', kind: 'audio', clips: [] }), id: 'other' });
    await tick(3);
    expect(ready.mock.calls).toEqual([['other']]);
  });

  it('a clip moved into the page track goes by the kind of that track', async () => {
    const editor: Any = await mountEditor();
    const a = await appendTrackElement(editor, { name: 'A', midi: { notes: NOTES } });
    const b = await appendTrackElement(editor, { name: 'B', midi: { notes: NOTES } });
    const own = editor.arrangement;
    // Back by an Undo, with no element: the editor has no settings for it.
    editor.removeTrack(b.trackId);
    await tick(3);
    own.undo();
    await tick(1);
    expect(editor._extras.has(b.trackId)).toBe(false);
    const handed = createArrangement();
    editor.arrangement = handed;
    handed.addTrack({ ...createTrack({ name: 'App', kind: 'audio', clips: [] }), id: b.trackId });
    const refused = vi.fn();
    editor.addEventListener('daw-clip-error', refused);
    const clipEl = a.querySelector('daw-midi-clip');
    own.updateTrack(a.trackId, (t: Any) => ({ ...t, clips: [{ ...t.clips[0], start: 8 }] }));
    // The clip announces itself before the element it is in.
    b.append(clipEl);
    editor.append(b);
    await tick(3);
    expect(refused).not.toHaveBeenCalled();
    expect(own.getTracks().map((t: Any) => t.clips.length)).toEqual([0, 2]);
  });

  it('removeTrack() of the track played keeps the render mode of an own track with no element', async () => {
    const editor: Any = await mountEditor();
    const own = editor.arrangement;
    const id = await loadOneFile(editor, 'Own');
    editor.updateTrack(id, { renderMode: 'spectrogram' });
    const handed = createArrangement();
    editor.arrangement = handed;
    handed.addTrack({ ...createTrack({ name: 'App', kind: 'audio', clips: [] }), id });
    editor.removeTrack(id);
    expect(ids(handed)).toEqual([]);
    editor.arrangement = null;
    await tick(2);
    expect(ids(own)).toEqual([id]);
    expect(editor.tracks[0].renderMode).toBe('spectrogram');
  });

  it('a <daw-midi-clip> taken out while the editor is out of the page goes from the own arrangement', async () => {
    const { editor, own, copy, kick } = await copyPlayed();
    copy.addTrack(own.getTracks()[0]);
    await tick(2);
    const played = copy.getTracks();
    editor.remove();
    await tick(2);
    kick.querySelector('daw-midi-clip').remove();
    document.body.append(editor);
    await tick(3);
    expect(own.getTracks()[0].clips).toEqual([]);
    expect(copy.getTracks()).toBe(played);
  });

  it('a new src of the page track leaves the track of the copy', async () => {
    stubFetch({ '/a.wav': 'ok', '/new.wav': 'ok' });
    const editor: Any = await mountEditor({
      before: (e) => stubPeakPipeline(e),
      html: '<daw-track name="S" src="/a.wav"></daw-track>',
    });
    const trackEl = editor.querySelector('daw-track');
    await vi.waitFor(() => expect(editor.arrangement.getTracks()[0]?.clips).toHaveLength(1));
    const handed = createArrangement();
    editor.arrangement = handed;
    handed.addTrack({
      ...createTrack({ name: 'App', kind: 'audio', clips: [] }),
      id: trackEl.trackId,
    });
    await tick(2);
    const played = handed.getTracks();
    trackEl.src = '/new.wav';
    await tick(3);
    expect(handed.getTracks()).toBe(played);
  });

  it('a render mode set on the track played is the page track’s after the swap back', async () => {
    const editor: Any = await mountEditor();
    const id: string = (await appendTrackElement(editor, { name: 'Vox' })).trackId;
    const modes = () => editor.tracks.map((t: Any) => [t.trackId, t.renderMode]);
    expect(modes()).toEqual([[id, 'waveform']]);
    const handed = createArrangement();
    editor.arrangement = handed;
    handed.addTrack({ ...createTrack({ name: 'App', kind: 'audio', clips: [] }), id });
    await tick(2);
    editor.updateTrack(id, { renderMode: 'spectrogram' });
    expect(modes()).toEqual([[id, 'spectrogram']]);
    editor.arrangement = null;
    await tick(2);
    expect(modes()).toEqual([[id, 'spectrogram']]);
  });

  it('the other calls by id change the copy alone', async () => {
    const { editor, own, copy, id, ownBefore } = await sharedId();
    const ownMix = own.getMixer().get(id);
    const shared = (): Any => copy.getTracks().find((t: Any) => t.id === id);
    editor.updateTrack(id, { name: 'N', volume: 0.3, muted: true });
    editor.reorderTrack(id, 0);
    editor.updateClip('shared-clip', { start: 2 });
    expect([ids(copy)[0], shared().name, shared().clips[0].start]).toEqual([id, 'N', 2]);
    editor.removeClip('shared-clip');
    expect(shared().clips).toEqual([]);
    await tick(2);
    expect(own.getTracks()).toBe(ownBefore);
    expect(own.getMixer().get(id)).toEqual(ownMix);
  });
});

describe('a copy with new ids played', () => {
  it('a page <daw-track> removal takes the own track out; the copy keeps its tracks', async () => {
    const { editor, own, copy, kick } = await copyPlayed();
    const id = kick.trackId;
    kick.remove();
    await vi.waitFor(() => expect(ids(own)).not.toContain(id));
    expect(copy.getTracks()).toHaveLength(2);
    expect(copy.getTracks().every((t: Any) => t.clips.length === 1)).toBe(true);
    // Rule (#994): the page's removal is no undo step.
    expect(own.canUndo).toBe(false);
    expect(editor._extras.has(id)).toBe(false);
  });

  it('a page <daw-midi-clip> removal takes the own clip out; the copy keeps its clips', async () => {
    const { own, copy, kick } = await copyPlayed();
    const id = kick.trackId;
    const clipEl = kick.querySelector('daw-midi-clip');
    clipEl.remove();
    await vi.waitFor(() =>
      expect(own.getTracks().find((t: Any) => t.id === id).clips).toHaveLength(0)
    );
    expect(copy.getTracks().every((t: Any) => t.clips.length === 1)).toBe(true);
  });

  it('removeClip of a page clip the copy does not hold is refused, naming it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, own, kick } = await copyPlayed();
    const clipEl = kick.querySelector('daw-midi-clip');
    editor.removeClip(clipEl.clipId);
    await tick(2);
    expect(clipEl.isConnected).toBe(true);
    expect(own.getTracks().find((t: Any) => t.id === kick.trackId).clips).toHaveLength(1);
    expect(warn.mock.calls.some((c) => /removeClip.*arrangement played/.test(String(c[0])))).toBe(
      true
    );
  });

  it("removeTrack and the strip's remove button act on the copy", async () => {
    const { editor, own, copy, kick } = await copyPlayed();
    const [first, second] = ids(copy);
    editor.removeTrack(first);
    await tick(2);
    expect(ids(copy)).toEqual([second]);
    const strip = [...editor.shadowRoot.querySelectorAll('daw-track-controls')].find(
      (s: Any) => s.trackId === second
    ) as Any;
    await strip.updateComplete;
    const remove = strip.shadowRoot.querySelector('daw-remove-track-button');
    await remove.updateComplete;
    remove.shadowRoot.querySelector('button').click();
    await tick(2);
    expect(ids(copy)).toEqual([]);
    expect(ids(own)).toHaveLength(2);
    expect(kick.isConnected).toBe(true);
  });

  it('removeClip of a clip only a waiting own track holds is refused, naming the clip', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor: Any = await mountEditor();
    await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    editor.arrangement = createArrangement({ tracks: [] });
    await editor.updateComplete;
    // A track of the own arrangement still waiting to enter, with a clip.
    const waiting = { descriptor: { clips: [{ clipId: 'p1' }] }, mix: {} };
    editor._pending = new Map(editor._pending).set('waiting', waiting);
    editor.removeClip('p1');
    expect(editor._pending.get('waiting')).toBe(waiting);
    const messages = warn.mock.calls.map((c) => String(c[0]));
    expect(messages).toContain(
      '[dawcore] removeClip: no clip "p1" in the arrangement played; nothing removed'
    );
    expect(messages.some((m) => m.includes('"waiting"'))).toBe(false);
  });

  it('a failed clip of the played arrangement removed and brought back by Undo is announced again', async () => {
    stubFetch({ '/missing.wav': 404 });
    const editor: Any = await mountEditor({ before: (e) => stubPeakPipeline(e) });
    const errors: string[] = [];
    editor.addEventListener('daw-clip-error', (e: CustomEvent) => errors.push(e.detail.clipId));
    await appendTrackElement(editor, {
      name: 'Vox',
      clips: [{ src: '/missing.wav' }],
    });
    await vi.waitFor(() => expect(errors).toHaveLength(1), { timeout: 3000 });
    const copy = copyWithNewIds(editor.arrangement);
    const clipId = copy.getTracks()[0].clips[0].id;
    errors.length = 0;
    editor.arrangement = copy;
    await vi.waitFor(() => expect(errors).toEqual([clipId]), { timeout: 1500 });
    errors.length = 0;
    editor.removeClip(clipId);
    await tick(2);
    expect(copy.getTracks()[0].clips).toHaveLength(0);
    copy.undo();
    await vi.waitFor(() => expect(errors).toEqual([clipId]), { timeout: 1500 });
  });
});

describe('refuse: while handed in, the methods act only on the arrangement played', () => {
  async function freshHandedIn() {
    const editor: Any = await mountEditor();
    const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    const dropped: string = await editor.addTrack({ name: 'Dropped', midi: { notes: NOTES } });
    const own = editor.arrangement;
    const handed = createArrangement({
      tracks: [{ ...own.getTracks()[0], id: 'other-1', clips: [] }],
    });
    editor.arrangement = handed;
    await tick(2);
    return { editor, own, handed, kick, dropped };
  }

  it('removeTrack of a page track the played arrangement does not hold warns and changes nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, own, handed, kick } = await freshHandedIn();
    editor.removeTrack(kick.trackId);
    await tick(2);
    expect(kick.isConnected).toBe(true);
    expect(ids(own)).toContain(kick.trackId);
    expect(ids(handed)).toEqual(['other-1']);
    expect(warn.mock.calls.some((c) => /removeTrack.*arrangement played/.test(String(c[0])))).toBe(
      true
    );
  });

  it('removeTrack of an element-less track of the own arrangement is refused too', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, own, dropped } = await freshHandedIn();
    editor.removeTrack(dropped);
    await tick(2);
    expect(ids(own)).toContain(dropped);
    expect(warn.mock.calls.some((c) => /removeTrack.*arrangement played/.test(String(c[0])))).toBe(
      true
    );
  });

  it("allow-undone: a track the played arrangement's Undo took out is removed for good, as on the own one", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, handed } = await freshHandedIn();
    // #994: editor.addTrack() is no longer an undo step (the Undo below took
    // it out); a loadFiles() call is one (loadOneFile).
    const added = await loadOneFile(editor, 'Late');
    expect(ids(handed)).toContain(added);
    handed.undo();
    expect(ids(handed)).not.toContain(added);
    editor.removeTrack(added);
    await tick(2);
    expect(warn.mock.calls.some((c) => /removeTrack/.test(String(c[0])))).toBe(false);
    handed.redo();
    expect(ids(handed)).not.toContain(added);
  });

  it('allow-undone holds after an earlier removeTrack() of that track was undone', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, handed } = await freshHandedIn();
    const added = await loadOneFile(editor, 'Late');
    editor.removeTrack(added);
    handed.undo(); // the removal
    editor.updateTrack(added, { spectrogramConfig: { fftSize: 512 } });
    handed.undo(); // the load
    expect(ids(handed)).not.toContain(added);
    editor.removeTrack(added);
    expect(warn.mock.calls.some((c) => /removeTrack/.test(String(c[0])))).toBe(false);
    expect(handed.canRedo).toBe(false);
  });

  it('removeTrack of a file’s track in the played arrangement drops its settings', async () => {
    const { editor } = await freshHandedIn();
    const added = await loadOneFile(editor, 'Late');
    expect(editor._extras.has(added)).toBe(true);
    editor.removeTrack(added);
    expect(editor._extras.has(added)).toBe(false);
  });

  it('an element-less track of the own arrangement that an Undo took out stays refused', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor: Any = await mountEditor();
    const own = editor.arrangement;
    // #994: editor.addTrack() is no longer an undo step (the Undo below took
    // nothing out); a loadFiles() call is one (loadOneFile).
    const late = await loadOneFile(editor, 'Late');
    own.undo();
    expect(ids(own)).not.toContain(late);
    editor.arrangement = createArrangement({ tracks: [] });
    await tick(2);
    editor.removeTrack(late);
    await tick(2);
    expect(warn.mock.calls.some((c) => /removeTrack.*arrangement played/.test(String(c[0])))).toBe(
      true
    );
    editor.arrangement = null;
    own.redo();
    expect(ids(own)).toContain(late);
    expect(editor._extras.has(late)).toBe(true);
  });

  it("with the own arrangement played, a handed-in arrangement's undone track is refused", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, handed } = await freshHandedIn();
    // #994: editor.addTrack() is no longer an undo step (the Undo below took
    // it out); a loadFiles() call is one (loadOneFile).
    const added = await loadOneFile(editor, 'Late');
    handed.undo();
    expect(ids(handed)).not.toContain(added);
    editor.arrangement = null;
    await tick(2);
    editor.removeTrack(added);
    expect(warn.mock.calls.some((c) => /removeTrack.*arrangement played/.test(String(c[0])))).toBe(
      true
    );
    expect(handed.canRedo).toBe(true);
    expect(editor._extras.has(added)).toBe(true);
  });

  it('nothing handed in: an undone track that got extras back is removed for good, as on dev', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor: Any = await mountEditor();
    const own = editor.arrangement;
    // #994: editor.addTrack() is no longer an undo step (the second Undo
    // below took it out); a loadFiles() call is one (loadOneFile).
    const id = await loadOneFile(editor, 'Late');
    editor.removeTrack(id);
    await tick(2);
    own.undo(); // the track is back, with no extras
    editor.updateTrack(id, { renderMode: 'spectrogram' }); // extras again, outside an entry
    expect(orchestrator.registered).toHaveLength(1); // the switch handed the clip's audio over
    own.undo(); // the load: the track is out
    expect(ids(own)).not.toContain(id);
    editor.removeTrack(id);
    await tick(2);
    expect(warn.mock.calls.some((c) => /removeTrack/.test(String(c[0])))).toBe(false);
    expect(own.canRedo).toBe(false);
    expect(orchestrator.unknown).toEqual([]); // no release of audio it does not hold
  });

  it('the record of where a track entered holds no arrangement strongly', async () => {
    // A swap back must not keep the app's arrangement alive through it.
    const { editor } = await freshHandedIn();
    expect(editor._enteredInto).toBeInstanceOf(WeakMap);
  });

  it('removeClip of a page clip the played arrangement does not hold warns and changes nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, own, kick } = await freshHandedIn();
    const clipEl = kick.querySelector('daw-midi-clip');
    editor.removeClip(clipEl.clipId);
    await tick(2);
    expect(clipEl.isConnected).toBe(true);
    expect(own.getTracks().find((t: Any) => t.id === kick.trackId).clips).toHaveLength(1);
    expect(warn.mock.calls.some((c) => /removeClip.*arrangement played/.test(String(c[0])))).toBe(
      true
    );
  });
});

describe('daw-track-removed while a copy is played', () => {
  it('a page removal takes the own arrangement’s track out and sends it', async () => {
    const { editor, own, copy, kick } = await copyPlayed();
    const removed: string[] = [];
    editor.addEventListener('daw-track-removed', (e: CustomEvent) =>
      removed.push(e.detail.trackId)
    );

    kick.remove();
    await tick(3);

    expect(ids(own)).not.toContain(kick.trackId);
    expect(copy.getTracks()).toHaveLength(2);
    expect(removed).toEqual([kick.trackId]);
  });

  it('also of a track an Undo brought back, whose element the page put back', async () => {
    const editor: Any = await mountEditor();
    const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    const own = editor.arrangement;
    editor.removeTrack(kick.trackId);
    await tick(2);
    own.undo();
    editor.append(kick);
    await tick(3);
    editor.arrangement = createArrangement();
    const removed = vi.fn();
    editor.addEventListener('daw-track-removed', removed);
    kick.remove();
    await tick(3);
    expect(ids(own)).toEqual([]);
    expect(removed).toHaveBeenCalledTimes(1);
  });

  it('such a track let go of: its element is detached, moves without entering, and its id is free once it goes', async () => {
    const editor: Any = await mountEditor();
    const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    const own = editor.arrangement;
    const saved = own.getTracks();
    editor.removeTrack(kick.trackId);
    await tick(2);
    own.undo();
    editor.append(kick);
    await tick(3);
    own.removeTrack(kick.trackId);
    await tick(2);
    expect(editor._trackLinkState(kick.trackId)).toBe('detached');
    editor.prepend(kick);
    await tick(3);
    expect(ids(own)).toEqual([]);

    kick.remove();
    await tick(3);
    expect(() => (editor.arrangement = createArrangement({ tracks: saved }))).not.toThrow();
  });

  it('also when a listener of the removal sets an arrangement that holds no track', async () => {
    const { editor, own, kick } = await copyPlayed();
    const third = createArrangement({});
    const removed: string[] = [];
    editor.addEventListener('daw-track-removed', (e: CustomEvent) =>
      removed.push(e.detail.trackId)
    );
    const stop = own.subscribe(() => {
      stop();
      editor.arrangement = third;
      editor.seekTo(1);
    });

    kick.remove();
    await tick(3);

    expect(editor.arrangement).toBe(third);
    expect(ids(own)).not.toContain(kick.trackId);
    expect(removed).toEqual([kick.trackId]);
    // The cursor the listener set in that arrangement stays.
    expect(editor.currentTime).toBe(1);
  });

  it('not when a listener brings an editor.removeTrack() back', async () => {
    const editor: Any = await mountEditor();
    const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    const own = editor.arrangement;
    const removed = vi.fn();
    editor.addEventListener('daw-track-removed', removed);
    const stop = own.subscribe(() => {
      stop();
      own.undo();
    });

    editor.removeTrack(kick.trackId);
    await tick(3);

    expect(ids(own)).toContain(kick.trackId);
    expect(removed).not.toHaveBeenCalled();
  });
});
