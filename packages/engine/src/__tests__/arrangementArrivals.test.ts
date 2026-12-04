/**
 * What the page or the app adds is not an undo step (#994): `addTrack` and
 * `addClip` write the new track or clip into every saved state, so no undo,
 * redo or abort takes it out. `{ undoable: true }` makes it one step (a user
 * edit). The maintainer's rules, 2026-12-01:
 *
 * - D4: an id that an older state uses for something else is the new one's:
 *   the old track or clip is taken out of every saved state first.
 * - D5: an added clip that would overlap a clip of its track in an older
 *   state is left out of that state.
 * - D6: in an older state an added track goes after the nearest track before
 *   it (in the current order) that the state holds; first when none.
 */
import { describe, it, expect } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import { ArrangementImpl as Arrangement } from '../arrangement/Arrangement';
import type { ArrangementChange } from '../arrangement/Arrangement';
import { sampleClip, toSamples } from './helpers/samples';

const SAMPLE_RATE = 48000;
const SECOND = SAMPLE_RATE;

function timeBase() {
  return {
    ppqn: 960,
    secondsToTicks: (seconds: number) => Math.round(seconds * 1920),
    ticksToSeconds: (tick: number) => tick / 1920,
  };
}

function clip(id: string, startSample: number): AudioClip {
  return {
    ...sampleClip({
      startSample,
      durationSamples: SECOND,
      offsetSamples: 0,
      sampleRate: SAMPLE_RATE,
      sourceDurationSamples: 2 * SECOND,
    }),
    id,
  };
}

function track(id: string, clips: AudioClip[], fields: Partial<ClipTrack> = {}): ClipTrack {
  return { ...createTrack({ name: id, clips }), id, ...fields };
}

/** A: a1 at 0 s, a2 at 2 s. B: b1 at 0 s. No history. */
function setup() {
  const arrangement = new Arrangement({ timeBase: timeBase() });
  arrangement.setTracks([
    track('A', [clip('a1', 0), clip('a2', 2 * SECOND)]),
    track('B', [clip('b1', 0)]),
  ]);
  const changes: ArrangementChange[] = [];
  arrangement.onChange((change) => changes.push(change));
  const ids = () => arrangement.getTracks().map((t) => t.id);
  const clipIds = (trackId: string) =>
    arrangement
      .getTracks()
      .find((t) => t.id === trackId)
      ?.clips.map((c) => c.id);
  const startOf = (trackId: string, clipId: string) => {
    const found = arrangement
      .getTracks()
      .find((t) => t.id === trackId)
      ?.clips.find((c) => c.id === clipId);
    return found && 'sourceDuration' in found ? toSamples(found.start, SAMPLE_RATE) : undefined;
  };
  return { arrangement, changes, ids, clipIds, startOf };
}

describe('addTrack: no undo step by default (#994)', () => {
  it('makes no step: canUndo stays false', () => {
    const { arrangement, ids } = setup();
    arrangement.addTrack(track('C', []));
    expect(ids()).toEqual(['A', 'B', 'C']);
    expect(arrangement.canUndo).toBe(false);
  });

  it('is kept by an Undo and a Redo of an earlier edit', () => {
    const { arrangement, ids, startOf } = setup();
    arrangement.moveClip('A', 'a1', SECOND / 2 / SAMPLE_RATE);
    arrangement.addTrack(track('C', []));

    arrangement.undo();
    expect(startOf('A', 'a1')).toBe(0);
    expect(ids()).toEqual(['A', 'B', 'C']);
    expect(arrangement.canUndo).toBe(false);

    arrangement.redo();
    expect(startOf('A', 'a1')).toBe(SECOND / 2);
    expect(ids()).toEqual(['A', 'B', 'C']);
  });

  it('keeps the redo steps', () => {
    const { arrangement, ids, startOf } = setup();
    arrangement.moveClip('A', 'a1', SECOND / 2 / SAMPLE_RATE);
    arrangement.undo();
    arrangement.addTrack(track('C', []));
    expect(arrangement.canRedo).toBe(true);

    arrangement.redo();
    expect(startOf('A', 'a1')).toBe(SECOND / 2);
    expect(ids()).toEqual(['A', 'B', 'C']);
  });

  it('{ undoable: true } is one step, and its Undo takes the track out', () => {
    const { arrangement, ids } = setup();
    arrangement.addTrack(track('C', []), { undoable: true });
    expect(arrangement.canUndo).toBe(true);
    arrangement.undo();
    expect(ids()).toEqual(['A', 'B']);
  });

  it('announces one add and counts one tracks change', () => {
    const { arrangement, changes } = setup();
    const version = arrangement.tracksVersion;
    const told: string[] = [];
    arrangement.subscribe((change) => told.push(change.type));
    arrangement.addTrack(track('C', []));
    expect(changes.map((c) => c.type)).toEqual(['add']);
    expect(told).toEqual(['add']);
    expect(arrangement.tracksVersion).toBe(version + 1);
  });

  it('enters with its mix in the states an Undo returns to', () => {
    const { arrangement } = setup();
    arrangement.moveClip('A', 'a1', SECOND / 2 / SAMPLE_RATE);
    arrangement.addTrack(track('C', [], { volume: 0.5, pan: -0.25 }));
    arrangement.undo();
    expect(arrangement.getMixer().get('C')).toMatchObject({ volume: 0.5, pan: -0.25 });
  });

  it('a refused track changes nothing, history included', () => {
    const { arrangement, ids } = setup();
    arrangement.moveClip('A', 'a1', SECOND / 2 / SAMPLE_RATE);
    expect(() => arrangement.addTrack(track('B', []))).toThrow(/B/);
    expect(ids()).toEqual(['A', 'B']);
    arrangement.undo();
    expect(ids()).toEqual(['A', 'B']);
    expect(arrangement.canUndo).toBe(false);
  });

  describe('D6: where it goes in an older state', () => {
    it('after the nearest track before it that the state holds', () => {
      const { arrangement, ids } = setup();
      arrangement.reorderTrack('B', 0); // [B, A]; the state before is [A, B]
      arrangement.addTrack(track('C', [])); // [B, A, C]: A is before it
      arrangement.undo();
      expect(ids()).toEqual(['A', 'C', 'B']);
    });

    it('first when no track before it is in the state', () => {
      const { arrangement, ids } = setup();
      arrangement.reorderTrack('B', 0);
      arrangement.addTrack(track('C', []), { index: 0 }); // [C, B, A]
      expect(ids()).toEqual(['C', 'B', 'A']);
      arrangement.undo();
      expect(ids()).toEqual(['C', 'A', 'B']);
    });

    it('skips a track before it that the state does not hold', () => {
      const { arrangement, ids } = setup();
      arrangement.addTrack(track('X', []), { undoable: true }); // [A, B, X]
      arrangement.addTrack(track('C', [])); // [A, B, X, C]
      arrangement.undo(); // the state before X: [A, B]
      expect(ids()).toEqual(['A', 'B', 'C']);
    });
  });

  describe('D4: an id an older state uses', () => {
    it('the new track takes it; the removal that is now empty goes', () => {
      const { arrangement, ids, startOf } = setup();
      arrangement.moveClip('A', 'a1', SECOND / 2 / SAMPLE_RATE); // step 1
      arrangement.removeTrack('B'); // step 2: B goes
      arrangement.addTrack(track('B', [clip('n1', 0)])); // a new B

      expect(ids()).toEqual(['A', 'B']);
      arrangement.undo(); // step 2 changed nothing any more: this is step 1
      expect(startOf('A', 'a1')).toBe(0);
      expect(ids()).toEqual(['A', 'B']);
      const b = arrangement.getTracks().find((t) => t.id === 'B');
      expect(b?.clips.map((c) => c.id)).toEqual(['n1']);
      expect(arrangement.canUndo).toBe(false);
    });

    it('a removal that was the only step leaves no step', () => {
      const { arrangement } = setup();
      arrangement.removeTrack('B');
      arrangement.addTrack(track('B', []));
      expect(arrangement.canUndo).toBe(false);
    });
  });

  describe('transactions and gestures', () => {
    it('an abort keeps it; the transaction is not marked changed by it', () => {
      const { arrangement, ids, startOf } = setup();
      arrangement.beginTransaction();
      arrangement.moveClip('A', 'a1', SECOND / 2 / SAMPLE_RATE);
      arrangement.addTrack(track('C', []));
      arrangement.abortTransaction();
      expect(startOf('A', 'a1')).toBe(0);
      expect(ids()).toEqual(['A', 'B', 'C']);

      arrangement.beginTransaction();
      arrangement.addTrack(track('D', []));
      arrangement.commitTransaction();
      expect(arrangement.canUndo).toBe(false);
    });

    it('a mixer gesture goes on across it: one step', () => {
      const { arrangement, ids } = setup();
      arrangement.setTrackVolume('A', 0.5, { gesture: 'g' });
      arrangement.addTrack(track('C', []));
      arrangement.setTrackVolume('A', 0.6, { gesture: 'g' });
      arrangement.undo();
      expect(arrangement.getMixer().get('A')?.volume).toBe(1);
      expect(ids()).toEqual(['A', 'B', 'C']);
      expect(arrangement.canUndo).toBe(false);
    });
  });
});

describe('addClip (#994)', () => {
  it('adds at the end of the track, with no step, kept by Undo and Redo', () => {
    const { arrangement, clipIds, startOf } = setup();
    arrangement.moveClip('A', 'a1', SECOND / 2 / SAMPLE_RATE);
    arrangement.addClip('B', clip('b2', 2 * SECOND));
    expect(clipIds('B')).toEqual(['b1', 'b2']);

    arrangement.undo();
    expect(startOf('A', 'a1')).toBe(0);
    expect(clipIds('B')).toEqual(['b1', 'b2']);
    arrangement.redo();
    expect(clipIds('B')).toEqual(['b1', 'b2']);
  });

  it('{ undoable: true } is one step', () => {
    const { arrangement, clipIds } = setup();
    arrangement.addClip('B', clip('b2', 2 * SECOND), { undoable: true });
    expect(arrangement.canUndo).toBe(true);
    arrangement.undo();
    expect(clipIds('B')).toEqual(['b1']);
  });

  it('announces one update with the track it replaced', () => {
    const { arrangement, changes } = setup();
    const before = arrangement.getTracks().find((t) => t.id === 'B');
    arrangement.addClip('B', clip('b2', 2 * SECOND));
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ type: 'update', trackId: 'B', previous: before });
  });

  it('changes nothing for a track no one has', () => {
    const { arrangement, changes } = setup();
    arrangement.addClip('Z', clip('z1', 0));
    expect(changes).toEqual([]);
  });

  it('is refused, changing nothing, when it overlaps a clip now', () => {
    const { arrangement, clipIds } = setup();
    expect(() => arrangement.addClip('B', clip('b2', SECOND / 2))).toThrow(/overlap/i);
    expect(clipIds('B')).toEqual(['b1']);
  });

  it('is refused when its id is in the track now', () => {
    const { arrangement, clipIds } = setup();
    expect(() => arrangement.addClip('B', clip('b1', 4 * SECOND))).toThrow(/b1/);
    expect(clipIds('B')).toEqual(['b1']);
  });

  it('D5: is left out of an older state where it would overlap', () => {
    const { arrangement, clipIds, startOf } = setup();
    arrangement.moveClip('A', 'a2', SECOND / SAMPLE_RATE); // a2: 2 s → 3 s; the gap at 2 s is free now
    arrangement.addClip('A', clip('c', 2 * SECOND));
    expect(clipIds('A')).toEqual(['a1', 'a2', 'c']);

    arrangement.undo(); // a2 back at 2 s: c would overlap it there
    expect(startOf('A', 'a2')).toBe(2 * SECOND);
    expect(clipIds('A')).toEqual(['a1', 'a2']);

    arrangement.redo();
    expect(clipIds('A')).toEqual(['a1', 'a2', 'c']);
  });

  it('is not in an older state that has no such track', () => {
    const { arrangement, ids, clipIds } = setup();
    arrangement.addTrack(track('C', []), { undoable: true });
    arrangement.addClip('C', clip('c1', 0));
    arrangement.undo();
    expect(ids()).toEqual(['A', 'B']);
    arrangement.redo();
    expect(clipIds('C')).toEqual(['c1']);
  });

  it('D4: a clip id an older state uses in the track is the new clip’s', () => {
    const { arrangement, clipIds, startOf } = setup();
    arrangement.removeClip('B', 'b1'); // a step
    arrangement.addClip('B', clip('b1', 4 * SECOND));
    expect(arrangement.canUndo).toBe(false);
    expect(startOf('B', 'b1')).toBe(4 * SECOND);
    expect(clipIds('B')).toEqual(['b1']);
  });
});

describe('saved states share the current objects (review of #995)', () => {
  it('a gesture that returns to where it began after a no-step addClip leaves no step', () => {
    const { arrangement } = setup();
    arrangement.setTrackVolume('A', 0.5, { gesture: 'g' });
    arrangement.addClip('A', clip('a3', 5 * SECOND));
    arrangement.setTrackVolume('A', 1, { gesture: 'g' });
    expect(arrangement.canUndo).toBe(false);
  });

  it('an undoable: false write after a no-step addClip leaves no Redo that changes nothing', () => {
    const { arrangement } = setup();
    arrangement.setTrackVolume('A', 0.5);
    arrangement.undo();
    arrangement.addClip('A', clip('a3', 5 * SECOND));
    arrangement.setTrackVolume('A', 0.5, { undoable: false });
    expect(arrangement.canRedo).toBe(false);
  });

  it.each([
    ['addClip', (a: Arrangement) => a.addClip('A', clip('a3', 5 * SECOND))],
    ['addTrack', (a: Arrangement) => a.addTrack(track('C', [clip('c1', 0)]))],
  ])('an Undo of a mix-only step after a no-step %s is a mix change', (_, add) => {
    const { arrangement, changes } = setup();
    arrangement.setTrackVolume('A', 0.5);
    add(arrangement);
    const version = arrangement.tracksVersion;
    changes.length = 0;
    arrangement.undo();
    expect(changes.map((c) => c.type)).toEqual(['restoreMix']);
    expect(arrangement.tracksVersion).toBe(version);
  });

  it('a saved state that held the current track gets the same track object', () => {
    const { arrangement } = setup();
    arrangement.addClip('B', clip('b2', 2 * SECOND), { undoable: true });
    arrangement.addClip('A', clip('a3', 5 * SECOND));
    const a = arrangement.getTracks().find((t) => t.id === 'A');
    arrangement.undo();
    expect(arrangement.getTracks().find((t) => t.id === 'A')).toBe(a);
  });
});

describe('the purges of D4 reach a transaction and a gesture (review of #995)', () => {
  const starts = (arrangement: Arrangement, trackId: string) =>
    arrangement
      .getTracks()
      .find((t) => t.id === trackId)
      ?.clips.map(
        (c) => `${c.id}@${'sourceDuration' in c ? toSamples(c.start, SAMPLE_RATE) / SECOND : '?'}`
      );

  it('addTrack inside a transaction whose base holds the id: an abort keeps the new track', () => {
    const { arrangement } = setup();
    arrangement.beginTransaction();
    arrangement.removeTrack('B');
    arrangement.addTrack(track('B', [clip('n1', 5 * SECOND)]));
    arrangement.abortTransaction();
    expect(starts(arrangement, 'B')).toEqual(['n1@5']);
  });

  it('addClip inside a transaction whose base holds the clip id: an abort keeps the new clip', () => {
    const { arrangement } = setup();
    arrangement.beginTransaction();
    arrangement.removeClip('A', 'a1');
    arrangement.addClip('A', clip('a1', 5 * SECOND));
    arrangement.abortTransaction();
    expect(starts(arrangement, 'A')).toEqual(['a2@2', 'a1@5']);
  });

  it('addTrack during a gesture that then returns: no Undo brings the old track back', () => {
    const { arrangement } = setup();
    arrangement.removeTrack('B');
    arrangement.setTrackVolume('A', 0.5, { gesture: 'g' });
    arrangement.addTrack(track('B', [clip('n1', 5 * SECOND)]));
    arrangement.setTrackVolume('A', 1, { gesture: 'g' });
    while (arrangement.canUndo) {
      arrangement.undo();
      expect(starts(arrangement, 'B')).toEqual(['n1@5']);
    }
  });

  it('addClip during a gesture that then returns: no Undo brings the old clip back', () => {
    const { arrangement } = setup();
    arrangement.removeClip('A', 'a1');
    arrangement.setTrackVolume('A', 0.5, { gesture: 'g' });
    arrangement.addClip('A', clip('a1', 5 * SECOND));
    arrangement.setTrackVolume('A', 1, { gesture: 'g' });
    while (arrangement.canUndo) {
      arrangement.undo();
      expect(starts(arrangement, 'A')).toEqual(['a2@2', 'a1@5']);
    }
  });

  it('addClip refuses a clip of the other kind', () => {
    const arrangement = new Arrangement({ timeBase: timeBase() });
    arrangement.setTracks([{ ...track('M', []), kind: 'midi' }]);
    expect(() => arrangement.addClip('M', clip('x', 0))).toThrow(
      /is a midi track but its clip "x" is an audio clip/
    );
    expect(arrangement.getTracks()[0].clips).toEqual([]);
  });
});

describe('inTransaction (review of #995)', () => {
  it('is true between beginTransaction and its commit or abort', () => {
    const { arrangement } = setup();
    expect(arrangement.inTransaction).toBe(false);
    arrangement.beginTransaction();
    expect(arrangement.inTransaction).toBe(true);
    arrangement.commitTransaction();
    expect(arrangement.inTransaction).toBe(false);
    arrangement.beginTransaction();
    arrangement.abortTransaction();
    expect(arrangement.inTransaction).toBe(false);
  });
});

describe('the seeds of the history writes (review of #995, round 2)', () => {
  it('addClip after a D4 purge: the saved states get the current track object', () => {
    const { arrangement } = setup();
    arrangement.setTrackMute('B', true); // a step that shares B with the current state
    arrangement.addClip('B', clip('c2', 0 * SECOND + 2 * SECOND));
    arrangement.removeClip('B', 'c2'); // a step
    arrangement.addClip('B', clip('c2', 4 * SECOND)); // D4: the older c2 goes first
    const b = arrangement.getTracks().find((t) => t.id === 'B');
    arrangement.undo(); // the mute: B is the current track object
    expect(arrangement.getTracks().find((t) => t.id === 'B')).toBe(b);
  });

  it('addTrack: a saved state that shared the current Map shares the new one', () => {
    const { arrangement } = setup();
    arrangement.moveClip('A', 'a1', SECOND / 2 / SAMPLE_RATE); // a step that shares the Map
    arrangement.addTrack(track('C', []));
    const mixer = arrangement.getMixer();
    arrangement.undo();
    expect(arrangement.getMixer()).toBe(mixer);
  });
});
