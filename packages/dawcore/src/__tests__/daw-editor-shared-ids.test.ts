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
import type { ClipRegistration } from '@dawcore/spectrogram';
import { resetOrchestratorRecord } from './helpers/stand-in-orchestrator';
import {
  appendTrackElement,
  makeAudioFile,
  makeFakeAdapter,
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
  await import('../elements/daw-clip');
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
const clipIdsOf = (a: Any, trackId: string) =>
  a
    .getTracks()
    .find((t: Any) => t.id === trackId)
    ?.clips.map((c: Any) => c.id);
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

describe('the documented copy with new ids (COMPONENTS.md, "The Arrangement")', () => {
  it('shares no id with the page, keeps the mix, and a page removal leaves it alone', async () => {
    const editor: Any = await mountEditor();
    const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    editor.updateTrack(kick.trackId, { volume: 0.4 });
    // The snippet, as documented:
    const own = editor.arrangement;
    const mix = own.getMixer();
    const copy = createArrangement({
      tracks: own.getTracks().map((track: Any) => ({
        ...track,
        ...mix.get(track.id),
        id: crypto.randomUUID(),
        clips: track.clips.map((clip: Any) => ({ ...clip, id: crypto.randomUUID() })),
      })),
    });
    editor.arrangement = copy;
    await tick(2);
    const pageIds = new Set([kick.trackId, kick.querySelector('daw-clip').clipId]);
    const copyIds = copy.getTracks().flatMap((t: Any) => [t.id, ...t.clips.map((c: Any) => c.id)]);
    expect(copyIds.some((id: string) => pageIds.has(id))).toBe(false);
    expect(editor.tracks).toHaveLength(1);
    expect(editor.tracks[0]).toMatchObject({ name: 'Kick', volume: 0.4 });
    kick.remove();
    await tick(3);
    expect(copy.getTracks()).toHaveLength(1);
    expect(ids(own)).toHaveLength(0);
  });
});

describe('a handed-in arrangement sharing the page tracks ids', () => {
  it('a page <daw-track> removal acts on the own arrangement; the played one keeps the track', async () => {
    const { editor, own, handed, kick } = await sharedSetup();
    const id = kick.trackId;
    kick.remove();
    await vi.waitFor(() => expect(ids(own)).not.toContain(id));
    expect(ids(handed)).toContain(id);
    expect(editor.tracks.map((t: Any) => t.trackId)).toContain(id);
    // Rule (#994): the page's removal was one undo step on the own
    // arrangement (canUndo true); now it is no step, also while handed in.
    expect(own.canUndo).toBe(false);
    // What the editor keeps by id stays with the track played.
    expect(editor._extras.has(id)).toBe(true);
  });

  it('a page <daw-track> removal leaves the played track its clips, and what the editor keeps for them', async () => {
    const { editor, own, handed, kick } = await sharedSetup();
    const id = kick.trackId;
    const clipId = kick.querySelector('daw-clip').clipId;
    kick.remove();
    await vi.waitFor(() => expect(ids(own)).not.toContain(id));
    await tick(2);
    expect(clipIdsOf(handed, id)).toEqual([clipId]);
    expect(editor._extras.get(id).peaksSrc.has(clipId)).toBe(true);
  });

  it('a page <daw-track> removal leaves a loaded audio clip of the played track its buffer', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const editor: Any = await mountEditor({ before: (e) => stubPeakPipeline(e) });
    const ready: string[] = [];
    editor.addEventListener('daw-clip-ready', (e: CustomEvent) => ready.push(e.detail.clipId));
    const vox = await appendTrackElement(editor, { name: 'Vox', clips: [{ src: '/a.wav' }] });
    const id = vox.trackId;
    const clipId = vox.querySelector('daw-clip').clipId;
    await vi.waitFor(() => expect(ready).toEqual([clipId]), { timeout: 3000 });
    const own = editor.arrangement;
    const handed = createArrangement({ tracks: own.getTracks() });
    editor.arrangement = handed;
    await tick(2);
    // Fixture guard: the clip is loaded, its audio held.
    expect(editor._clipBuffers.has(clipId)).toBe(true);
    vox.remove();
    await vi.waitFor(() => expect(ids(own)).not.toContain(id));
    await tick(2);
    expect(clipIdsOf(handed, id)).toEqual([clipId]);
    expect(editor._clipBuffers.has(clipId)).toBe(true);
  });

  describe('by clip id: the played arrangement holds the clip under another track id', () => {
    /** The own tracks handed in under the id `played`, their clips' ids kept. */
    const underOtherId = (own: Any) =>
      createArrangement({
        tracks: own.getTracks().map((t: Any) => ({ ...t, id: 'played' })),
      });

    it('a page <daw-track> removal leaves a loaded audio clip its buffer and peaks, with no warning', async () => {
      const warn = vi.spyOn(console, 'warn');
      stubFetch({ '/a.wav': 'ok' });
      const editor: Any = await mountEditor({ before: (e) => stubPeakPipeline(e) });
      const ready: string[] = [];
      editor.addEventListener('daw-clip-ready', (e: CustomEvent) => ready.push(e.detail.clipId));
      const vox = await appendTrackElement(editor, { name: 'Vox', clips: [{ src: '/a.wav' }] });
      const clipId = vox.querySelector('daw-clip').clipId;
      await vi.waitFor(() => expect(ready).toEqual([clipId]), { timeout: 3000 });
      const own = editor.arrangement;
      const handed = underOtherId(own);
      editor.arrangement = handed;
      await tick(2);
      await vi.waitFor(() => expect(editor._peaksData.has(clipId)).toBe(true));
      // Fixture guard: the clip is loaded, its audio held.
      expect(editor._clipBuffers.has(clipId)).toBe(true);
      vox.remove();
      await vi.waitFor(() => expect(ids(own)).not.toContain(vox.trackId));
      await tick(2);
      expect(clipIdsOf(handed, 'played')).toEqual([clipId]);
      expect(editor._clipBuffers.has(clipId)).toBe(true);
      expect(editor._clipOffsets.has(clipId)).toBe(true);
      expect(editor._peaksData.has(clipId)).toBe(true);
      expect(warn.mock.calls.some((c) => /orphaned cache entries/.test(String(c[0])))).toBe(false);
    });

    it('a page <daw-track> removal leaves a loading audio clip its load announcement', async () => {
      const fake = makeFakeAdapter();
      stubFetch({ '/a.wav': 'ok' });
      const held = fake.holdDecode('/a.wav');
      const editor: Any = await mountEditor({
        adapter: fake.adapter,
        before: (e) => stubPeakPipeline(e),
      });
      const ready: string[] = [];
      editor.addEventListener('daw-clip-ready', (e: CustomEvent) => ready.push(e.detail.clipId));
      const vox = await appendTrackElement(editor, { name: 'Vox', clips: [{ src: '/a.wav' }] });
      const clipId = vox.querySelector('daw-clip').clipId;
      await tick(2);
      const handed = underOtherId(editor.arrangement);
      editor.arrangement = handed;
      await tick(2);
      vox.remove();
      await tick(3);
      held.resolve();
      await vi.waitFor(() => expect(ready).toEqual([clipId]), { timeout: 3000 });
      expect(clipIdsOf(handed, 'played')).toEqual([clipId]);
    });

    it('a page <daw-track> removal leaves a MIDI clip in the played track', async () => {
      const editor: Any = await mountEditor();
      const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
      const clipId = kick.querySelector('daw-clip').clipId;
      const own = editor.arrangement;
      const handed = underOtherId(own);
      editor.arrangement = handed;
      await editor.updateComplete;
      kick.remove();
      await vi.waitFor(() => expect(ids(own)).not.toContain(kick.trackId));
      await tick(2);
      expect(clipIdsOf(handed, 'played')).toEqual([clipId]);
    });
  });

  it('a page <daw-track> removal takes the record of a clip the played track does not hold', async () => {
    const editor: Any = await mountEditor();
    const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    const id = kick.trackId;
    const clipId = kick.querySelector('daw-clip').clipId;
    const own = editor.arrangement;
    // The played track has the page track's id and none of its clips.
    const handed = createArrangement({
      tracks: own.getTracks().map((t: Any) => ({ ...t, clips: [] })),
    });
    editor.arrangement = handed;
    await editor.updateComplete;
    kick.remove();
    await vi.waitFor(() => expect(ids(own)).not.toContain(id));
    await tick(2);
    expect(ids(handed)).toContain(id);
    expect(editor._extras.get(id).peaksSrc.has(clipId)).toBe(false);
  });

  it('a page <daw-clip> removal after the own arrangement let go of the clip leaves the played clip and its record', async () => {
    const { editor, own, handed, kick } = await sharedSetup();
    const id = kick.trackId;
    const clipEl = kick.querySelector('daw-clip');
    const clipId = clipEl.clipId;
    own.removeClip(clipId);
    clipEl.remove();
    await tick(3);
    expect(clipIdsOf(handed, id)).toEqual([clipId]);
    expect(editor._extras.get(id).peaksSrc.has(clipId)).toBe(true);
    // The own arrangement's clip is gone for good (#848).
    own.undo();
    expect(clipIdsOf(own, id)).not.toContain(clipId);
  });

  it('a page <daw-clip> removal after the own arrangement let go of a clip the played one does not hold: gone for good', async () => {
    const editor: Any = await mountEditor();
    const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    const id = kick.trackId;
    const clipEl = kick.querySelector('daw-clip');
    const clipId = clipEl.clipId;
    const own = editor.arrangement;
    editor.arrangement = createArrangement({
      tracks: own.getTracks().map((t: Any) => ({ ...t, clips: [] })),
    });
    await editor.updateComplete;
    own.removeClip(clipId);
    clipEl.remove();
    await tick(3);
    expect(editor._extras.get(id).peaksSrc.has(clipId)).toBe(false);
    own.undo();
    expect(clipIdsOf(own, id)).not.toContain(clipId);
  });

  it('a <daw-clip> the page removed while the editor was out leaves the played clip its record', async () => {
    const { editor, handed, kick } = await sharedSetup();
    const id = kick.trackId;
    const clipEl = kick.querySelector('daw-clip');
    const clipId = clipEl.clipId;
    editor.remove();
    clipEl.remove();
    document.body.appendChild(editor);
    editor.adapter = makeFakeAdapter().adapter;
    await tick(3);
    expect(clipIdsOf(handed, id)).toEqual([clipId]);
    expect(editor._extras.get(id).peaksSrc.has(clipId)).toBe(true);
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

  it('removeTrack of a shared id keeps what the page track needs; a reparent registers nothing twice', async () => {
    const { editor, own, kick } = await sharedSetup();
    const id = kick.trackId;
    editor.removeTrack(id);
    await tick(2);
    expect(editor._extras.has(id)).toBe(true);
    editor.remove();
    document.body.appendChild(editor);
    editor.adapter = makeFakeAdapter().adapter;
    await tick(3);
    editor.arrangement = null;
    await tick(2);
    expect(editor.arrangement).toBe(own);
    expect(editor.tracks.map((t: Any) => t.trackId).filter((t: string) => t === id)).toHaveLength(
      1
    );
    expect(editor._pending.has(id)).toBe(false);
  });

  it('a page removal of a shared id leaves an addClip waiting on the played track', async () => {
    const fake = makeFakeAdapter();
    stubFetch({ '/a.wav': 'ok' });
    fake.holdDecode('/a.wav');
    const editor: Any = await mountEditor({
      adapter: fake.adapter,
      before: (e) => stubPeakPipeline(e),
    });
    const kick = await appendTrackElement(editor, { name: 'Kick' });
    const id = kick.trackId;
    const handed = createArrangement({ tracks: editor.arrangement.getTracks() });
    editor.arrangement = handed;
    let outcome = 'pending';
    editor.addClip(id, { src: '/a.wav' }).then(
      () => (outcome = 'resolved'),
      (e: Error) => (outcome = 'rejected: ' + e.message)
    );
    await tick(2);
    kick.remove();
    await tick(3);
    expect(outcome).toBe('pending');
    expect(handed.getTracks().find((t: Any) => t.id === id)?.clips).toHaveLength(1);
  });

  it('removeClip of a shared clip id removes the played clip and leaves the page element', async () => {
    const { own, handed, kick } = await sharedSetup();
    const id = kick.trackId;
    const clipEl = kick.querySelector('daw-clip');
    const clipId = clipEl.clipId;
    const clipsOf = (a: Any) =>
      a
        .getTracks()
        .find((t: Any) => t.id === id)
        ?.clips.map((c: Any) => c.id);
    kick.closest('daw-editor').removeClip(clipId);
    await tick(2);
    expect(clipsOf(handed)).not.toContain(clipId);
    expect(clipsOf(own)).toContain(clipId);
    expect(clipEl.isConnected).toBe(true);
  });

  it('removeClip of a shared clip id whose <daw-clip> the page took out acts on the played clip, and the page removal on the own one', async () => {
    const { own, handed, kick } = await sharedSetup();
    const id = kick.trackId;
    const clipEl = kick.querySelector('daw-clip');
    const clipId = clipEl.clipId;
    const clipsOf = (a: Any) =>
      a
        .getTracks()
        .find((t: Any) => t.id === id)
        ?.clips.map((c: Any) => c.id);
    const editor = kick.closest('daw-editor');
    clipEl.remove();
    editor.removeClip(clipId);
    await tick(2);
    expect(clipsOf(handed)).not.toContain(clipId);
    expect(handed.canUndo).toBe(true);
    expect(clipsOf(own)).not.toContain(clipId);
  });

  it('removeClip finds a shared clip id on the played track that holds it, whatever the page track is', async () => {
    const editor: Any = await mountEditor();
    const kick = await appendTrackElement(editor, { name: 'Kick', midi: { notes: NOTES } });
    const clipId = kick.querySelector('daw-clip').clipId;
    // The played track has another id than the page track whose <daw-clip> has the clip id.
    const handed = createArrangement({
      tracks: editor.arrangement.getTracks().map((t: Any) => ({ ...t, id: 'played' })),
    });
    editor.arrangement = handed;
    await editor.updateComplete;
    editor.removeClip(clipId);
    await tick(2);
    expect(handed.getTracks()[0].clips).toHaveLength(0);
    expect(kick.querySelector('daw-clip').isConnected).toBe(true);
  });

  it('removeClip of a clip only a waiting own track holds is refused, naming the clip, while handed in', async () => {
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
      expect(
        warn.mock.calls.some((c) => /removeTrack.*arrangement played/.test(String(c[0])))
      ).toBe(true);
    });

    it('removeTrack of an element-less track of the own arrangement is refused too', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { editor, own, dropped } = await freshHandedIn();
      editor.removeTrack(dropped);
      await tick(2);
      expect(ids(own)).toContain(dropped);
      expect(
        warn.mock.calls.some((c) => /removeTrack.*arrangement played/.test(String(c[0])))
      ).toBe(true);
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
      expect(
        warn.mock.calls.some((c) => /removeTrack.*arrangement played/.test(String(c[0])))
      ).toBe(true);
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
      expect(
        warn.mock.calls.some((c) => /removeTrack.*arrangement played/.test(String(c[0])))
      ).toBe(true);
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
      const clipEl = kick.querySelector('daw-clip');
      editor.removeClip(clipEl.clipId);
      await tick(2);
      expect(clipEl.isConnected).toBe(true);
      expect(own.getTracks().find((t: Any) => t.id === kick.trackId).clips).toHaveLength(1);
      expect(warn.mock.calls.some((c) => /removeClip.*arrangement played/.test(String(c[0])))).toBe(
        true
      );
    });

    it('a second removeClip of a shared clip (now only in the own arrangement) is refused', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { editor, own, kick } = await sharedSetup();
      const clipEl = kick.querySelector('daw-clip');
      editor.removeClip(clipEl.clipId);
      await tick(2);
      editor.removeClip(clipEl.clipId);
      await tick(2);
      expect(clipEl.isConnected).toBe(true);
      expect(own.getTracks().find((t: Any) => t.id === kick.trackId).clips).toHaveLength(1);
      expect(warn).toHaveBeenCalled();
    });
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
    const clipId = errors[0];
    const handed = createArrangement({ tracks: editor.arrangement.getTracks() });
    editor.arrangement = handed;
    await tick(3);
    errors.length = 0;
    editor.removeClip(clipId);
    await tick(2);
    expect(handed.getTracks()[0].clips).toHaveLength(0);
    handed.undo();
    await vi.waitFor(() => expect(errors).toEqual([clipId]), { timeout: 1500 });
  });

  it("the strip's remove button of a shared id does the same", async () => {
    const { editor, own, handed, kick } = await sharedSetup();
    const id = kick.trackId;
    const strip = [...editor.shadowRoot.querySelectorAll('daw-track-controls')].find(
      (s: Any) => s.trackId === id
    ) as Any;
    await strip.updateComplete;
    const remove = strip.shadowRoot.querySelector('daw-remove-track-button');
    await remove.updateComplete;
    remove.shadowRoot.querySelector('button').click();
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

describe('daw-track-removed while the arrangement played shares the id (#966)', () => {
  it('a page removal takes the own arrangement’s track out and sends it', async () => {
    const { editor, own, handed, kick } = await sharedSetup();
    const removed: string[] = [];
    editor.addEventListener('daw-track-removed', (e: CustomEvent) =>
      removed.push(e.detail.trackId)
    );

    kick.remove();
    await tick(3);

    expect(ids(own)).not.toContain(kick.trackId);
    expect(ids(handed)).toContain(kick.trackId);
    expect(removed).toEqual([kick.trackId]);
  });

  it.each([
    ['holds no track', () => createArrangement({})],
    ['shares the id too', (own: Any) => createArrangement({ tracks: own.getTracks() })],
  ])('also when a listener of the removal sets an arrangement that %s', async (_, make) => {
    const { editor, own, kick } = await sharedSetup();
    const third = make(own);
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
