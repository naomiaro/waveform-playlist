/**
 * The arrangement alone: tracks, versions, history and the change it
 * announces, with a fake time base and no engine (#812).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  clipDurationUnits,
  clipTimeOverLimit,
  clipTimeSeconds,
  clipTimeUnits,
  createClipFromSeconds,
  createTrack,
} from '@waveform-playlist/core';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import { ArrangementImpl as Arrangement } from '../arrangement/Arrangement';
import type { ArrangementChange, ArrangementTimeBase } from '../arrangement/Arrangement';
import { createArrangement } from '../index';
import type { Arrangement as PublicArrangement } from '../index';
import { loaded } from './helpers/loadedTracks';
import { sampleClip, toSamples } from './helpers/samples';

const SAMPLE_RATE = 48000;
const TICKS_PER_SECOND = 1920; // 960 ppqn at 120 bpm

function timeBase(ticksPerSecond = TICKS_PER_SECOND): ArrangementTimeBase {
  return {
    ppqn: 960,
    secondsToTicks: (seconds) => Math.round(seconds * ticksPerSecond),
    ticksToSeconds: (tick) => tick / ticksPerSecond,
  };
}

function clip(id: string, startSample: number) {
  return {
    ...sampleClip({
      startSample,
      durationSamples: 48000,
      offsetSamples: 0,
      sampleRate: SAMPLE_RATE,
      sourceDurationSamples: 96000,
    }),
    id,
  };
}

function track(id: string, clips: ReturnType<typeof clip>[]): ClipTrack {
  return { ...createTrack({ name: id, clips }), id };
}

function fixture(): ClipTrack[] {
  return [track('A', [clip('a1', 0), clip('a2', 96000)]), track('B', [clip('b1', 0)])];
}

function setup(options: { undoLimit?: number } = {}) {
  const arrangement = new Arrangement({ ...options, timeBase: timeBase() });
  arrangement.setTracks(fixture());
  const changes: ArrangementChange[] = [];
  arrangement.onChange((change) => changes.push(change));
  const ids = () => arrangement.getTracks().map((t) => t.id);
  const clipOf = (trackId: string, clipId: string) => {
    const found = loaded(arrangement)
      .find((t) => t.id === trackId)
      ?.clips.find((c) => c.id === clipId);
    if (!found) throw new Error(`no clip ${clipId} on ${trackId}`);
    return found;
  };
  return { arrangement, changes, ids, clipOf };
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('Arrangement: tracks', () => {
  it('starts empty, with no history', () => {
    const arrangement = new Arrangement({ timeBase: timeBase() });
    expect(arrangement.getTracks()).toEqual([]);
    expect(arrangement.tracksVersion).toBe(0);
    expect(arrangement.mixerVersion).toBe(0);
    expect(arrangement.canUndo).toBe(false);
    expect(arrangement.canRedo).toBe(false);
  });

  it('setTracks stores copies with a startTick on every clip, bumps tracksVersion, announces "set"', () => {
    const arrangement = new Arrangement({ timeBase: timeBase() });
    const changes: ArrangementChange[] = [];
    arrangement.onChange((change) => changes.push(change));
    const given = fixture();

    arrangement.setTracks(given);

    expect(arrangement.getTracks()).not.toBe(given);
    expect(arrangement.getTracks()[0]).not.toBe(given[0]);
    expect(loaded(arrangement)[0].clips.map((c) => c.startTick)).toEqual([0, 3840]);
    expect(given[0].clips[1].startTick).toBeUndefined();
    expect(arrangement.tracksVersion).toBe(1);
    expect(changes).toEqual([{ type: 'set' }]);
  });

  it('setTracks keeps a startTick a clip already has', () => {
    const arrangement = new Arrangement({ timeBase: timeBase() });
    arrangement.setTracks([track('A', [{ ...clip('a1', 48000), startTick: 7 }])]);
    expect(loaded(arrangement)[0].clips[0].startTick).toBe(7);
  });

  it('setTracks clears the history', () => {
    const { arrangement } = setup();
    arrangement.moveClip('a1', 1000 / SAMPLE_RATE);
    arrangement.undo();
    arrangement.moveClip('a1', 500 / SAMPLE_RATE);
    expect(arrangement.canUndo).toBe(true);
    arrangement.setTracks(fixture());
    expect(arrangement.canUndo).toBe(false);
    expect(arrangement.canRedo).toBe(false);
  });

  // #812: addTrack and updateTrack return nothing, as in the design (during the
  // extraction they returned the stored track for the engine's adapter call).
  it('addTrack appends, gives ticks, is an undo step, announces "add"', () => {
    const { arrangement, changes, ids } = setup();
    const before = arrangement.getTracks();
    arrangement.addTrack(track('C', [clip('c1', 48000)]), { undoable: true });

    expect(ids()).toEqual(['A', 'B', 'C']);
    expect(arrangement.getTracks()).not.toBe(before);
    expect(loaded(arrangement)[2].clips[0].startTick).toBe(1920);
    expect(arrangement.tracksVersion).toBe(2);
    expect(arrangement.canUndo).toBe(true);
    expect(changes).toEqual([{ type: 'add', trackId: 'C' }]);
  });

  // #848: a <daw-track> inserted between two others enters at its place.
  it('addTrack with an index puts the track there, one undo step', () => {
    const { arrangement, changes, ids } = setup();
    arrangement.addTrack(track('C', [clip('c1', 0)]), { undoable: true });
    arrangement.addTrack(track('D', [clip('d1', 0)]), { index: 1, undoable: true });
    expect(ids()).toEqual(['A', 'D', 'B', 'C']);
    expect(changes[changes.length - 1]).toEqual({ type: 'add', trackId: 'D' });
    arrangement.undo();
    expect(ids()).toEqual(['A', 'B', 'C']);
  });

  it('an index past the end appends, a negative one inserts first, a fraction is cut', () => {
    const { arrangement, ids } = setup();
    arrangement.addTrack(track('C', []), { index: 99 });
    arrangement.addTrack(track('D', []), { index: -3 });
    arrangement.addTrack(track('E', []), { index: 1.9 });
    expect(ids()).toEqual(['D', 'E', 'A', 'B', 'C']);
  });

  it('an index that is not a finite number throws and changes nothing', () => {
    const { arrangement, ids } = setup();
    const version = arrangement.tracksVersion;
    for (const index of [NaN, Infinity, '1' as unknown as number]) {
      expect(() => arrangement.addTrack(track('C', []), { index })).toThrow(TypeError);
    }
    expect(ids()).toEqual(['A', 'B']);
    expect(arrangement.tracksVersion).toBe(version);
    expect(arrangement.canUndo).toBe(false);
  });

  it('removeTrack removes, is an undo step, announces "remove"', () => {
    const { arrangement, changes, ids } = setup();
    arrangement.removeTrack('A');
    expect(ids()).toEqual(['B']);
    expect(arrangement.tracksVersion).toBe(2);
    expect(arrangement.canUndo).toBe(true);
    expect(changes).toEqual([{ type: 'remove', trackId: 'A' }]);
  });

  it('removeTrack of an unknown id changes nothing', () => {
    const { arrangement, changes } = setup();
    arrangement.removeTrack('nope');
    expect(arrangement.tracksVersion).toBe(1);
    expect(arrangement.canUndo).toBe(false);
    expect(changes).toEqual([]);
  });

  it('updateTrack replaces the track, gives ticks, is an undo step, announces "update"', () => {
    const { arrangement, changes } = setup();
    arrangement.updateTrack('A', track('A', [clip('a3', 48000)]));
    expect(loaded(arrangement)[0].clips.map((c) => [c.id, c.startTick])).toEqual([['a3', 1920]]);
    expect(arrangement.tracksVersion).toBe(2);
    expect(arrangement.canUndo).toBe(true);
    expect(changes).toEqual([
      { type: 'update', trackId: 'A', previous: expect.objectContaining({ id: 'A' }) },
    ]);
  });

  // updateTrack with an unknown id, history announcements, validation and the
  // order of delivery are in arrangementRules.test.ts.

  it('reorderTrack moves the track, clamps the index, is an undo step, announces "reorder"', () => {
    const { arrangement, changes, ids } = setup();
    arrangement.reorderTrack('A', 99);
    expect(ids()).toEqual(['B', 'A']);
    expect(arrangement.tracksVersion).toBe(2);
    expect(arrangement.canUndo).toBe(true);
    expect(changes).toEqual([{ type: 'reorder' }]);
  });

  it('reorderTrack to the same place, or of an unknown id, changes nothing', () => {
    const { arrangement, changes } = setup();
    arrangement.reorderTrack('A', 0);
    arrangement.reorderTrack('A', -5);
    arrangement.reorderTrack('nope', 1);
    expect(arrangement.tracksVersion).toBe(1);
    expect(arrangement.canUndo).toBe(false);
    expect(changes).toEqual([]);
  });

  it.each([
    ['setTracks', (a: Arrangement, bad: ClipTrack) => a.setTracks([bad])],
    ['addTrack', (a: Arrangement, bad: ClipTrack) => void a.addTrack(bad)],
    ['updateTrack', (a: Arrangement, bad: ClipTrack) => void a.updateTrack('A', bad)],
  ])('%s with a track of the wrong kind throws and leaves everything as it was', (_, run) => {
    const { arrangement, changes } = setup();
    arrangement.moveClip('a1', 1000 / SAMPLE_RATE);
    changes.length = 0;
    const tracks = arrangement.getTracks();
    const bad: ClipTrack = { ...track('A', [clip('x', 0)]), kind: 'midi' };

    expect(() => run(arrangement, bad)).toThrow(/\[waveform-playlist\]/);

    expect(arrangement.getTracks()).toBe(tracks);
    expect(arrangement.tracksVersion).toBe(2);
    expect(changes).toEqual([]);
    // The history holds the one step from before, and no step for the refused call.
    arrangement.undo();
    expect(arrangement.canUndo).toBe(false);
  });
});

describe('Arrangement: clips', () => {
  it('moveClip moves by the constrained delta, updates the tick, announces "update", returns the delta', () => {
    const { arrangement, changes, clipOf } = setup();
    const others = arrangement.getTracks()[1];

    expect(toSamples(arrangement.moveClip('a1', 24000 / SAMPLE_RATE), SAMPLE_RATE)).toBe(24000);

    expect(toSamples(clipOf('A', 'a1').start, SAMPLE_RATE)).toBe(24000);
    expect(clipOf('A', 'a1').startTick).toBe(960);
    expect(arrangement.getTracks()[1]).toBe(others);
    expect(arrangement.tracksVersion).toBe(2);
    expect(arrangement.canUndo).toBe(true);
    expect(changes).toEqual([
      { type: 'update', trackId: 'A', previous: expect.objectContaining({ id: 'A' }) },
    ]);
  });

  it('moveClip stops at a neighbour', () => {
    const { arrangement, clipOf } = setup();
    expect(toSamples(arrangement.moveClip('a1', 500000 / SAMPLE_RATE), SAMPLE_RATE)).toBe(48000);
    expect(toSamples(clipOf('A', 'a1').start, SAMPLE_RATE)).toBe(48000);
  });

  it('moveClip that cannot move returns 0 and changes nothing', () => {
    const { arrangement, changes } = setup();
    expect(toSamples(arrangement.moveClip('a1', -1000 / SAMPLE_RATE), SAMPLE_RATE)).toBe(0);
    expect(arrangement.tracksVersion).toBe(1);
    expect(arrangement.canUndo).toBe(false);
    expect(changes).toEqual([]);
  });

  it('moveClip, trimClip and splitClip warn for an unknown clip id and change nothing', () => {
    const { arrangement, changes } = setup();
    expect(toSamples(arrangement.moveClip('nope', 10 / SAMPLE_RATE), SAMPLE_RATE)).toBe(0);
    arrangement.trimClip('nope', 'left', 10 / SAMPLE_RATE);
    arrangement.splitClip('nope', 10 / SAMPLE_RATE);
    expect(warn).toHaveBeenCalledTimes(3);
    expect(warn.mock.calls.every((call: unknown[]) => String(call[0]).includes('"nope"'))).toBe(
      true
    );
    expect(
      warn.mock.calls.every((call: unknown[]) =>
        /\[waveform-playlist\/engine\]/.test(String(call[0]))
      )
    ).toBe(true);
    expect(arrangement.tracksVersion).toBe(1);
    expect(changes).toEqual([]);
  });

  it('trimClip on the left moves the start, the offset and the tick, and shortens the clip', () => {
    const { arrangement, changes, clipOf } = setup();
    arrangement.trimClip('a2', 'left', 24000 / SAMPLE_RATE);
    const trimmed = clipOf('A', 'a2');
    expect(toSamples(trimmed.start, SAMPLE_RATE)).toBe(120000);
    expect(trimmed.startTick).toBe(4800);
    expect(toSamples(trimmed.offset, SAMPLE_RATE)).toBe(24000);
    expect(toSamples(trimmed.duration, SAMPLE_RATE)).toBe(24000);
    expect(arrangement.canUndo).toBe(true);
    expect(changes).toEqual([
      { type: 'update', trackId: 'A', previous: expect.objectContaining({ id: 'A' }) },
    ]);
  });

  it('an "update" carries the track object it replaced, for a clip edit and for updateTrack', () => {
    const { arrangement, changes } = setup();
    const first = arrangement.getTracks()[0];
    arrangement.moveClip('a1', 24000 / SAMPLE_RATE);
    const second = arrangement.getTracks()[0];
    arrangement.updateTrack('A', (current) => ({ ...current, name: 'renamed' }));

    expect(second).not.toBe(first);
    expect(changes).toHaveLength(2);
    expect((changes[0] as { previous: unknown }).previous).toBe(first);
    expect((changes[1] as { previous: unknown }).previous).toBe(second);
  });

  it('trimClip on the right changes the duration only', () => {
    const { arrangement, changes, clipOf } = setup();
    arrangement.trimClip('a1', 'right', -1000 / SAMPLE_RATE);
    expect(toSamples(clipOf('A', 'a1').duration, SAMPLE_RATE)).toBe(47000);
    expect(toSamples(clipOf('A', 'a1').start, SAMPLE_RATE)).toBe(0);
    expect(changes).toEqual([
      { type: 'update', trackId: 'A', previous: expect.objectContaining({ id: 'A' }) },
    ]);
  });

  it('trimClip keeps the minimum duration of a tenth of a second at the time base’s rate', () => {
    const { arrangement, clipOf } = setup();
    arrangement.trimClip('a1', 'right', -48000 / SAMPLE_RATE);
    expect(toSamples(clipOf('A', 'a1').duration, SAMPLE_RATE)).toBe(4800);
  });

  it('constrainTrimDelta answers without changing anything', () => {
    const { arrangement, changes } = setup();
    expect(
      toSamples(arrangement.constrainTrimDelta('a1', 'right', -48000 / SAMPLE_RATE), SAMPLE_RATE)
    ).toBe(-43200);
    expect(
      toSamples(arrangement.constrainTrimDelta('nope', 'right', 10 / SAMPLE_RATE), SAMPLE_RATE)
    ).toBe(0);
    expect(arrangement.tracksVersion).toBe(1);
    expect(changes).toEqual([]);
  });

  it('getClipBounds returns the four numbers, or null', () => {
    const { arrangement } = setup();
    expect(arrangement.getClipBounds('a2')).toEqual({
      offset: 0,
      duration: 1,
      start: 2,
      sourceDuration: 2,
    });
    expect(arrangement.getClipBounds('nope')).toBeNull();
  });

  it('splitClip replaces the clip with two, each with a tick, and announces "update"', () => {
    const { arrangement, changes } = setup();
    arrangement.splitClip('a1', 24000 / SAMPLE_RATE);
    const clips = loaded(arrangement)[0].clips;
    expect(
      clips.map((c) => [
        toSamples(c.start, SAMPLE_RATE),
        toSamples(c.duration, SAMPLE_RATE),
        c.startTick,
      ])
    ).toEqual([
      [0, 24000, 0],
      [24000, 24000, 960],
      [96000, 48000, 3840],
    ]);
    expect(arrangement.canUndo).toBe(true);
    expect(changes).toEqual([
      { type: 'update', trackId: 'A', previous: expect.objectContaining({ id: 'A' }) },
    ]);
  });

  it('splitClip on a MIDI track leaves two MIDI clips the arrangement accepts again (#838)', () => {
    const arrangement = new Arrangement({ timeBase: timeBase() });
    const notes = [{ midi: 60, name: 'C4', time: 0.25, duration: 1, velocity: 0.8 }];
    const midiClip = { ...clip('m1', 0), midiNotes: notes, midiChannel: 3, midiProgram: 5 };
    arrangement.setTracks([{ ...track('M', [midiClip]), kind: 'midi' }]);
    arrangement.splitClip('m1', 24000 / SAMPLE_RATE);

    const halves = loaded(arrangement)[0].clips;
    expect(halves.map((c) => [c.id === 'm1', c.midiNotes, c.midiChannel, c.midiProgram])).toEqual([
      [true, notes, 3, 5],
      [false, notes, 3, 5],
    ]);
    // Until #838 the halves were audio clips, and the next entry of the track threw.
    const split = loaded(arrangement)[0];
    expect(() => arrangement.updateTrack('M', { ...split })).not.toThrow();
    expect(() => arrangement.setTracks([...loaded(arrangement)])).not.toThrow();
  });

  it('an undo of a MIDI split brings back the one clip with its notes (#838)', () => {
    const arrangement = new Arrangement({ timeBase: timeBase() });
    const notes = [{ midi: 60, name: 'C4', time: 0.25, duration: 1, velocity: 0.8 }];
    const midiClip = { ...clip('m1', 0), midiNotes: notes, midiChannel: 3 };
    arrangement.setTracks([{ ...track('M', [midiClip]), kind: 'midi' }]);
    arrangement.splitClip('m1', 24000 / SAMPLE_RATE);
    arrangement.undo();
    const clips = loaded(arrangement)[0].clips;
    expect(
      clips.map((c) => [c.id, toSamples(c.duration, SAMPLE_RATE), c.midiNotes, c.midiChannel])
    ).toEqual([['m1', 48000, notes, 3]]);
  });

  it('splitClip too close to an edge warns and changes nothing', () => {
    const { arrangement, changes } = setup();
    arrangement.splitClip('a1', 100 / SAMPLE_RATE);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(arrangement.tracksVersion).toBe(1);
    expect(changes).toEqual([]);
  });
});

// The mixer part (getMixer and the four setters) is in arrangementMixer.test.ts.

describe('Arrangement: history', () => {
  it('undo and redo restore the tracks, bump tracksVersion, and announce "restore" with the tracks they replaced', () => {
    const { arrangement, changes, clipOf } = setup();
    arrangement.moveClip('a1', 10000 / SAMPLE_RATE);
    const moved = arrangement.getTracks();
    const mixer = arrangement.getMixer();
    changes.length = 0;

    arrangement.undo();
    expect(toSamples(clipOf('A', 'a1').start, SAMPLE_RATE)).toBe(0);
    expect(arrangement.tracksVersion).toBe(3);
    expect(arrangement.canUndo).toBe(false);
    expect(arrangement.canRedo).toBe(true);
    // Rule (#843): a restore also carries the mix from before (`previousMixer`);
    // before, `{ type: 'restore', previous: moved }`.
    expect(changes).toEqual([{ type: 'restore', previous: moved, previousMixer: mixer }]);
    expect(changes[0].type === 'restore' && changes[0].previous).toBe(moved);

    const undone = arrangement.getTracks();
    arrangement.redo();
    expect(toSamples(clipOf('A', 'a1').start, SAMPLE_RATE)).toBe(10000);
    expect(arrangement.tracksVersion).toBe(4);
    expect(arrangement.canUndo).toBe(true);
    expect(arrangement.canRedo).toBe(false);
    expect(changes[1].type === 'restore' && changes[1].previous).toBe(undone);
  });

  it('undo and redo with nothing to do change nothing', () => {
    const { arrangement, changes } = setup();
    arrangement.undo();
    arrangement.redo();
    expect(arrangement.tracksVersion).toBe(1);
    expect(changes).toEqual([]);
  });

  it('a new edit clears the redo stack', () => {
    const { arrangement } = setup();
    arrangement.moveClip('a1', 10000 / SAMPLE_RATE);
    arrangement.undo();
    expect(arrangement.canRedo).toBe(true);
    arrangement.moveClip('a1', 5000 / SAMPLE_RATE);
    expect(arrangement.canRedo).toBe(false);
  });

  it.each([
    ['a trim', (a: Arrangement) => a.trimClip('a1', 'right', -1000 / SAMPLE_RATE)],
    ['a split', (a: Arrangement) => a.splitClip('a1', 24000 / SAMPLE_RATE)],
    ['an addTrack', (a: Arrangement) => void a.addTrack(track('C', []), { undoable: true })],
    ['a removeTrack', (a: Arrangement) => a.removeTrack('A')],
    ['a reorderTrack', (a: Arrangement) => a.reorderTrack('A', 1)],
    ['an updateTrack', (a: Arrangement) => void a.updateTrack('A', track('A', [clip('a3', 0)]))],
  ])('undo of %s gives back the tracks from before; redo the tracks from after', (_, edit) => {
    const { arrangement } = setup();
    const before = structuredClone(arrangement.getTracks());
    edit(arrangement);
    const after = structuredClone(arrangement.getTracks());
    expect(after).not.toEqual(before);

    arrangement.undo();
    expect(arrangement.getTracks()).toEqual(before);
    arrangement.redo();
    expect(arrangement.getTracks()).toEqual(after);
  });

  it('keeps at most undoLimit steps', () => {
    const { arrangement } = setup({ undoLimit: 3 });
    for (let i = 0; i < 5; i++) arrangement.moveClip('a1', 100 / SAMPLE_RATE);
    let undone = 0;
    while (arrangement.canUndo) {
      arrangement.undo();
      undone++;
    }
    expect(undone).toBe(3);
    expect(arrangement.undoLimit).toBe(3);
  });

  it('undoLimit defaults to 100', () => {
    expect(new Arrangement({ timeBase: timeBase() }).undoLimit).toBe(100);
  });

  // #812: every history change is announced; that clearHistory announces
  // "history" is in arrangementRules.test.ts (this test once said "nothing").
  it('clearHistory empties both stacks', () => {
    const { arrangement } = setup();
    arrangement.moveClip('a1', 10000 / SAMPLE_RATE);
    arrangement.moveClip('a1', 10000 / SAMPLE_RATE);
    arrangement.undo();
    arrangement.clearHistory();
    expect(arrangement.canUndo).toBe(false);
    expect(arrangement.canRedo).toBe(false);
  });
});

describe('Arrangement: transactions', () => {
  it('changes inside one push no step; commit pushes one', () => {
    const { arrangement, changes, clipOf } = setup();
    arrangement.beginTransaction();
    arrangement.moveClip('a1', 1000 / SAMPLE_RATE);
    arrangement.moveClip('a1', 1000 / SAMPLE_RATE);
    expect(arrangement.canUndo).toBe(false);
    expect(changes).toHaveLength(2);

    arrangement.commitTransaction();
    expect(arrangement.canUndo).toBe(true);
    // #812: the commit is a history change and is announced (it was silent).
    expect(changes.map((c) => c.type)).toEqual(['update', 'update', 'history']);

    arrangement.undo();
    expect(toSamples(clipOf('A', 'a1').start, SAMPLE_RATE)).toBe(0);
    expect(arrangement.canUndo).toBe(false);
  });

  it('commit clears the redo stack when something changed', () => {
    const { arrangement } = setup();
    arrangement.moveClip('a1', 1000 / SAMPLE_RATE);
    arrangement.undo();
    arrangement.beginTransaction();
    arrangement.moveClip('a1', 500 / SAMPLE_RATE);
    arrangement.commitTransaction();
    expect(arrangement.canRedo).toBe(false);
  });

  it('commit with no change pushes no step and keeps the redo stack', () => {
    const { arrangement } = setup();
    arrangement.moveClip('a1', 1000 / SAMPLE_RATE);
    arrangement.undo();
    arrangement.beginTransaction();
    arrangement.commitTransaction();
    expect(arrangement.canUndo).toBe(false);
    expect(arrangement.canRedo).toBe(true);
  });

  it('commit respects undoLimit', () => {
    const { arrangement } = setup({ undoLimit: 1 });
    arrangement.moveClip('a1', 100 / SAMPLE_RATE);
    arrangement.beginTransaction();
    arrangement.moveClip('a1', 100 / SAMPLE_RATE);
    arrangement.commitTransaction();
    arrangement.undo();
    expect(arrangement.canUndo).toBe(false);
  });

  it('abort restores the tracks from before it and announces "restore"', () => {
    const { arrangement, changes, clipOf } = setup();
    arrangement.beginTransaction();
    arrangement.moveClip('a1', 1000 / SAMPLE_RATE);
    const dragged = arrangement.getTracks();
    const mixer = arrangement.getMixer();
    changes.length = 0;

    arrangement.abortTransaction();

    expect(toSamples(clipOf('A', 'a1').start, SAMPLE_RATE)).toBe(0);
    expect(arrangement.canUndo).toBe(false);
    expect(arrangement.canRedo).toBe(false);
    // Rule (#843): a restore also carries the mix from before (`previousMixer`);
    // before, `{ type: 'restore', previous: dragged }`.
    expect(changes).toEqual([{ type: 'restore', previous: dragged, previousMixer: mixer }]);
  });

  it('abort with no change restores nothing and announces nothing', () => {
    const { arrangement, changes } = setup();
    const tracks = arrangement.getTracks();
    arrangement.beginTransaction();
    arrangement.abortTransaction();
    expect(arrangement.getTracks()).toBe(tracks);
    expect(arrangement.tracksVersion).toBe(1);
    expect(changes).toEqual([]);
  });

  it('commit or abort without a transaction warns and does nothing', () => {
    const { arrangement } = setup();
    arrangement.commitTransaction();
    arrangement.abortTransaction();
    expect(warn).toHaveBeenCalledTimes(2);
    expect(arrangement.canUndo).toBe(false);
  });

  it('a second beginTransaction warns and takes a new base', () => {
    const { arrangement, clipOf } = setup();
    arrangement.beginTransaction();
    arrangement.moveClip('a1', 1000 / SAMPLE_RATE);
    arrangement.beginTransaction();
    expect(warn).toHaveBeenCalledTimes(1);
    arrangement.moveClip('a1', 1000 / SAMPLE_RATE);
    arrangement.abortTransaction();
    expect(toSamples(clipOf('A', 'a1').start, SAMPLE_RATE)).toBe(1000);
  });
});

describe('Arrangement: recomputeStarts', () => {
  it('derives startSample from startTick through the time base, bumps tracksVersion, announces "recompute"', () => {
    let ticksPerSecond = TICKS_PER_SECOND;
    const arrangement = new Arrangement({
      timeBase: {
        ppqn: 960,
        secondsToTicks: (seconds) => Math.round(seconds * ticksPerSecond),
        ticksToSeconds: (tick) => tick / ticksPerSecond,
      },
    });
    arrangement.setTracks(fixture());
    const changes: ArrangementChange[] = [];
    arrangement.onChange((change) => changes.push(change));

    ticksPerSecond = TICKS_PER_SECOND / 2; // half the tempo
    arrangement.recomputeStarts();

    expect(loaded(arrangement)[0].clips.map((c) => toSamples(c.start, SAMPLE_RATE))).toEqual([
      0, 192000,
    ]);
    expect(arrangement.tracksVersion).toBe(2);
    expect(arrangement.canUndo).toBe(false);
    expect(changes).toEqual([{ type: 'recompute' }]);
  });

  it('does nothing while no engine is attached (there is no tempo to convert with)', () => {
    const arrangement = new Arrangement({ tracks: fixture() });
    const changes: ArrangementChange[] = [];
    arrangement.onChange((change) => changes.push(change));
    const tracks = arrangement.getTracks();
    expect(() => arrangement.recomputeStarts()).not.toThrow();
    expect(arrangement.getTracks()).toBe(tracks);
    expect(arrangement.tracksVersion).toBe(1);
    expect(changes).toEqual([]);
  });

  // #812, immutability: a clip is never written in place, so the earlier test
  // that deleted a clip's startTick to show "left where it is" is gone.
  it('changes nothing in a clip whose start is already right, and keeps the object', () => {
    const { arrangement, clipOf } = setup();
    const a2 = clipOf('A', 'a2');
    const tracks = arrangement.getTracks();
    arrangement.recomputeStarts();
    expect(clipOf('A', 'a2')).toBe(a2);
    expect(arrangement.getTracks()[0]).toBe(tracks[0]);
    expect(arrangement.tracksVersion).toBe(2);
  });
  it('keeps a clip whose start is the same grid time as its tick, though not the same double', () => {
    // 97 bpm at 960 ppqn: most ticks give seconds that are not grid values.
    const ticksPerSecond = (960 * 97) / 60;
    const base = timeBase(ticksPerSecond);
    const tick = [960, 1920, 2880, 3840].find(
      (t) => clipTimeSeconds(clipTimeUnits(base.ticksToSeconds(t))) !== base.ticksToSeconds(t)
    )!;
    expect(tick).toBeDefined();
    const arrangement = new Arrangement({ timeBase: base });
    // The start as an edit stores it: the grid value of the tick's time.
    const stored = clipTimeSeconds(clipTimeUnits(base.ticksToSeconds(tick)));
    arrangement.setTracks([
      {
        ...fixture()[0],
        clips: [{ ...clip('a1', 0), startTick: tick, start: stored }],
      },
    ]);
    const [track] = arrangement.getTracks();

    arrangement.recomputeStarts();

    expect(arrangement.getTracks()[0]).toBe(track);
    expect(arrangement.getTracks()[0].clips[0]).toBe(track.clips[0]);
  });

  it('replaces a clip whose start is one grid unit from its tick', () => {
    // 97 bpm: tick 960's time is between two grid units.
    const base = timeBase((960 * 97) / 60);
    const arrangement = new Arrangement({ timeBase: base });
    const right = base.ticksToSeconds(960);
    expect(clipTimeSeconds(clipTimeUnits(right))).not.toBe(right);
    const off = clipTimeSeconds(clipTimeUnits(right) + 1);
    arrangement.setTracks([
      { ...fixture()[0], clips: [{ ...clip('a1', 0), startTick: 960, start: off }] },
    ]);

    arrangement.recomputeStarts();

    // Stored as an edit stores it: the grid value of the tick's time.
    expect(loaded(arrangement)[0].clips[0].start).toBe(clipTimeSeconds(clipTimeUnits(right)));
  });

  it('keeps the length on the grid, so a clip on the source-end margin stays valid (#1093)', () => {
    const U = 282_240_000;
    const MARGIN = U / 44100;
    // 120 bpm at 960 ppqn: tick 1920 is 1 s, on a unit.
    let ticksPerSecond = (960 * 120) / 60;
    const arrangement = new Arrangement({
      timeBase: {
        ppqn: 960,
        secondsToTicks: (seconds) => Math.round(seconds * ticksPerSecond),
        ticksToSeconds: (tick) => tick / ticksPerSecond,
      },
    });
    const onMargin = {
      ...createClipFromSeconds({ start: 1, offset: 0, duration: 1, sourceDuration: 1 }),
      id: 'm',
      startTick: 1920,
      duration: (U + MARGIN + 0.45) / U,
    };
    arrangement.setTracks([{ ...fixture()[0], clips: [onMargin] }]);
    const units = clipDurationUnits(onMargin);
    for (const bpm of [100.74, 101.85, 102.22]) {
      ticksPerSecond = (960 * bpm) / 60;
      arrangement.recomputeStarts();
      const held = loaded(arrangement)[0].clips[0];
      expect(clipDurationUnits(held), String(bpm)).toBe(units);
      expect(() => arrangement.setTracks(arrangement.getTracks()), String(bpm)).not.toThrow();
    }
  });

  it('keeps the length on the grid for a clip that entered at a start between two units', () => {
    const U = 282_240_000;
    const MARGIN = U / 44100;
    let ticksPerSecond = (960 * 120) / 60;
    const arrangement = new Arrangement({
      timeBase: {
        ppqn: 960,
        secondsToTicks: (seconds) => Math.round(seconds * ticksPerSecond),
        ticksToSeconds: (tick) => tick / ticksPerSecond,
      },
    });
    // Its length on the grid is on the margin; its duration's own unit is one past.
    const between = {
      ...createClipFromSeconds({ start: 1, offset: 0, duration: 1, sourceDuration: 1 }),
      id: 'm',
      startTick: 1920,
      start: 1 + 0.7 / U,
      duration: (U + MARGIN + 0.6) / U,
    };
    expect(clipTimeUnits(between.duration)).toBe(clipDurationUnits(between) + 1);
    arrangement.setTracks([{ ...fixture()[0], clips: [between] }]);
    for (const bpm of [100.74, 101.85, 102.22, 133.3]) {
      ticksPerSecond = (960 * bpm) / 60;
      arrangement.recomputeStarts();
      const held = loaded(arrangement)[0].clips[0];
      expect(clipDurationUnits(held), String(bpm)).toBe(U + MARGIN);
      expect(() => arrangement.setTracks(arrangement.getTracks()), String(bpm)).not.toThrow();
    }
  });

  it('startOverLimitWith reads the times recomputeStarts would store', () => {
    // Found by search: at this start the stored times end at the limit, while
    // the tick's double with the duration kept would end a unit before it.
    const tickTime = 4194300.6187194223;
    const arrangement = new Arrangement({ timeBase: timeBase() });
    const near = {
      ...createClipFromSeconds({ start: 2, offset: 0, duration: 1, sourceDuration: 10 }),
      id: 'n',
      startTick: 960,
      start: 2.5549644382324166,
      duration: 3.3812805752226605,
    };
    arrangement.setTracks([{ ...fixture()[0], clips: [near] }]);
    expect(clipTimeOverLimit({ start: tickTime, offset: 0, duration: near.duration })).toBeNull();
    expect(arrangement.startOverLimitWith(() => tickTime)).toMatch(/clip "n"/);
  });
});

describe('Arrangement: onChange', () => {
  it('returns a function that stops the listener', () => {
    const arrangement = new Arrangement({ timeBase: timeBase() });
    const listener = vi.fn();
    const stop = arrangement.onChange(listener);
    arrangement.setTracks(fixture());
    stop();
    arrangement.setTracks(fixture());
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('is told after the state has changed', () => {
    const arrangement = new Arrangement({ timeBase: timeBase() });
    const seen: number[] = [];
    arrangement.onChange(() =>
      seen.push(arrangement.getTracks().length, arrangement.tracksVersion)
    );
    arrangement.setTracks(fixture());
    expect(seen).toEqual([2, 1]);
  });
});

describe('undoLimit is read back through the public interface (#934)', () => {
  it('is the option, or 100 without one, and the history keeps to it', () => {
    // Typed as the public interface: `pnpm typecheck` fails here if the member is not declared.
    const limited: PublicArrangement = createArrangement({ undoLimit: 2 });
    const byDefault: PublicArrangement = createArrangement();
    expect(limited.undoLimit).toBe(2);
    expect(byDefault.undoLimit).toBe(100);

    limited.setTracks([{ ...createTrack({ name: 'A', clips: [] }), id: 'A' }]);
    for (const name of ['b', 'c', 'd']) limited.updateTrack('A', (t) => ({ ...t, name }));
    let steps = 0;
    while (limited.canUndo) {
      limited.undo();
      steps++;
    }
    expect(steps).toBe(limited.undoLimit);
  });
});

describe('Arrangement: the clip edits find a clip by its id, on whichever track holds it', () => {
  const RATE = 48000;
  const clipAt = (id: string, start: number): AudioClip => ({
    ...sampleClip({
      startSample: start * RATE,
      durationSamples: RATE,
      offsetSamples: 0,
      sampleRate: RATE,
      sourceDurationSamples: 4 * RATE,
    }),
    id,
  });
  const twoTracks = () =>
    createArrangement({
      tracks: [
        { ...createTrack({ name: 'A', clips: [clipAt('a1', 0)] }), id: 'A' },
        { ...createTrack({ name: 'B', clips: [clipAt('b1', 0), clipAt('b2', 4)] }), id: 'B' },
      ],
    });
  const clipOf = (a: ReturnType<typeof twoTracks>, id: string) =>
    a
      .getTracks()
      .flatMap((t) => t.clips)
      .find((c) => c.id === id) as AudioClip;

  it('moveClip, trimClip, splitClip, getClipBounds and constrainTrimDelta reach a clip on the second track', () => {
    const a = twoTracks();
    expect(a.getClipBounds('b2')).toMatchObject({ start: 4, duration: 1 });
    expect(a.constrainTrimDelta('b2', 'right', 10)).toBe(3); // to the end of its 4 s source
    expect(a.moveClip('b2', 1)).toBe(1);
    expect(clipOf(a, 'b2').start).toBe(5);
    a.trimClip('b2', 'right', -0.5);
    expect(clipOf(a, 'b2').duration).toBe(0.5);
    a.splitClip('b2', 5.25);
    const b = a.getTracks().find((t) => t.id === 'B')!;
    expect(b.clips.map((c) => c.id).slice(0, 2)).toEqual(['b1', 'b2']);
    expect(b.clips).toHaveLength(3);
    expect(a.getTracks().find((t) => t.id === 'A')!.clips).toHaveLength(1);
  });
});
