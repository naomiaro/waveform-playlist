/**
 * `removeClip` (#848): a clip out of a track, as an undo step, or with
 * `undoable: false` out of every undo and redo state too, so that no undo or
 * redo brings it back (`<daw-editor>`: a `<daw-clip>` the page removes while
 * its track is detached is gone after a Redo).
 */
import { describe, it, expect, vi } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import type { ArrangementTrack, AudioClip, ClipSource, LoadingClip } from '@waveform-playlist/core';
import { createArrangement } from '../index';
import type { Arrangement } from '../index';
import type { ArrangementImpl } from '../arrangement/Arrangement';
import { attachTimeBase } from '../arrangement/attach';
import { sampleClip } from './helpers/samples';

/** The internal change events (not on the public type). */
const changesOf = (a: Arrangement) => a as unknown as ArrangementImpl;

const RATE = 48000;

function clip(id: string, startSample: number): AudioClip {
  return {
    ...sampleClip({
      startSample,
      durationSamples: RATE,
      offsetSamples: 0,
      sampleRate: RATE,
      sourceDurationSamples: 4 * RATE,
    }),
    id,
  };
}
const loading = (id: string, src: ClipSource, start = 0): LoadingClip => ({
  id,
  src,
  start,
  duration: 1,
});
const track = (id: string, clips: ArrangementTrack['clips']): ArrangementTrack => ({
  ...createTrack({ name: id, clips: [] }),
  id,
  clips,
});
const clipIds = (a: Arrangement, trackId: string) =>
  a
    .getTracks()
    .find((t) => t.id === trackId)
    ?.clips.map((c) => c.id);
const statusOf = (a: Arrangement, src: ClipSource) =>
  a.sources.getSnapshot().sources.get(src)?.status;

describe('Arrangement.removeClip', () => {
  it('removes the clip as one undo step; an undo brings it back', () => {
    const a = createArrangement({ tracks: [track('T', [clip('c1', 0), clip('c2', 2 * RATE)])] });
    a.removeClip('c2');
    expect(clipIds(a, 'T')).toEqual(['c1']);
    expect(a.canUndo).toBe(true);
    a.undo();
    expect(clipIds(a, 'T')).toEqual(['c1', 'c2']);
  });

  it('undoable: false removes it from the current state and no undo brings it back', () => {
    const a = createArrangement({ tracks: [track('T', [clip('c1', 0), clip('c2', 2 * RATE)])] });
    a.addTrack(track('U', []), { undoable: true });
    a.removeClip('c2', { undoable: false });
    expect(clipIds(a, 'T')).toEqual(['c1']);
    a.undo(); // the addition of U
    expect(clipIds(a, 'T')).toEqual(['c1']);
    expect(a.getTracks().map((t) => t.id)).toEqual(['T']);
    expect(a.canUndo).toBe(false);
  });

  it('undoable: false on a track that only a redo state holds: the redo brings the track back without the clip', () => {
    const a = createArrangement({ tracks: [track('A', [])] });
    a.addTrack(track('T', [clip('c1', 0), clip('c2', 2 * RATE)]), { undoable: true });
    a.undo();
    const events: string[] = [];
    changesOf(a).onChange((e) => events.push(e.type));
    a.removeClip('c2', { undoable: false });
    expect(events).toEqual(['history']);
    expect(a.canRedo).toBe(true);
    a.redo();
    expect(clipIds(a, 'T')).toEqual(['c1']);
  });

  it('a step that differed only by the clip goes', () => {
    const a = createArrangement({ tracks: [track('T', [clip('c1', 0)])] });
    a.updateTrack('T', (t) => ({ ...t, clips: [...t.clips, clip('c2', 2 * RATE)] }));
    expect(a.canUndo).toBe(true);
    a.removeClip('c2', { undoable: false });
    expect(a.canUndo).toBe(false);
    expect(clipIds(a, 'T')).toEqual(['c1']);
  });

  it('announces an update of the track when the current state held the clip', () => {
    const a = createArrangement({ tracks: [track('T', [clip('c1', 0)])] });
    const listener = vi.fn();
    changesOf(a).onChange(listener);
    const version = a.tracksVersion;
    a.removeClip('c1', { undoable: false });
    expect(listener.mock.calls[0][0]).toMatchObject({ type: 'update', trackId: 'T' });
    expect(a.tracksVersion).toBe(version + 1);
  });

  it('a clip no state holds: nothing changes and nothing is announced', () => {
    const a = createArrangement({ tracks: [track('T', [clip('c1', 0)])] });
    const listener = vi.fn();
    changesOf(a).onChange(listener);
    a.removeClip('nope');
    a.removeClip('nope', { undoable: false });
    expect(listener).not.toHaveBeenCalled();
    expect(a.canUndo).toBe(false);
  });

  it("undoable: false drops a loading clip's source once no state holds it", () => {
    const a = createArrangement({ tracks: [track('A', [])] });
    a.addTrack(track('T', [loading('L', 'x.opus')]));
    a.undo();
    expect(statusOf(a, 'x.opus')).toBeDefined();
    a.removeClip('L', { undoable: false });
    expect(statusOf(a, 'x.opus')).toBeUndefined();
  });

  it('undoable: false leaves no redo step that does nothing: the arrival and the clip added after it', () => {
    const a = createArrangement({ tracks: [track('A', [])] });
    a.addTrack(track('T', [clip('c1', 0)]));
    a.updateTrack('T', (t) => ({ ...t, clips: [...t.clips, clip('c2', 2 * RATE)] }));
    a.undo();
    a.undo();
    a.removeClip('c2', { undoable: false });
    a.redo();
    expect(clipIds(a, 'T')).toEqual(['c1']);
    expect(a.canRedo).toBe(false);
  });

  it('undoable: false keeps a step that changed something else besides the clip (a rename)', () => {
    const a = createArrangement({ tracks: [track('A', [])] });
    a.addTrack(track('T', [clip('c1', 0)]));
    a.updateTrack('T', (t) => ({ ...t, clips: [...t.clips, clip('c2', 2 * RATE)] }));
    a.updateTrack('T', (t) => ({ ...t, name: 'Renamed' }));
    a.undo();
    a.undo();
    a.undo();
    a.removeClip('c2', { undoable: false });
    a.redo();
    a.redo();
    expect(a.getTracks().find((t) => t.id === 'T')?.name).toBe('Renamed');
    expect(clipIds(a, 'T')).toEqual(['c1']);
    expect(a.canRedo).toBe(false);
  });

  it('undoable: false leaves no no-op step when the track held the same content at two times (review round 3)', () => {
    const a = createArrangement({ tracks: [track('B', [])] });
    a.updateTrack('B', (t) => ({ ...t, clips: [clip('y', 0)] }));
    a.updateTrack('B', (t) => ({ ...t, clips: [] })); // empty again: another object
    a.updateTrack('B', (t) => ({ ...t, clips: [clip('c', 0)] }));
    a.removeClip('c', { undoable: false });
    expect(clipIds(a, 'B')).toEqual([]);
    a.undo(); // the first undo changes something: y comes back
    expect(clipIds(a, 'B')).toEqual(['y']);
  });

  it('undoable: false drops a redo step the purge made a no-op', () => {
    const a = createArrangement({ tracks: [track('B', [])] });
    a.updateTrack('B', (t) => ({ ...t, clips: [clip('c', 0)] }));
    a.updateTrack('B', (t) => ({ ...t, clips: [] })); // the clip removed as a step
    a.undo(); // c is back; the removal is a redo
    a.removeClip('c', { undoable: false });
    expect(clipIds(a, 'B')).toEqual([]);
    expect(a.canUndo).toBe(false);
    expect(a.canRedo).toBe(false);
  });

  it('undoable: false walks the redo steps nearest first', () => {
    const a = createArrangement({ tracks: [track('B', [])] });
    a.updateTrack('B', (t) => ({ ...t, clips: [clip('c', 0)] }));
    a.updateTrack('B', (t) => ({ ...t, clips: [] })); // c removed as a step
    a.updateTrack('B', (t) => ({ ...t, clips: [clip('y', 0)] })); // then y added
    a.undo();
    a.undo(); // c is back; two redo steps: its removal, then y
    a.removeClip('c', { undoable: false });
    expect(clipIds(a, 'B')).toEqual([]);
    a.redo(); // the first redo changes something: y comes
    expect(clipIds(a, 'B')).toEqual(['y']);
  });

  it('undoable: false drops a step whose other track equals the current one in another object', () => {
    // Found by a random-sequence probe (#934). A purge inside a transaction
    // strips B in the base and in the redo step, with the renamed B of the
    // current state between them: two equal tracks, two objects. After the
    // abort the redo step differs from the current state only in A's clip.
    const a = createArrangement({
      tracks: [track('A', [clip('a1', 0)]), track('B', [clip('b1', 0)])],
    });
    a.moveClip('a1', 1000 / RATE);
    a.undo(); // the move is a redo step
    a.beginTransaction();
    a.updateTrack('B', (t) => ({ ...t, name: 'renamed' }));
    a.removeClip('b1', { undoable: false });
    a.abortTransaction();
    expect(a.canRedo).toBe(true);

    a.removeClip('a1', { undoable: false });

    // The redo step held nothing but the moved clip: a redo would do nothing.
    expect(a.canRedo).toBe(false);
    expect(a.canUndo).toBe(false);
  });

  it('undoable: false that drops no step announces nothing, also with equal tracks in two objects', () => {
    const a = createArrangement({ tracks: [track('A', [clip('a1', 0)])] });
    a.updateTrack('A', (t) => ({ ...t, name: 'renamed' }));
    a.updateTrack('A', (t) => ({ ...t, name: 'A' })); // equal to the first state, another object
    const listener = vi.fn();
    changesOf(a).onChange(listener);

    a.removeClip('nope', { undoable: false });

    expect(listener).not.toHaveBeenCalled();
    a.undo();
    a.undo();
    expect(a.getTracks()[0].name).toBe('A');
    expect(a.canUndo).toBe(false);
  });
});

describe('removeClip finds the clip by its id', () => {
  it('on the second track, as an undo step', () => {
    const a = createArrangement({
      tracks: [track('A', [clip('a1', 0)]), track('B', [clip('b1', 0), clip('b2', 2 * RATE)])],
    });
    a.removeClip('b2');
    expect([clipIds(a, 'A'), clipIds(a, 'B')]).toEqual([['a1'], ['b1']]);
    a.undo();
    expect(clipIds(a, 'B')).toEqual(['b1', 'b2']);
  });

  it('an id only a saved state holds is no undo step: nothing changes', () => {
    const a = createArrangement({ tracks: [track('A', [clip('a1', 0)])] });
    a.removeClip('a1');
    const listener = vi.fn();
    changesOf(a).onChange(listener);
    a.removeClip('a1');
    expect(listener).not.toHaveBeenCalled();
    a.undo();
    expect(clipIds(a, 'A')).toEqual(['a1']);
    expect(a.canUndo).toBe(false);
  });
});

describe("a clip only an open gesture's saved history holds (#934)", () => {
  const twoTracks = () =>
    createArrangement({ tracks: [track('A', [clip('a1', 0)]), track('B', [clip('b1', 0)])] });
  const clipIds = (a: Arrangement, trackId: string) =>
    a
      .getTracks()
      .find((t) => t.id === trackId)!
      .clips.map((c) => c.id);

  it('removeClip({ undoable: false }) ends the gesture: no redo brings the clip back', () => {
    const a = twoTracks();
    a.addClip('B', clip('c4', 2 * RATE), { undoable: true });
    a.undo();
    // The gesture's push clears the redo step that holds c4, and keeps it to put back.
    a.setTrackVolume('A', 0.5, { gesture: 'g' });
    a.removeClip('c4', { undoable: false });
    // Back where the gesture began: a gesture still open would put the redo step back.
    a.setTrackVolume('A', 1, { gesture: 'g' });
    expect(a.canRedo).toBe(false);
    while (a.canRedo) a.redo();
    expect(clipIds(a, 'B')).toEqual(['b1']);
  });

  it('a clip only the undo step the limit dropped for the gesture holds: the gesture ends', () => {
    const a = createArrangement({
      tracks: [track('A', [clip('a1', 0), clip('a2', 2 * RATE)])],
      undoLimit: 1,
    });
    a.removeClip('a2');
    // The gesture's push drops the one step the limit allows, and keeps it to put back.
    a.setTrackVolume('A', 0.5, { gesture: 'g' });
    a.removeClip('a2', { undoable: false });
    a.setTrackVolume('A', 1, { gesture: 'g' });
    const seen = [clipIds(a, 'A')];
    while (a.canUndo) {
      a.undo();
      seen.push(clipIds(a, 'A'));
    }
    expect(seen.every((ids) => ids.join() === 'a1')).toBe(true);
  });

  it('control: a clip id nothing holds leaves the gesture open', () => {
    const a = twoTracks();
    a.addClip('B', clip('c4', 2 * RATE), { undoable: true });
    a.undo();
    a.setTrackVolume('A', 0.5, { gesture: 'g' });
    a.removeClip('nope', { undoable: false });
    // The gesture is still open: back at its start it is no step, and the redo step returns.
    a.setTrackVolume('A', 1, { gesture: 'g' });
    expect(a.canUndo).toBe(false);
    expect(a.canRedo).toBe(true);
    a.redo();
    expect(clipIds(a, 'B')).toEqual(['b1', 'c4']);
  });
});

describe('undoable: false takes a clip moved to another track out of every state (#1233)', () => {
  /** Tracks X (with c) and Y, then c moved from X to Y as one undo step. */
  const moved = () => {
    const a = createArrangement({ tracks: [track('X', [clip('c', 0)]), track('Y', [])] });
    a.beginTransaction();
    a.updateTrack('X', (t) => ({ ...t, clips: [] }));
    a.updateTrack('Y', (t) => ({ ...t, clips: [clip('c', 0)] }));
    a.commitTransaction();
    return a;
  };
  const everywhere = (a: Arrangement) => [clipIds(a, 'X'), clipIds(a, 'Y')];

  it('removed from the track it was moved to: no undo brings it back on the track it came from', () => {
    const a = moved();
    a.removeClip('c', { undoable: false });
    expect(everywhere(a)).toEqual([[], []]);
    // The move's step held nothing but the clip: an undo would do nothing.
    expect(a.canUndo).toBe(false);
    a.undo();
    expect(everywhere(a)).toEqual([[], []]);
  });

  it('the move undone, removed from the track it is back on: no redo brings it back on the other', () => {
    const a = moved();
    a.undo();
    a.removeClip('c', { undoable: false });
    expect(everywhere(a)).toEqual([[], []]);
    expect(a.canRedo).toBe(false);
    a.redo();
    expect(everywhere(a)).toEqual([[], []]);
  });

  it('the update it announces names the track that holds the clip now', () => {
    const a = moved();
    a.undo(); // c on X now; the redo step holds it on Y
    const events: unknown[] = [];
    changesOf(a).onChange((e) => events.push(e));
    a.removeClip('c', { undoable: false });
    expect(everywhere(a)).toEqual([[], []]);
    expect(events).toEqual([expect.objectContaining({ type: 'update', trackId: 'X' })]);
    expect(a.canRedo).toBe(false);
  });

  it('the update names the second track when that track holds the clip now', () => {
    const a = moved(); // c on Y, the second track; the undo step holds it on X
    const events: unknown[] = [];
    changesOf(a).onChange((e) => events.push(e));
    a.removeClip('c', { undoable: false });
    expect(everywhere(a)).toEqual([[], []]);
    expect(events).toEqual([expect.objectContaining({ type: 'update', trackId: 'Y' })]);
  });

  it('a step that changed something else besides the move stays, without the clip', () => {
    const a = createArrangement({ tracks: [track('X', [clip('c', 0)]), track('Y', [])] });
    a.beginTransaction();
    a.updateTrack('X', (t) => ({ ...t, clips: [], name: 'renamed' }));
    a.updateTrack('Y', (t) => ({ ...t, clips: [clip('c', 0)] }));
    a.commitTransaction();
    a.removeClip('c', { undoable: false });
    expect(a.canUndo).toBe(true);
    a.undo();
    expect(a.getTracks().find((t) => t.id === 'X')?.name).toBe('X');
    expect(everywhere(a)).toEqual([[], []]);
  });
});

describe('a track whose clips a tempo change made overlap (#1343)', () => {
  /**
   * The time base an engine attaches, with a tempo the test can change as
   * `setTempo` changes the engine's: the clips keep their ticks, and their
   * starts are re-derived from them at the new tempo.
   */
  function tempoTimeBase(ppqn = 960) {
    let bpm = 120;
    return {
      setBpm: (next: number) => {
        bpm = next;
      },
      timeBase: {
        ppqn,
        secondsToTicks: (seconds: number) => (seconds * bpm * ppqn) / 60,
        ticksToSeconds: (tick: number) => (tick * 60) / (ppqn * bpm),
      },
    };
  }

  const ticked = (id: string, startSample: number, startTick: number) => ({
    ...clip(id, startSample),
    startTick,
  });

  it('removeClip removes a clip, as one undo step, although two others overlap', () => {
    const { setBpm, timeBase } = tempoTimeBase();
    const a = createArrangement({
      tracks: [
        track('T', [ticked('c1', 0, 0), ticked('c2', RATE, 960), ticked('c3', 2 * RATE, 1920)]),
      ],
    });
    attachTimeBase(a, timeBase);
    setBpm(240); // c1 (0-1s) and c2 (.5-1.5s) now overlap, without an edit
    (a as ArrangementImpl).recomputeStarts();

    expect(() => a.removeClip('c3')).not.toThrow();
    expect(clipIds(a, 'T')).toEqual(['c1', 'c2']);
    a.undo();
    expect(clipIds(a, 'T')).toEqual(['c1', 'c2', 'c3']);
  });

  it('updateTrack with a list that only takes clips away passes too', () => {
    const { setBpm, timeBase } = tempoTimeBase();
    const a = createArrangement({
      tracks: [
        track('T', [ticked('c1', 0, 0), ticked('c2', RATE, 960), ticked('c3', 2 * RATE, 1920)]),
      ],
    });
    attachTimeBase(a, timeBase);
    setBpm(240);
    (a as ArrangementImpl).recomputeStarts();

    expect(() =>
      a.updateTrack('T', (t) => ({ ...t, clips: t.clips.filter((c) => c.id !== 'c3') }))
    ).not.toThrow();
    expect(clipIds(a, 'T')).toEqual(['c1', 'c2']);
  });
});
