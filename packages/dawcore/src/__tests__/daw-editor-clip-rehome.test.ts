/**
 * A `<daw-audio-clip>` the page moves into another `<daw-track>` moves its clip
 * there, one undo step (#848, the maintainer's choice a; on `dev` the clip
 * was left in both tracks). A clip moved out of the editor goes from its
 * track. The elements' `connectedMoveCallback` announces the new place.
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';
import {
  makeAudioBuffer,
  makeFakeAdapter,
  mountEditor,
  settle,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';

const proto = HTMLElement.prototype as unknown as { attachInternals?: () => unknown };
const original = proto.attachInternals;
beforeAll(async () => {
  proto.attachInternals = function () {
    return { states: new Set<string>() };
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

async function twoTracks(second = '<daw-track name="B"></daw-track>'): Promise<{
  ed: Editor;
  a: El;
  b: El;
  clip: El;
}> {
  stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
  const ed: Editor = await mountEditor({
    adapter: makeFakeAdapter().adapter,
    before: (e) => stubPeakPipeline(e),
    html:
      '<daw-track name="A"><daw-audio-clip src="/a.wav" start="2"></daw-audio-clip>' +
      '<daw-audio-clip src="/b.wav" start="5"></daw-audio-clip></daw-track>' +
      second,
  });
  editors.push(ed);
  await settle(ed);
  await tick(3);
  const [a, b] = ed.querySelectorAll('daw-track');
  const clip = a.querySelector('daw-audio-clip');
  return { ed, a, b, clip };
}
const clipsOf = (ed: Editor, trackId: string) =>
  ed.arrangement.getTracks().find((t: { id: string }) => t.id === trackId)?.clips ?? [];
const ids = (ed: Editor, trackId: string) => clipsOf(ed, trackId).map((c: { id: string }) => c.id);

describe('<daw-editor>: a <daw-audio-clip> moved to another <daw-track>', () => {
  it('moves the clip: out of the old track, into the new one, as it was', async () => {
    const { ed, a, b, clip } = await twoTracks();
    const before = clipsOf(ed, a.trackId).find((c: { id: string }) => c.id === clip.clipId);
    b.appendChild(clip);
    await tick(3);
    expect(ids(ed, a.trackId)).not.toContain(clip.clipId);
    expect(ids(ed, b.trackId)).toEqual([clip.clipId]);
    const after = clipsOf(ed, b.trackId)[0];
    expect(after.start).toBe(before.start);
    expect(after.duration).toBe(before.duration);
    expect(ed._clipLinkState(b.trackId, clip.clipId)).toBe('live');
  });

  it('is one undo step: an Undo puts the clip back in the old track, a Redo moves it again', async () => {
    const { ed, a, b, clip } = await twoTracks();
    b.appendChild(clip);
    await tick(3);
    ed.undo();
    expect(ids(ed, a.trackId)).toContain(clip.clipId);
    expect(ids(ed, b.trackId)).toEqual([]);
    ed.redo();
    expect(ids(ed, a.trackId)).not.toContain(clip.clipId);
    expect(ids(ed, b.trackId)).toEqual([clip.clipId]);
  });

  it('a clip of the wrong kind is refused: nothing changes, no undo step, the element stays linked to its clip', async () => {
    const { ed, a, b, clip } = await twoTracks('<daw-track name="M" kind="midi"></daw-track>');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errors: unknown[] = [];
    ed.addEventListener('daw-clip-error', (e: CustomEvent) => errors.push(e.detail));
    const canUndo = ed.canUndo;
    const before = ed.arrangement.getTracks();
    b.appendChild(clip);
    await tick(3);
    expect(clip.parentElement).toBe(b); // the editor moves no element
    expect(ed.arrangement.getTracks()).toBe(before);
    expect(ed.canUndo).toBe(canUndo);
    expect(ed._clipLinkState(b.trackId, clip.clipId)).toBe('live');
    expect(clip.start).toBe(2); // the clip in A, read by id
    expect(errors).toHaveLength(1);
    expect(warn.mock.calls.some(([m]) => /stays in its track/.test(String(m)))).toBe(true);
    clip.connectedMoveCallback(); // announced again: not refused a second time
    await tick(3);
    expect(errors).toHaveLength(1);
    expect(ids(ed, a.trackId)).toContain(clip.clipId);
  });

  it('a <daw-audio-clip> moved out of the editor leaves its track', async () => {
    const { ed, a, clip } = await twoTracks();
    const outside = document.createElement('div');
    document.body.appendChild(outside);
    outside.appendChild(clip);
    await tick(3);
    expect(ids(ed, a.trackId)).not.toContain(clip.clipId);
    outside.remove();
  });

  it('connectedMoveCallback announces the element again, and the editor enters nothing twice', async () => {
    const { ed, a, b, clip } = await twoTracks();
    const seen: string[] = [];
    ed.addEventListener('daw-track-connected', () => seen.push('track'));
    ed.addEventListener('daw-clip-connected', () => seen.push('clip'));
    const tracks = ed.arrangement.getTracks().length;
    const canUndo = ed.canUndo;
    a.connectedMoveCallback();
    clip.connectedMoveCallback();
    await tick(3);
    expect(seen.sort()).toEqual(['clip', 'track']);
    expect(ed.arrangement.getTracks()).toHaveLength(tracks);
    expect(ids(ed, a.trackId)).toContain(clip.clipId);
    expect(ed.canUndo).toBe(canUndo);
    expect(b.isConnected).toBe(true);
  });

  it('after a move, the element announced again in its new track is not added twice', async () => {
    const { ed, b, clip } = await twoTracks();
    b.appendChild(clip);
    await tick(3);
    const errors: unknown[] = [];
    ed.addEventListener('daw-clip-error', (e: CustomEvent) => errors.push(e.detail));
    clip.connectedMoveCallback(); // a moveBefore() inside the same track
    await tick(3);
    expect(ids(ed, b.trackId)).toEqual([clip.clipId]);
    expect(errors).toEqual([]);
  });

  it('after a move, a reconnect of the editor leaves the history alone: an Undo puts the clip back', async () => {
    const { ed, a, b, clip } = await twoTracks();
    b.appendChild(clip);
    await tick(3);
    ed.remove();
    document.body.appendChild(ed);
    ed.adapter = makeFakeAdapter().adapter; // a disconnect disposed the old one
    await settle(ed);
    expect(ids(ed, b.trackId)).toEqual([clip.clipId]);
    ed.undo();
    expect(ids(ed, a.trackId)).toContain(clip.clipId);
  });

  it('after an Undo of a move the element stays where the page put it, linked to its clip by id', async () => {
    const { ed, a, b, clip } = await twoTracks();
    b.appendChild(clip);
    await tick(3);
    ed.undo();
    await tick(3);
    expect(clip.parentElement).toBe(b);
    expect(ids(ed, a.trackId)).toContain(clip.clipId);
    expect(ed._clipLinkState(b.trackId, clip.clipId)).toBe('live');
    expect(clip.start).toBe(2);
    ed.redo(); // the move again: the element is where its clip is
    expect(ids(ed, b.trackId)).toEqual([clip.clipId]);
    ed.undo();
    clip.start = 3; // a request to the clip, in track A (a new step: the redo goes)
    const inA = clipsOf(ed, a.trackId).find((c: { id: string }) => c.id === clip.clipId);
    expect(inA.start).toBe(3);
    clip.remove(); // its removal takes the clip from A, the track that holds it
    await tick(3);
    expect(ids(ed, a.trackId)).not.toContain(clip.clipId);
    expect(ids(ed, b.trackId)).not.toContain(clip.clipId);
  });

  it('after an Undo of a move the page can move the element back: it is linked again, nothing is added', async () => {
    const { ed, a, b, clip } = await twoTracks();
    b.appendChild(clip);
    await tick(3);
    ed.undo();
    await tick(3);
    const errors: unknown[] = [];
    ed.addEventListener('daw-clip-error', (e: CustomEvent) => errors.push(e.detail));
    const canUndo = ed.canUndo;
    a.appendChild(clip);
    await tick(3);
    expect(errors).toEqual([]);
    expect(ids(ed, a.trackId).filter((id: string) => id === clip.clipId)).toHaveLength(1);
    expect(ed._clipLinkState(a.trackId, clip.clipId)).toBe('live');
    expect(ed.canUndo).toBe(canUndo);
  });

  it('an element the page did not move is not moved: a clip the app moves through the arrangement', async () => {
    const { ed, a, b, clip } = await twoTracks();
    const held = clipsOf(ed, a.trackId).find((c: { id: string }) => c.id === clip.clipId);
    ed.arrangement.beginTransaction();
    ed.arrangement.updateTrack(a.trackId, (t: { clips: { id: string }[] }) => ({
      ...t,
      clips: t.clips.filter((c) => c.id !== clip.clipId),
    }));
    ed.arrangement.updateTrack(b.trackId, (t: { clips: unknown[] }) => ({
      ...t,
      clips: [...t.clips, held],
    }));
    ed.arrangement.commitTransaction();
    await tick(3);
    ed.undo();
    ed.redo();
    await tick(3);
    expect(clip.parentElement).toBe(a);
  });

  it("removing a <daw-track> holding the element of another track's clip removes both for good, no undo step", async () => {
    const { ed, a, b, clip } = await twoTracks();
    b.appendChild(clip);
    await tick(3);
    ed.undo(); // the clip is in A again; its element stays in B
    await tick(3);
    b.remove();
    await tick(3);
    expect(ids(ed, a.trackId)).not.toContain(clip.clipId);
    expect(ed.arrangement.getTracks().some((t: { id: string }) => t.id === b.trackId)).toBe(false);
    // Rule (#994): the page's removal was one undo step, and an Undo brought
    // back the track and the clip. Now it is no step and gone for good: no
    // Undo or Redo brings either back.
    ed.undo();
    expect(ids(ed, a.trackId)).not.toContain(clip.clipId);
    expect(ed.arrangement.getTracks().some((t: { id: string }) => t.id === b.trackId)).toBe(false);
    ed.redo();
    expect(ids(ed, a.trackId)).not.toContain(clip.clipId);
    expect(ed.arrangement.getTracks().some((t: { id: string }) => t.id === b.trackId)).toBe(false);
  });

  it('removing two <daw-track>s in one go: both gone for good, no undo step', async () => {
    const { ed, a, b } = await twoTracks();
    ed.arrangement.setTrackVolume(a.trackId, 0.5); // a step before, to undo to
    a.remove();
    b.remove();
    await tick(3);
    expect(ed.arrangement.getTracks()).toHaveLength(0);
    // Rule (#994): each removal was its own undo step (an Undo brought one
    // track back); now the page's removals are no step and gone for good.
    ed.undo();
    expect(ed.arrangement.getTracks()).toHaveLength(0);
  });

  describe("into a track the arrangement does not hold (the maintainer's choice c)", () => {
    it('a track appended, then a clip moved into it, in one task: the clip moves when the track enters', async () => {
      const { ed, a, clip } = await twoTracks();
      const before = clipsOf(ed, a.trackId).find((c: { id: string }) => c.id === clip.clipId);
      const late: El = document.createElement('daw-track');
      late.setAttribute('name', 'Late');
      ed.appendChild(late);
      late.appendChild(clip);
      await tick(4);
      expect(ids(ed, a.trackId)).not.toContain(clip.clipId);
      expect(ids(ed, late.trackId)).toEqual([clip.clipId]);
      const after = clipsOf(ed, late.trackId)[0];
      expect(after.start).toBe(before.start); // as it is
      // Rule (#994): the arrival and the move were one step (after an edit
      // first, so that the arrival was a step), and the Undo took Late out.
      // Now the track arrives with no step and the move is one step: the Undo
      // moves the clip back and Late stays, empty.
      ed.undo();
      expect(ids(ed, a.trackId)).toContain(clip.clipId);
      expect(ids(ed, late.trackId)).toEqual([]);
      expect(ed.arrangement.getTracks().some((t: { id: string }) => t.id === late.trackId)).toBe(
        true
      );
    });

    it('a clip moved into a track before the track is appended: the same', async () => {
      const { ed, a, clip } = await twoTracks();
      const late: El = document.createElement('daw-track');
      late.setAttribute('name', 'Late');
      late.appendChild(clip);
      ed.appendChild(late);
      await tick(4);
      expect(ids(ed, a.trackId)).not.toContain(clip.clipId);
      expect(ids(ed, late.trackId)).toEqual([clip.clipId]);
    });

    it('into a page track waiting while a handed-in arrangement is set: the clip moves when it enters', async () => {
      const { ed, a, clip } = await twoTracks();
      const own = ed.arrangement;
      ed.arrangement = createArrangement({
        tracks: [{ ...createTrack({ name: 'Other', kind: 'midi', clips: [] }), id: 'other-1' }],
      });
      const late: El = document.createElement('daw-track');
      late.setAttribute('name', 'Late');
      ed.appendChild(late);
      await tick(3);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      late.appendChild(clip);
      await tick(3);
      expect(warn).not.toHaveBeenCalled();
      expect(
        own
          .getTracks()
          .find((t: { id: string }) => t.id === a.trackId)
          ?.clips.map((c: { id: string }) => c.id)
      ).toContain(clip.clipId);
      ed.arrangement = null;
      await settle(ed);
      await tick(3);
      const holders = own
        .getTracks()
        .filter((t: { clips: { id: string }[] }) => t.clips.some((c) => c.id === clip.clipId))
        .map((t: { id: string }) => t.id);
      expect(holders).toEqual([late.trackId]);
    });

    it('a clip of the wrong kind in an entering track stays in its track, with daw-clip-error', async () => {
      const { ed, a, clip } = await twoTracks();
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const errors: unknown[] = [];
      ed.addEventListener('daw-clip-error', (e: CustomEvent) => errors.push(e.detail));
      const late: El = document.createElement('daw-track');
      late.setAttribute('name', 'Notes');
      late.setAttribute('kind', 'midi');
      ed.appendChild(late);
      late.appendChild(clip);
      await tick(4);
      expect(ids(ed, a.trackId)).toContain(clip.clipId);
      expect(ids(ed, late.trackId)).toEqual([]);
      expect(errors).toHaveLength(1);
    });

    it('into a detached track: refused, the clip stays; once an Undo brings the track back the element is live, linked by id', async () => {
      const { ed, a, clip } = await twoTracks();
      const late: El = document.createElement('daw-track');
      late.setAttribute('name', 'Late');
      ed.appendChild(late);
      await tick(4);
      // #994: a page track's arrival is no longer an undo step (this test
      // undid it to detach Late, and a Redo made it live again), so the app's
      // removal through the arrangement (one step) detaches it, and an Undo
      // of that removal makes it live again.
      ed.arrangement.removeTrack(late.trackId);
      expect(ed._trackLinkState(late.trackId)).toBe('detached');
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const errors: unknown[] = [];
      ed.addEventListener('daw-clip-error', (e: CustomEvent) => errors.push(e.detail));
      late.appendChild(clip);
      await tick(3);
      expect(ids(ed, a.trackId)).toContain(clip.clipId);
      expect(errors).toHaveLength(1);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(ed._clipLinkState(late.trackId, clip.clipId)).toBe('detached');
      clip.connectedMoveCallback(); // announced again: not refused a second time
      await tick(3);
      expect(errors).toHaveLength(1);
      ed.undo();
      await tick(3);
      expect(ids(ed, a.trackId)).toContain(clip.clipId);
      expect(ids(ed, late.trackId)).toEqual([]);
      expect(ed._clipLinkState(late.trackId, clip.clipId)).toBe('live');
    });
  });

  describe('into a new track, after a clip there with no length of its own', () => {
    /**
     * A holds a loaded 1 s clip of /b.wav (5 s) at 14. The new track declares
     * `earlier` and then that clip's element. `onEntry` runs in the page's
     * `daw-track-ready` listener of the new track: it is in, the clip is not.
     */
    async function moveBehind(
      earlier: Record<string, string>[],
      onEntry?: (at: { ed: Editor; a: El; late: El; clip: El; before: El[] }) => void
    ) {
      stubFetch({ '/b.wav': 'ok', '/c.wav': 'ok' });
      const fake = makeFakeAdapter();
      fake.setDecoded('/b.wav', makeAudioBuffer(5));
      fake.setDecoded('/c.wav', makeAudioBuffer(5));
      const ed: Editor = await mountEditor({
        adapter: fake.adapter,
        before: (e) => stubPeakPipeline(e),
        html:
          '<daw-track name="A">' +
          '<daw-audio-clip src="/b.wav" start="14" duration="1"></daw-audio-clip></daw-track>',
      });
      editors.push(ed);
      await settle(ed);
      await tick(3);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const errors: { trackId: string; clipId: string }[] = [];
      for (const type of ['daw-clip-error', 'daw-track-error']) {
        ed.addEventListener(type, (e: CustomEvent) => errors.push(e.detail));
      }
      const a: El = ed.querySelector('daw-track');
      const clip: El = a.querySelector('daw-audio-clip');
      const late: El = document.createElement('daw-track');
      late.setAttribute('name', 'Late');
      const before = earlier.map((attributes) => {
        const el = document.createElement('daw-audio-clip') as El;
        for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
        late.appendChild(el);
        return el;
      });
      ed.addEventListener('daw-track-ready', (e: CustomEvent) => {
        if (e.detail.trackId === late.trackId) onEntry?.({ ed, a, late, clip, before });
      });
      ed.appendChild(late);
      late.appendChild(clip);
      await tick(4);
      await settle(ed);
      await tick(3);
      const spans = (trackId: string) =>
        clipsOf(ed, trackId).map((c: { start: number; duration: number }) => [c.start, c.duration]);
      const both = () => ({ a: spans(a.trackId), late: spans(late.trackId) });
      return { ed, a, late, clip, before, errors, warn, both };
    }

    it.each([
      ['loaded already', '/b.wav'],
      ['not loaded yet', '/c.wav'],
    ])(
      'its file %s: it is cut where the moved clip starts, and the move is one undo step',
      async (_name, src) => {
        const { ed, late, clip, errors, warn, both } = await moveBehind([{ src, start: '11' }]);
        const moved = {
          a: [],
          late: [
            [11, 3],
            [14, 1],
          ],
        };
        expect(both()).toEqual(moved);
        expect(errors).toEqual([]);
        expect(ed._clipLinkState(late.trackId, clip.clipId)).toBe('live');
        expect(
          warn.mock.calls.filter(([m]) => /was cut where it starts/.test(String(m)))
        ).toHaveLength(1);
        ed.undo(); // the clip goes back, and nothing cuts the earlier one any more
        expect(both()).toEqual({ a: [[14, 1]], late: [[11, 5]] });
        expect(ed.canUndo).toBe(false); // the arrival is no step (#994)
        ed.redo();
        expect(both()).toEqual(moved);
      }
    );

    it('two earlier clips of the loaded file: each is cut where the next one starts', async () => {
      const { errors, both } = await moveBehind([
        { src: '/b.wav', start: '8' },
        { src: '/b.wav', start: '11' },
      ]);
      expect(both()).toEqual({
        a: [],
        late: [
          [8, 3],
          [11, 3],
          [14, 1],
        ],
      });
      expect(errors).toEqual([]);
    });

    it('one that says a length reaching the moved clip is not cut: the moved clip is refused and stays', async () => {
      const { clip, errors, both } = await moveBehind([
        { src: '/b.wav', start: '11', duration: '5' },
      ]);
      expect(both()).toEqual({ a: [[14, 1]], late: [[11, 5]] });
      expect(errors.map((e) => e.clipId)).toEqual([clip.clipId]);
    });

    it('one that ends before the moved clip is the clip it was: nothing is replaced', async () => {
      const { ed, late, before, both } = await moveBehind([{ src: '/b.wav', start: '2' }]);
      expect(both()).toEqual({
        a: [],
        late: [
          [2, 5],
          [14, 1],
        ],
      });
      const held = clipsOf(ed, late.trackId)[0];
      expect(held.id).toBe(before[0].clipId);
      ed.undo();
      expect(clipsOf(ed, late.trackId)[0]).toBe(held);
    });

    describe('the page changes something as the new track enters', () => {
      const one = [{ src: '/b.wav', start: '11' }];

      it('what it set on the earlier clip is kept', async () => {
        const { ed, late, both } = await moveBehind(one, ({ before: [earlier] }) => {
          earlier.gain = 0.25;
          earlier.fadeOut = 1;
          earlier.start = 10;
        });
        expect(both()).toEqual({
          a: [],
          late: [
            [10, 4],
            [14, 1],
          ],
        });
        expect(clipsOf(ed, late.trackId)[0]).toMatchObject({
          gain: 0.25,
          fadeOut: { duration: 1 },
        });
      });

      it('a clip it adds to the new track stays, and one it moves on the old track arrives where it is', async () => {
        const { both, errors } = await moveBehind(one, ({ ed, late, clip }) => {
          ed.arrangement.addClip(late.trackId, { id: 'x', src: '/b.wav', start: 25, duration: 1 });
          clip.start = 13;
        });
        expect(both()).toEqual({
          a: [],
          late: [
            [11, 2],
            [13, 1],
            [25, 1],
          ],
        });
        expect(errors).toEqual([]);
      });

      it('a clip it removes from the old track does not come back', async () => {
        const { both } = await moveBehind(one, ({ ed, clip }) => {
          ed.arrangement.removeClip(clip.clipId);
        });
        expect(both()).toEqual({ a: [], late: [[11, 5]] });
      });

      it.each([
        ['', false],
        [' inside a transaction of the app', true],
      ])(
        'an earlier clip it lengthens over the moved one: that one is refused and stays%s',
        async (_name, inTransaction) => {
          const { ed, clip, errors, both } = await moveBehind(
            [{ src: '/b.wav', start: '11', duration: '1' }],
            (at) => {
              if (inTransaction) at.ed.arrangement.beginTransaction();
              at.before[0].duration = 5;
            }
          );
          if (inTransaction) ed.arrangement.commitTransaction();
          expect(both()).toEqual({ a: [[14, 1]], late: [[11, 5]] });
          expect(errors.map((e) => e.clipId)).toEqual([clip.clipId]);
        }
      );

      it('the new track is removed again: the clip stays on its track', async () => {
        const { ed, a, clip, errors } = await moveBehind(one, ({ ed: editor, late }) => {
          editor.arrangement.removeTrack(late.trackId);
        });
        expect(clipsOf(ed, a.trackId).map((c: { id: string }) => c.id)).toEqual([clip.clipId]);
        expect(errors.map((e) => e.clipId)).toEqual([clip.clipId]);
      });

      describe.each([
        ['a step of its own', false],
        ['a transaction of the app', true],
      ])('a subscriber stops the move half-way, in %s', (_name, inTransaction) => {
        const stops: [string, (ed: Editor, late: El) => void][] = [
          [
            'puts a clip in the way',
            (ed, late) =>
              ed.arrangement.addClip(late.trackId, {
                id: 'x',
                src: '/b.wav',
                start: 14,
                duration: 1,
              }),
          ],
          ['removes the new track', (ed, late) => ed.arrangement.removeTrack(late.trackId)],
        ];
        it.each(stops)('%s: the clip is on its old track', async (_what, stop) => {
          const { ed, a, clip, errors } = await moveBehind(
            [{ src: '/b.wav', start: '2' }],
            ({ ed: editor, a: old, late }) => {
              if (inTransaction) editor.arrangement.beginTransaction();
              const off = editor.arrangement.subscribe(() => {
                if (clipsOf(editor, old.trackId).length > 0) return;
                off();
                stop(editor, late);
              });
            }
          );
          expect(ed.arrangement.inTransaction).toBe(inTransaction);
          if (inTransaction) ed.arrangement.commitTransaction();
          expect(ids(ed, a.trackId)).toEqual([clip.clipId]);
          expect(errors.map((e) => e.clipId)).toEqual([clip.clipId]);
        });
      });

      it('everything it set on the earlier clip is kept when that one is cut', async () => {
        const { ed, late } = await moveBehind(
          [{ src: '/b.wav', start: '11', offset: '0.5', name: 'Take', 'fade-in': '0.25' }],
          ({ ed: editor, late: track }) =>
            editor.arrangement.updateTrack(track.trackId, (t: { clips: object[] }) => ({
              ...t,
              clips: t.clips.map((c) => ({ ...c, color: '#123456' })),
            }))
        );
        expect(clipsOf(ed, late.trackId)[0]).toMatchObject({
          start: 11,
          duration: 3,
          offset: 0.5,
          name: 'Take',
          color: '#123456',
          fadeIn: { duration: 0.25 },
        });
      });

      it('another arrangement handed in: the move is made in the one the track entered', async () => {
        let isSwapped = false; // the track is announced again when the own arrangement is back
        const { ed, a, late, clip } = await moveBehind(one, ({ ed: editor }) => {
          if (isSwapped) return;
          isSwapped = true;
          editor.arrangement = createArrangement();
        });
        expect(ed.arrangement.getTracks()).toEqual([]);
        ed.arrangement = null;
        await settle(ed);
        await tick(3);
        expect(ids(ed, a.trackId)).toEqual([]);
        expect(ids(ed, late.trackId)).toContain(clip.clipId);
      });

      it('a clip refused once can be moved again by way of its old track', async () => {
        const { ed, a, late, clip, before, errors, both } = await moveBehind([
          { src: '/b.wav', start: '11', duration: '5' },
        ]);
        expect(errors.map((e) => e.clipId)).toEqual([clip.clipId]);
        before[0].remove();
        await tick(3);
        a.appendChild(clip);
        await tick(3);
        late.appendChild(clip);
        await tick(3);
        expect(both()).toEqual({ a: [], late: [[14, 1]] });
        expect(ed._extras.get(a.trackId).peaksSrc.has(clip.clipId)).toBe(false);
        expect(ed._extras.get(late.trackId).peaksSrc.has(clip.clipId)).toBe(true);
      });

      it('a refused clip is still known on its old track, a moved one only on the new', async () => {
        const known = ({ ed, a, clip }: { ed: Editor; a: El; clip: El }) =>
          ed._extras.get(a.trackId).peaksSrc.has(clip.clipId);
        expect(known(await moveBehind(one))).toBe(false);
        const refused = await moveBehind([{ src: '/b.wav', start: '11', duration: '1' }], (at) => {
          at.before[0].duration = 5;
        });
        expect(known(refused)).toBe(true);
      });
    });

    it('two clips from two tracks that overlap by the time they move: the second stays', async () => {
      const { ed, a, late, clip } = await moveBehind([]);
      const add = (start: string) => {
        const el = document.createElement('daw-audio-clip') as El;
        el.setAttribute('src', '/b.wav');
        el.setAttribute('start', start);
        el.setAttribute('duration', '1');
        return el;
      };
      const other = add('24');
      a.appendChild(other);
      await settle(ed);
      await tick(3);
      const target = document.createElement('daw-track') as El;
      ed.addEventListener('daw-track-ready', (e: CustomEvent) => {
        if (e.detail.trackId === target.trackId) other.start = 14.5;
      });
      target.append(add('2'));
      ed.appendChild(target);
      target.append(clip, other);
      await tick(4);
      await settle(ed);
      await tick(3);
      const all = [a, late, target].flatMap((t) => ids(ed, t.trackId));
      expect(all).toHaveLength(3);
      expect(ids(ed, target.trackId)).toHaveLength(2);
    });

    it('two moved clips, one declared first: each earlier clip is cut at its own, in the declared order', async () => {
      const { ed, a, late, both } = await moveBehind([]);
      const second = document.createElement('daw-track') as El;
      const add = (start: string) => {
        const el = document.createElement('daw-audio-clip') as El;
        el.setAttribute('src', '/b.wav');
        el.setAttribute('start', start);
        return el;
      };
      const other = add('24');
      other.setAttribute('duration', '1');
      a.appendChild(other);
      await settle(ed);
      await tick(3);
      const moved = late.querySelector('daw-audio-clip');
      ed.appendChild(second);
      second.append(moved, add('11'), add('21'), other);
      await tick(4);
      await settle(ed);
      await tick(3);
      expect(both()).toEqual({ a: [], late: [] });
      expect(
        clipsOf(ed, second.trackId).map((c: { start: number; duration: number }) => [
          c.start,
          c.duration,
        ])
      ).toEqual([
        [14, 1],
        [11, 3],
        [21, 3],
        [24, 1],
      ]);
    });

    it('one with nothing of its loaded audio left is removed and reported once', async () => {
      const { before, errors, both } = await moveBehind([
        { src: '/b.wav', start: '11', offset: '6' },
      ]);
      expect(both()).toEqual({ a: [], late: [[14, 1]] });
      expect(errors.map((e) => e.clipId)).toEqual([before[0].clipId]);
    });
  });

  it('removing a page track while an app holds a transaction open on its handed-in arrangement leaves that transaction alone', async () => {
    const { ed, b } = await twoTracks();
    const x = createArrangement({
      tracks: [{ ...createTrack({ name: 'X', kind: 'midi', clips: [] }), id: 'x1' }],
    });
    ed.arrangement = x;
    await tick(2);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    x.beginTransaction();
    x.setTrackVolume('x1', 0.3);
    b.remove(); // a page track: its removal is in the own arrangement only
    await tick(3);
    expect(warn.mock.calls.some(([m]) => /already in a transaction/.test(String(m)))).toBe(false);
    x.abortTransaction(); // still open: the abort takes the change back
    expect(x.getMixer().get('x1')?.volume).toBe(1);
  });
});
