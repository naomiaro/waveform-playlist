/**
 * Findings of the second review round of #848 PR 3 (PR #919): the code
 * reviewer's probes and one low, made into tests.
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { createArrangement, type Arrangement } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';
import {
  makeFakeAdapter,
  mountEditor,
  settle,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';

const states = new WeakMap<HTMLElement, Set<string>>();
const proto = HTMLElement.prototype as unknown as { attachInternals?: () => unknown };
const original = proto.attachInternals;
beforeAll(async () => {
  proto.attachInternals = function (this: HTMLElement) {
    const set = new Set<string>();
    states.set(this, set);
    return { states: set };
  };
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
});
afterAll(() => {
  proto.attachInternals = original;
});

const editors: HTMLElement[] = [];
afterEach(() => {
  for (const e of editors.splice(0)) e.remove();
  vi.restoreAllMocks();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Editor = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type El = any;

const isDetached = (el: Element) => states.get(el as HTMLElement)?.has('detached') ?? false;
const where = (a: Arrangement, clipId: string) =>
  a
    .getTracks()
    .filter((t) => t.clips.some((c) => c.id === clipId))
    .map((t) => t.name);
function other(): Arrangement {
  return createArrangement({
    tracks: [{ ...createTrack({ name: 'Other', kind: 'midi', clips: [] }), id: 'other-1' }],
  });
}
async function mount(html: string): Promise<Editor> {
  stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok', '/c.wav': 'ok' });
  const ed: Editor = await mountEditor({ before: (e) => stubPeakPipeline(e), html });
  editors.push(ed);
  await settle(ed);
  return ed;
}
const three = () =>
  mount(
    '<daw-track name="A"><daw-audio-clip src="/a.wav"></daw-audio-clip></daw-track>' +
      '<daw-track name="B"></daw-track><daw-track name="C"></daw-track>'
  );

/**
 * A page track with one clip, which the app then removes through the own
 * arrangement (one undo step): its element shows detached, and an Undo of
 * that removal would bring the track back. #994: a page track's arrival is no
 * longer an undo step, so this helper no longer leaves the arrival for the
 * test to undo (an Undo now takes nothing out).
 */
async function detachedLate(): Promise<{ ed: Editor; own: Arrangement; late: El; clip: El }> {
  const ed = await three();
  const own: Arrangement = ed.arrangement;
  const late: El = document.createElement('daw-track');
  late.setAttribute('name', 'Late');
  late.innerHTML = '<daw-audio-clip src="/b.wav"></daw-audio-clip>';
  ed.appendChild(late);
  await tick(3);
  await settle(ed);
  own.removeTrack(late.trackId);
  await tick(2);
  expect(isDetached(late)).toBe(true);
  expect(own.canUndo).toBe(true);
  return { ed, own, late, clip: late.querySelector('daw-audio-clip') };
}

describe('review round 2 of #848 PR 3', () => {
  it('M1: after an Undo of a move, a move on and back into the earlier track moves the clip', async () => {
    const ed = await three();
    const own: Arrangement = ed.arrangement;
    const [A, B, C] = ed.querySelectorAll('daw-track');
    const clip: El = A.querySelector('daw-audio-clip');
    B.appendChild(clip);
    await tick(3);
    own.undo();
    await tick(2);
    C.appendChild(clip);
    await tick(3);
    expect(where(own, clip.clipId)).toEqual(['C']);
    B.appendChild(clip);
    await tick(3);
    expect(where(own, clip.clipId)).toEqual(['B']);
  });

  // #994: these two undid Late's arrival to detach it and checked that a Redo
  // did not bring back what the page removed meanwhile. The arrival is no
  // step now; Late is detached by the app's removal (detachedLate), and the
  // Undo of that removal is what must not bring it back.
  it('M2: a detached track removed while a handed-in arrangement is set does not come back on Undo', async () => {
    const { ed, own, late } = await detachedLate();
    ed.arrangement = other();
    late.remove();
    await tick(3);
    ed.arrangement = null;
    await tick(3);
    while (own.canUndo) own.undo();
    expect(own.getTracks().map((t) => t.name)).not.toContain('Late');
  });

  it('M2: a clip of a detached track removed while handed in does not come back on Undo', async () => {
    const { ed, own, clip } = await detachedLate();
    ed.arrangement = other();
    clip.remove();
    await tick(3);
    ed.arrangement = null;
    await tick(3);
    expect(own.getTracks().map((t) => t.name)).not.toContain('Late');
    while (own.canUndo) own.undo();
    expect(own.getTracks().map((t) => t.name)).toContain('Late'); // the Undo brought it back
    expect(where(own, clip.clipId)).toEqual([]);
  });

  it('L2: a Redo made while the editor is out of the page shows as detached once it is back', async () => {
    const ed = await mount('<daw-track name="A" kind="midi"></daw-track>');
    const own: Arrangement = ed.arrangement;
    own.setTrackVolume(own.getTracks()[0].id, 0.2);
    const late: El = document.createElement('daw-track');
    late.setAttribute('name', 'Late');
    late.setAttribute('kind', 'midi');
    ed.appendChild(late);
    await tick(3);
    // #994: a page track's arrival is no longer an undo step (this test undid
    // it while the editor was out of the page). The app's removal through the
    // arrangement is one step: removed and undone in the page, then redone
    // while the editor is out of it.
    own.removeTrack(late.trackId);
    own.undo();
    await tick(2);
    expect(isDetached(late)).toBe(false);
    const parent = ed.parentElement;
    ed.remove();
    own.redo(); // Late's removal, while out of the page
    parent.appendChild(ed);
    await tick(4);
    expect(isDetached(late)).toBe(true);
  });

  it('L3: editor.tracks lists a clip whose element sits in another track as the element declares it', async () => {
    const ed = await mount(
      '<daw-track name="A"><daw-audio-clip src="/a.wav" peaks-src="/a.dat"></daw-audio-clip></daw-track>' +
        '<daw-track name="B"></daw-track>'
    );
    const [A, B] = ed.querySelectorAll('daw-track');
    const clip: El = A.querySelector('daw-audio-clip');
    B.appendChild(clip);
    await tick(3);
    ed.undo(); // the clip is in A again; its element stays in B
    await tick(3);
    const listed = ed.tracks
      .find((t: { trackId: string }) => t.trackId === A.trackId)
      .clips.find((c: { clipId?: string }) => c.clipId === clip.clipId);
    expect(listed).toMatchObject({ kind: 'dom', peaksSrc: '/a.dat' });
  });

  it('a clip element no track holds, moved on and back: each move reaches the editor', async () => {
    const ed = await three();
    const own: Arrangement = ed.arrangement;
    const [A, B, C] = ed.querySelectorAll('daw-track');
    const clip: El = A.querySelector('daw-audio-clip');
    B.appendChild(clip);
    await tick(3);
    // The app takes the clip out: the element in B holds nothing now.
    own.updateTrack(B.trackId, (t) => ({ ...t, clips: [] }));
    C.appendChild(clip); // a new arrival in C
    await tick(3);
    expect(where(own, clip.clipId)).toEqual(['C']);
    B.appendChild(clip); // and back: a move from C to B
    await tick(3);
    expect(where(own, clip.clipId)).toEqual(['B']);
  });

  it('after an Undo of a move, the element removed while the editor is out of the page removes its clip', async () => {
    const ed = await mount(
      '<daw-track name="A"><daw-audio-clip src="/a.wav"></daw-audio-clip></daw-track><daw-track name="B"></daw-track>'
    );
    const own: Arrangement = ed.arrangement;
    const [A, B] = ed.querySelectorAll('daw-track');
    const clip: El = A.querySelector('daw-audio-clip');
    B.appendChild(clip);
    await tick(3);
    own.undo(); // the clip is in A again; its element stays in B
    const parent = ed.parentElement;
    ed.remove();
    clip.remove();
    parent.appendChild(ed);
    ed.adapter = makeFakeAdapter().adapter; // a disconnect disposed the old one
    await settle(ed);
    expect(where(own, clip.clipId)).toEqual([]);
  });

  it('a clip moved into a detached page track while handed in is refused (daw-clip-error)', async () => {
    // #994: Late's arrival is no longer an undo step (this test undid it);
    // the app's removal through the own arrangement detaches it (detachedLate).
    const { ed, own, late } = await detachedLate();
    const A = ed.querySelector('daw-track');
    const clip: El = A.querySelector('daw-audio-clip');
    expect(own.getTracks().map((t) => t.name)).not.toContain('Late');
    ed.arrangement = other();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errors: Array<{ error: Error }> = [];
    ed.addEventListener('daw-clip-error', (e: CustomEvent) => errors.push(e.detail));
    late.appendChild(clip);
    await tick(3);
    expect(errors).toHaveLength(1);
    // The refusal of a move into a track the arrangement does not hold.
    expect(errors[0].error.message).toMatch(/is not in the arrangement/);
    expect(
      warn.mock.calls.some(([m]) => /cannot move into <daw-track> "Late"/.test(String(m)))
    ).toBe(true);
    expect(where(own, clip.clipId)).toEqual(['A']);
  });

  it('a new <daw-audio-clip> appended to a page track waiting while handed in: no warning, it enters with the track', async () => {
    const ed = await three();
    const own: Arrangement = ed.arrangement;
    ed.arrangement = other();
    const late: El = document.createElement('daw-track');
    late.setAttribute('name', 'Late');
    ed.appendChild(late);
    await tick(3);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const clip: El = document.createElement('daw-audio-clip');
    clip.setAttribute('src', '/c.wav');
    late.appendChild(clip);
    await tick(3);
    expect(warn).not.toHaveBeenCalled();
    ed.arrangement = null;
    await settle(ed);
    await tick(3);
    expect(where(own, clip.clipId)).toEqual(['Late']);
  });

  it('an entering track refuses a held clip of the other kind; it stays where it is', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const ed: Editor = await mountEditor({ before: (e) => stubPeakPipeline(e), html: '' });
    editors.push(ed);
    const m: El = document.createElement('daw-track');
    m.setAttribute('name', 'M');
    m.setAttribute('kind', 'midi');
    const clip: El = document.createElement('daw-midi-clip');
    clip.midiNotes = [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 }];
    m.appendChild(clip);
    ed.appendChild(m);
    await settle(ed);
    await tick(3);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const own: Arrangement = ed.arrangement;
    const errors: unknown[] = [];
    ed.addEventListener('daw-clip-error', (e: CustomEvent) => errors.push(e.detail));
    const late: El = document.createElement('daw-track');
    late.setAttribute('name', 'Audio');
    ed.appendChild(late);
    late.appendChild(clip);
    await tick(4);
    expect(own.getTracks().map((t) => t.name)).toContain('Audio'); // the track entered
    expect(where(own, clip.clipId)).toEqual(['M']);
    expect(errors.length).toBeGreaterThan(0);
  });

  it('a clip moved in with an entering track does not fetch its peaks again', async () => {
    const fetchStub = stubFetch({ '/a.wav': 'ok', '/a.dat': 'ok' });
    const ed: Editor = await mountEditor({
      before: (e) => stubPeakPipeline(e),
      html: '<daw-track name="A"><daw-audio-clip src="/a.wav" peaks-src="/a.dat"></daw-audio-clip></daw-track>',
    });
    editors.push(ed);
    await settle(ed);
    await tick(3);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const datCalls = () =>
      fetchStub.mock.calls.filter(([url]) => String(url).endsWith('/a.dat')).length;
    const before = datCalls();
    const clip: El = ed.querySelector('daw-audio-clip');
    const late: El = document.createElement('daw-track');
    late.setAttribute('name', 'Late');
    ed.appendChild(late);
    late.appendChild(clip);
    await tick(4);
    expect(where(ed.arrangement, clip.clipId)).toEqual(['Late']);
    expect(datCalls()).toBe(before);
  });
});
