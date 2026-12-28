/**
 * The page changes the children of a detached `<daw-track>` (#848, the
 * maintainer's choice a): an element the page removes is gone for good, also
 * from the undo and redo states; a `<daw-audio-clip>` added meanwhile never enters
 * (it warns, and shows `:state(detached)`).
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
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

/**
 * An editor with one page track the app removed through the arrangement (one
 * undo step): its element shows detached, and an Undo makes it live again.
 * #994: a page track's arrival is no longer an undo step, so this helper no
 * longer undoes the arrival (and Redo made it live again); it removes the track
 * through the arrangement, and the tests Undo where they did Redo.
 */
async function detachedTrack(): Promise<{ ed: Editor; track: El; c1: El; c2: El }> {
  stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok', '/c.wav': 'ok' });
  const ed: Editor = await mountEditor({
    adapter: makeFakeAdapter().adapter,
    before: (e) => stubPeakPipeline(e),
    html: '<daw-track name="Z" kind="midi"></daw-track>',
  });
  editors.push(ed);
  await settle(ed);
  const track: El = document.createElement('daw-track');
  track.setAttribute('name', 'T');
  track.innerHTML =
    '<daw-audio-clip src="/a.wav"></daw-audio-clip><daw-audio-clip src="/b.wav" start="3"></daw-audio-clip>';
  ed.appendChild(track);
  await settle(ed);
  await tick(3);
  const [c1, c2] = track.querySelectorAll('daw-audio-clip');
  ed.arrangement.removeTrack(track.trackId);
  await tick(2);
  expect(ed._trackLinkState(track.trackId)).toBe('detached');
  return { ed, track, c1, c2 };
}
const clipIdsOf = (ed: Editor, trackId: string): string[] =>
  ed.arrangement
    .getTracks()
    .find((t: { id: string }) => t.id === trackId)
    ?.clips.map((c: { id: string }) => c.id) ?? [];

describe('<daw-editor>: the children of a detached <daw-track>', () => {
  it('a <daw-audio-clip> removed while its track is detached is not brought back by the Undo that brings the track back', async () => {
    const { ed, track, c1, c2 } = await detachedTrack();
    c2.remove();
    await tick(3);
    expect(ed.arrangement.canUndo).toBe(true);
    ed.undo();
    await settle(ed);
    expect(clipIdsOf(ed, track.trackId)).toEqual([c1.clipId]);
    expect(ed.arrangement.canUndo).toBe(false);
  });

  it('a <daw-audio-clip> added while its track is detached never enters: it warns and shows detached', async () => {
    const { ed, track, c1, c2 } = await detachedTrack();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const c3: El = document.createElement('daw-audio-clip');
    c3.setAttribute('src', '/c.wav');
    c3.setAttribute('start', '6');
    track.appendChild(c3);
    await tick(3);
    expect(
      warn.mock.calls.some(([m]) => /is detached .*<daw-audio-clip> added/.test(String(m)))
    ).toBe(true);
    ed.undo();
    await settle(ed);
    expect(clipIdsOf(ed, track.trackId)).toEqual([c1.clipId, c2.clipId]);
    expect(ed._clipLinkState(track.trackId, c3.clipId)).toBe('detached');
    await tick(2);
    expect(states.get(c3)?.has('detached')).toBe(true);
  });

  it('a <daw-track> removed while detached is not brought back by Undo', async () => {
    const { ed, track } = await detachedTrack();
    track.remove();
    await tick(3);
    ed.undo();
    await settle(ed);
    expect(ed.arrangement.getTracks().some((t: { id: string }) => t.id === track.trackId)).toBe(
      false
    );
  });

  it('a <daw-audio-clip> an Undo took out, then removed, is not brought back by Redo', async () => {
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const ed: Editor = await mountEditor({
      adapter: makeFakeAdapter().adapter,
      before: (e) => stubPeakPipeline(e),
      html: '<daw-track name="T"><daw-audio-clip src="/a.wav"></daw-audio-clip></daw-track>',
    });
    editors.push(ed);
    await settle(ed);
    const track: El = ed.querySelector('daw-track');
    // #994: an appended clip's arrival is no longer an undo step (this test
    // undid it). An Undo still takes out a clip added where it would overlap
    // in the older state (D5): the first clip (0 to 2 s) is moved away (one
    // step), the new clip goes into the gap at 1 s, and the Undo of the move
    // takes it out.
    track.querySelector('daw-audio-clip').start = 5;
    const c2: El = document.createElement('daw-audio-clip');
    c2.setAttribute('src', '/b.wav');
    c2.setAttribute('start', '1');
    track.appendChild(c2);
    await settle(ed);
    await tick(3);
    expect(clipIdsOf(ed, track.trackId)).toContain(c2.clipId);
    ed.undo();
    expect(ed._clipLinkState(track.trackId, c2.clipId)).toBe('detached');
    c2.remove();
    await tick(3);
    ed.redo();
    await settle(ed);
    expect(clipIdsOf(ed, track.trackId)).not.toContain(c2.clipId);
  });

  it('a <daw-audio-clip> removed while the editor was out of the page and its track detached is gone at reconnect', async () => {
    const { ed, track, c1, c2 } = await detachedTrack();
    ed.remove();
    c2.remove();
    document.body.appendChild(ed);
    ed.adapter = makeFakeAdapter().adapter; // a disconnect disposed the old one
    await settle(ed);
    ed.undo();
    await settle(ed);
    expect(clipIdsOf(ed, track.trackId)).toEqual([c1.clipId]);
  });
});
