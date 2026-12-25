/**
 * The track of a take stays (maintainer, 2026-12-24): a call that would take it
 * out throws before anything changes, from the start of the take until its clip
 * is in. Undo, redo and an abort may take it: the take goes on, and its audio
 * is lost unless the track is back when it ends.
 */
import { describe, expect, it } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import { createArrangement, takeNotSaved, trackRemovalRefusal } from '../index';
import type { Arrangement } from '../index';
import { fakeTake } from './helpers/fakeTake';

const track = (id: string) => ({ ...createTrack({ name: `Track ${id}`, clips: [] }), id });
const ids = (arrangement: Arrangement) => arrangement.getTracks().map((t) => t.id);
const REFUSED = /^Cannot remove track "Track A": /;

function setup(phase: 'starting' | 'recording' = 'recording') {
  const arrangement = createArrangement({ tracks: [track('A'), track('B')] });
  const { take, publish } = fakeTake('A', phase);
  const release = arrangement.addTake(take);
  return { arrangement, publish, release };
}

/** What a refused call must leave as it was. */
const state = (a: Arrangement) => ({
  tracks: a.getTracks(),
  mixer: a.getMixer(),
  versions: [a.tracksVersion, a.mixerVersion],
  history: [a.canUndo, a.canRedo, a.inTransaction],
});

describe('arrangement.takeTrackIds', () => {
  it('names the track from the start of a take until it is let go', () => {
    const arrangement = createArrangement({ tracks: [track('A')] });
    const none = arrangement.takeTrackIds;
    expect([...none]).toEqual([]);
    const seen: string[][] = [];
    arrangement.subscribe(() => seen.push([...arrangement.takeTrackIds]));
    const { take, publish } = fakeTake('A', 'starting');
    const release = arrangement.addTake(take);
    const held = arrangement.takeTrackIds;
    publish('recording');
    publish('stopping');
    expect(arrangement.takeTrackIds).toBe(held);
    release();
    expect(seen).toEqual([['A'], ['A'], ['A'], []]);
    expect(arrangement.takeTrackIds).toBe(none);
  });

  it('keeps a track with two takes until both are let go', () => {
    const { arrangement, release } = setup();
    const second = arrangement.addTake(fakeTake('A').take);
    release();
    expect([...arrangement.takeTrackIds]).toEqual(['A']);
    second();
    expect([...arrangement.takeTrackIds]).toEqual([]);
  });
});

describe('a call that would take out the track of a take', () => {
  const calls: Array<[string, (a: Arrangement) => void, RegExp]> = [
    ['removeTrack', (a) => a.removeTrack('A'), REFUSED],
    ['removeTrack, undoable: false', (a) => a.removeTrack('A', { undoable: false }), REFUSED],
    ['setTracks without it', (a) => a.setTracks([track('B')]), REFUSED],
    ['setTracks([])', (a) => a.setTracks([]), REFUSED],
    [
      'updateTrack with another id',
      (a) => a.updateTrack('A', (t) => ({ ...t, id: 'C' })),
      /^Cannot give track "Track A" another id: /,
    ],
  ];

  it.each(calls)('%s throws and changes nothing, until the take is let go', (_n, call, message) => {
    for (const phase of ['starting', 'recording', 'stopping'] as const) {
      const { arrangement, publish, release } = setup('starting');
      if (phase !== 'starting') publish(phase);
      arrangement.removeTrack('B');
      arrangement.undo();
      const before = state(arrangement);
      let told = 0;
      arrangement.subscribe(() => told++);
      expect(() => call(arrangement)).toThrow(message);
      expect(state(arrangement)).toEqual(before);
      expect(arrangement.getTracks()).toBe(before.tracks);
      expect(told).toBe(0);
      release();
      call(arrangement);
      expect(ids(arrangement)).not.toContain('A');
    }
  });

  it('inside a transaction leaves the transaction open', () => {
    const { arrangement } = setup();
    arrangement.beginTransaction();
    arrangement.removeTrack('B');
    expect(() => arrangement.removeTrack('A')).toThrow(REFUSED);
    expect(arrangement.inTransaction).toBe(true);
    arrangement.commitTransaction();
    arrangement.undo();
    expect(ids(arrangement)).toEqual(['A', 'B']);
  });

  it('is refused for that track only, and setTracks that keeps it is not', () => {
    const { arrangement } = setup();
    arrangement.removeTrack('B');
    arrangement.setTracks([track('D'), track('A')]);
    arrangement.updateTrack('A', (t) => ({ ...t, name: 'Vocals' }));
    expect(ids(arrangement)).toEqual(['D', 'A']);
    expect(() => arrangement.removeTrack('A')).toThrow('Cannot remove track "Vocals": ');
  });

  it('names a track without a name', () => {
    const { arrangement } = setup();
    arrangement.updateTrack('A', (t) => ({ ...t, name: '' }));
    expect(trackRemovalRefusal(arrangement, 'A')?.message).toMatch(/track "Untitled"/);
    expect(trackRemovalRefusal(arrangement, 'B')).toBeNull();
    expect(trackRemovalRefusal(arrangement, 'nowhere')).toBeNull();
  });
});

describe('the history may take the track of a take away', () => {
  it('undo and redo', () => {
    const arrangement = createArrangement({ tracks: [] });
    arrangement.addTrack(track('A'), { undoable: true });
    const { take } = fakeTake('A');
    arrangement.addTake(take);
    arrangement.undo();
    expect(ids(arrangement)).toEqual([]);
    expect(arrangement.takes).toEqual([take]);
    expect([...arrangement.takeTrackIds]).toEqual(['A']);
    arrangement.redo();
    expect(ids(arrangement)).toEqual(['A']);
    expect(() => arrangement.removeTrack('A')).toThrow(REFUSED);
  });

  it('the redo of a removal, and the abort of what added it', () => {
    const arrangement = createArrangement({ tracks: [track('A')] });
    arrangement.removeTrack('A');
    arrangement.undo();
    arrangement.addTake(fakeTake('A').take);
    arrangement.redo();
    expect(ids(arrangement)).toEqual([]);

    const other = createArrangement({ tracks: [] });
    other.beginTransaction();
    other.addTrack(track('A'), { undoable: true });
    other.addTake(fakeTake('A').take);
    other.abortTransaction();
    expect(ids(other)).toEqual([]);
  });

  it('once it is gone nothing is refused, also what drops the redo', () => {
    const build = () => {
      const arrangement = createArrangement({ tracks: [track('B')] });
      arrangement.addTrack(track('A'), { undoable: true });
      arrangement.addTake(fakeTake('A').take);
      arrangement.undo();
      return arrangement;
    };
    const purged = build();
    purged.removeTrack('A', { undoable: false });
    expect(purged.canRedo).toBe(false);
    const replaced = build();
    replaced.setTracks([]);
    expect(ids(replaced)).toEqual([]);
  });
});

describe('takeNotSaved', () => {
  it('names the track, never an id', () => {
    expect(takeNotSaved('Vocals').message).toBe(
      'The recording on "Vocals" could not be saved: the track is gone.'
    );
    expect(takeNotSaved('').message).toContain('"Untitled"');
  });

  it('keeps a refusal of the arrangement as its cause, out of the message', () => {
    const refusal = new Error('Track "track_1": a track holds one kind of clip');
    const error = takeNotSaved('Vocals', refusal) as Error & { cause: unknown };
    expect(error.message).toBe(
      'The recording on "Vocals" could not be saved: the track does not take it.'
    );
    expect(error.cause).toBe(refusal);
    expect(takeNotSaved('Vocals', 'text')).toHaveProperty('cause.message', 'text');
  });
});

it('a random run of edits never loses the track of a take but through the history', () => {
  let seed = 7;
  const random = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  const all = ['A', 'B', 'C', 'D'];
  let refusals = 0;
  let takenByHistory = 0;
  for (let run = 0; run < 300; run++) {
    const arrangement = createArrangement({ tracks: [track('A'), track('B')] });
    const held = new Map<string, () => void>();
    for (let step = 0; step < 40; step++) {
      const id = all[random(all.length)];
      const has = ids(arrangement).includes(id);
      const other = all[random(all.length)];
      const undoable = random(2) === 0;
      const before = state(arrangement);
      const was = ids(arrangement);
      const edits: Array<() => void> = [
        () => arrangement.removeTrack(id, { undoable }),
        () => arrangement.setTracks(all.filter(() => random(3) > 0).map(track)),
        () => arrangement.updateTrack(id, (t) => ({ ...t, id: other })),
        () => {
          if (!has) arrangement.addTrack(track(id), { undoable });
        },
      ];
      const history: Array<() => void> = [
        () => arrangement.undo(),
        () => arrangement.redo(),
        () =>
          arrangement.inTransaction
            ? arrangement.abortTransaction()
            : arrangement.beginTransaction(),
        () => {
          if (arrangement.inTransaction) arrangement.commitTransaction();
        },
      ];
      const kind = random(10);
      if (kind < 2) {
        if (held.has(id)) {
          held.get(id)!();
          held.delete(id);
        } else if (has) held.set(id, arrangement.addTake(fakeTake(id).take));
        continue;
      }
      const isEdit = kind < 7;
      try {
        (isEdit ? edits : history)[random(4)]();
      } catch (error) {
        // A track id used twice is refused too.
        if (/^Cannot (remove|give) track/.test((error as Error).message)) refusals++;
        expect(state(arrangement)).toEqual(before);
      }
      const lost = was.filter((t) => held.has(t) && !ids(arrangement).includes(t));
      if (isEdit) expect(lost).toEqual([]);
      else takenByHistory += lost.length;
      expect([...arrangement.takeTrackIds].sort()).toEqual([...held.keys()].sort());
    }
  }
  expect(refusals).toBeGreaterThan(100);
  expect(takenByHistory).toBeGreaterThan(20);
});
