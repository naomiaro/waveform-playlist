import { describe, expect, it } from 'vitest';
import { createTrack, withTake } from '@waveform-playlist/core';
import type { AudioClip, ClipTrack, LoadingClip } from '@waveform-playlist/core';
import { createArrangement } from '../index';
import type { ArrangementChangeInfo, ArrangementEdit } from '../index';
import { sampleClip } from './helpers/samples';

const buffer = (id: string) =>
  ({
    id,
    sampleRate: 48000,
    length: 480000,
    duration: 10,
    numberOfChannels: 1,
  }) as unknown as AudioBuffer;

const buffers = new Map<string, AudioBuffer>();
function clip(id: string, start: number, duration = 2): AudioClip {
  const audioBuffer = buffers.get(id) ?? buffer(id);
  buffers.set(id, audioBuffer);
  return {
    ...sampleClip({
      startSample: start * 48000,
      durationSamples: duration * 48000,
      offsetSamples: 48000,
      audioBuffer,
    }),
    id,
    name: id,
  };
}
const track = (id: string, clips: AudioClip[] = []): ClipTrack => ({
  ...createTrack({ name: id, clips }),
  id,
});

function setup(options: { undoLimit?: number } = {}) {
  const arrangement = createArrangement({
    tracks: [track('A', [clip('a1', 0), clip('a2', 4)]), track('B', [clip('b1', 0)]), track('C')],
    ...options,
  });
  const told: ArrangementChangeInfo[] = [];
  arrangement.subscribe((change) => told.push(change));
  const short = (edit: ArrangementEdit | undefined) =>
    edit && [edit.step, edit.kind, edit.track?.id, edit.clip?.id, edit.count];
  /** What the changes since the last call told, briefly. */
  const edits = () => told.splice(0).map(({ edit }) => short(edit));
  return { arrangement, told, edits };
}

type Subject = ReturnType<typeof setup>['arrangement'];

describe('the edit a subscriber is told of', () => {
  const cases: Array<[string, (a: Subject) => void, unknown[]]> = [
    ['a clip moved', (a) => a.moveClip('a2', 1), ['clipMove', 'A', 'a2', 1]],
    [
      'a clip trimmed on the left',
      (a) => a.trimClip('a2', 'left', 0.5),
      ['clipTrim', 'A', 'a2', 1],
    ],
    [
      'a clip trimmed on the right',
      (a) => a.trimClip('a2', 'right', -0.5),
      ['clipTrim', 'A', 'a2', 1],
    ],
    [
      'other audio put into the same span',
      (a) =>
        a.updateTrack('B', (t) => ({
          ...t,
          clips: t.clips.map((c) => ({ ...c, offset: 2 })),
        })),
      ['clipTrim', 'B', 'b1', 1],
    ],
    ['a clip split', (a) => a.splitClip('a2', 5), ['clipSplit', 'A', 'a2', 1]],
    ['a clip removed', (a) => a.removeClip('a1'), ['clipRemove', 'A', 'a1', 1]],
    [
      'a clip added',
      (a) => a.addClip('C', clip('c1', 0), { undoable: true }),
      ['clipAdd', 'C', 'c1', 1],
    ],
    [
      'a track added',
      (a) => a.addTrack(track('D'), { undoable: true }),
      ['trackAdd', 'D', undefined, 1],
    ],
    ['a track removed', (a) => a.removeTrack('A'), ['trackRemove', 'A', undefined, 1]],
    ['a track moved down', (a) => a.reorderTrack('A', 2), ['trackMove', 'A', undefined, 1]],
    ['a track moved up', (a) => a.reorderTrack('C', 0), ['trackMove', 'C', undefined, 1]],
    [
      'a track moved past one other, down',
      (a) => a.reorderTrack('A', 1),
      ['trackMove', 'A', undefined, 1],
    ],
    [
      'a track moved past one other, up',
      (a) => a.reorderTrack('B', 0),
      ['trackMove', 'B', undefined, 1],
    ],
    ['a volume', (a) => a.setTrackVolume('A', 0.5), ['volume', 'A', undefined, 1]],
    ['a mute', (a) => a.setTrackMute('A', true), ['mute', 'A', undefined, 1]],
    ['a solo', (a) => a.setTrackSolo('A', true), ['solo', 'A', undefined, 1]],
    ['a pan', (a) => a.setTrackPan('A', -1), ['pan', 'A', undefined, 1]],
    [
      'a track renamed',
      (a) => a.updateTrack('A', (t) => ({ ...t, name: 'x' })),
      ['trackChange', 'A', undefined, 1],
    ],
    [
      'a track given another id',
      (a) => a.updateTrack('A', (t) => ({ ...t, id: 'Z' })),
      ['trackChange', 'Z', undefined, 1],
    ],
    [
      'a clip renamed',
      (a) =>
        a.updateTrack('B', (t) => ({
          ...t,
          clips: t.clips.map((c) => ({ ...c, name: 'x' })),
        })),
      ['clipChange', 'B', 'b1', 1],
    ],
    [
      'a take over the middle of a clip: the clip that came in',
      (a) => {
        const tracks = a.getTracks();
        a.updateTrack('B', withTake(tracks[1], clip('take', 0.5, 1), tracks).track);
      },
      ['clipAdd', 'B', 'take', 1],
    ],
    [
      'a clip moved to another track',
      (a) => {
        const [moved] = a.getTracks()[1].clips;
        a.beginTransaction();
        a.updateTrack('B', (t) => ({ ...t, clips: [] }));
        a.updateTrack('C', (t) => ({ ...t, clips: [moved] }));
        a.commitTransaction();
      },
      ['clipMove', 'C', 'b1', 1],
    ],
    [
      'several clips removed in one step',
      (a) => a.updateTrack('A', (t) => ({ ...t, clips: [] })),
      ['clipRemove', 'A', 'a1', 2],
    ],
    [
      'changes of more than one kind in one step',
      (a) => {
        a.beginTransaction();
        a.moveClip('a2', 1);
        a.removeTrack('B');
        a.commitTransaction();
      },
      ['several', undefined, undefined, 2],
    ],
  ];

  it.each(cases)('%s, and its undo and redo', (_, act, expected) => {
    const { arrangement, edits } = setup();
    act(arrangement);
    const made = edits();
    expect(made.filter(Boolean)).toEqual([['made', ...expected]]);
    arrangement.undo();
    expect(edits()).toEqual([['undone', ...expected]]);
    arrangement.redo();
    expect(edits()).toEqual([['redone', ...expected]]);
    arrangement.undo();
    expect(edits()).toEqual([['undone', ...expected]]);
  });

  const inOneStep = (a: Subject, act: () => void) => {
    a.beginTransaction();
    act();
    a.commitTransaction();
  };
  const loading = (id: string, start: number, extra: Partial<LoadingClip> = {}): LoadingClip => ({
    id,
    src: 'same.wav',
    start,
    ...extra,
  });
  const several: Array<[string, number, (a: Subject) => void]> = [
    [
      'a track moved and another muted',
      2,
      (a) => {
        a.reorderTrack('A', 2);
        a.setTrackMute('B', true);
      },
    ],
    [
      'a clip moved and the volume of another track',
      2,
      (a) => {
        a.moveClip('a2', 1);
        a.setTrackVolume('B', 0.5);
      },
    ],
    [
      'a track renamed and a clip on it moved',
      2,
      (a) => {
        a.updateTrack('A', (t) => ({ ...t, name: 'x' }));
        a.moveClip('a2', 1);
      },
    ],
    [
      'a track given another id, and a clip on it moved',
      2,
      (a) => {
        a.updateTrack('A', (t) => ({ ...t, id: 'Z' }));
        a.moveClip('a2', 1);
      },
    ],
    [
      'a track given another id, and its volume',
      2,
      (a) => {
        a.updateTrack('A', (t) => ({ ...t, id: 'Z' }));
        a.setTrackVolume('Z', 0.5);
      },
    ],
    [
      'a track moved and another added',
      2,
      (a) => {
        a.reorderTrack('A', 2);
        a.addTrack(track('D'), { undoable: true });
      },
    ],
    [
      'two tracks moved',
      1,
      (a) => {
        a.addTrack(track('D'));
        a.reorderTrack('D', 0);
        a.reorderTrack('A', 3);
        a.reorderTrack('B', 2);
        a.reorderTrack('C', 1);
      },
    ],
    [
      'a clip added where there is room, and another moved',
      2,
      (a) =>
        a.updateTrack('A', (t) => ({
          ...t,
          clips: [t.clips[0], { ...t.clips[1], start: 10 }, clip('a3', 6)] as AudioClip[],
        })),
    ],
    [
      'a clip removed, and another added elsewhere',
      2,
      (a) => a.updateTrack('B', (t) => ({ ...t, clips: [clip('b2', 6)] })),
    ],
    [
      'the last track removed, and another added with other clips',
      2,
      (a) => {
        a.removeTrack('C');
        a.addTrack(track('D', [clip('d1', 0)]), { undoable: true });
      },
    ],
    [
      'an empty track removed, and an empty one of another name added',
      2,
      (a) => {
        a.removeTrack('C');
        a.addTrack(track('D'), { undoable: true });
      },
    ],
    [
      'a clip that takes the place of one and touches no part of another that is cut',
      2,
      (a) =>
        a.updateTrack('A', (t) => ({
          ...t,
          clips: [clip('a3', 0), { ...t.clips[1], duration: 1 }] as AudioClip[],
        })),
    ],
    [
      'a track removed, and another put in its place with as many other clips',
      2,
      (a) => {
        a.removeTrack('A');
        a.addTrack(track('D', [clip('d1', 0), clip('d2', 4)]), { undoable: true, index: 0 });
      },
    ],
    [
      'a track removed, and another put in its place with some of its clips',
      2,
      (a) => {
        const [first] = a.getTracks()[0].clips as AudioClip[];
        a.removeTrack('A');
        a.addTrack(track('D', [first]), { undoable: true, index: 0 });
      },
    ],
    [
      'a field given to a track, and a clip on it moved',
      2,
      (a) => {
        a.updateTrack('A', (t) => ({ ...t, height: 90 }));
        a.moveClip('a2', 1);
      },
    ],
    [
      'a clip that is moved away from under one that comes in',
      2,
      (a) =>
        a.updateTrack('B', (t) => ({
          ...t,
          clips: [clip('b2', 0, 1), { ...t.clips[0], start: 1 }] as AudioClip[],
        })),
    ],
    [
      'a clip whose length is not known removed, and another added before it',
      2,
      (a) => {
        a.addClip('C', loading('l1', 4));
        a.updateTrack('C', (t) => ({ ...t, clips: [clip('c1', 0)] }));
      },
    ],
  ];

  it.each(several)('is several for %s, and its undo', (_, count, act) => {
    const { arrangement, edits } = setup();
    inOneStep(arrangement, () => act(arrangement));
    expect(edits().filter(Boolean)).toEqual([['made', 'several', undefined, undefined, count]]);
    arrangement.undo();
    expect(edits()).toEqual([['undone', 'several', undefined, undefined, count]]);
  });

  it('names the clip that came in, not what it cut from two others', () => {
    const { arrangement, edits } = setup();
    const tracks = arrangement.getTracks();
    arrangement.updateTrack('A', withTake(tracks[0], clip('take', 1, 4), tracks).track);
    expect(edits()).toEqual([['made', 'clipAdd', 'A', 'take', 1]]);
  });

  it('names the clip that takes the place of one still loading, whose length is not known', () => {
    const { arrangement, edits } = setup();
    const loading: LoadingClip = { id: 'l1', src: 'l1.mp3', start: 1 };
    arrangement.updateTrack('C', (t) => ({ ...t, clips: [loading] }));
    edits();
    arrangement.updateTrack('C', (t) => ({ ...t, clips: [clip('take', 0, 5)] }) as ClipTrack);
    expect(edits()).toEqual([['made', 'clipAdd', 'C', 'take', 1]]);
  });

  it('does not take a field that says nothing for a change of the track', () => {
    const { arrangement, edits } = setup();
    // `createTrack` writes the fields it was not given as undefined.
    arrangement.updateTrack('A', ({ height: _, ...t }) => ({
      ...t,
      clips: t.clips.map((c) => (c.id === 'a2' ? { ...c, start: 6 } : c)),
    }));
    expect(edits()).toEqual([['made', 'clipMove', 'A', 'a2', 1]]);
  });

  it('names every track that was added or removed, and no other', () => {
    const { arrangement, told } = setup();
    inOneStep(arrangement, () => {
      arrangement.addTrack(track('page'));
      arrangement.addTrack(track('D'), { undoable: true });
      arrangement.addTrack(track('page 2'));
      arrangement.addTrack(track('E'), { undoable: true });
    });
    arrangement.undo();
    inOneStep(arrangement, () => ['A', 'B'].forEach((id) => arrangement.removeTrack(id)));
    arrangement.reorderTrack('C', 2);
    const ids = told.flatMap(({ edit }) => (edit ? [edit.trackIds] : []));
    expect(ids).toEqual([['D', 'E'], ['D', 'E'], ['A', 'B'], undefined]);
  });

  it('takes the same clips in another order for a change of the track', () => {
    const { arrangement, edits } = setup();
    arrangement.updateTrack('A', (t) => ({ ...t, clips: [...t.clips].reverse() }) as ClipTrack);
    expect(edits()).toEqual([['made', 'trackChange', 'A', undefined, 1]]);
  });

  it('takes a second clip of the same file for an added one', () => {
    const { arrangement, edits } = setup();
    arrangement.updateTrack('C', (t) => ({ ...t, clips: [loading('l1', 0, { duration: 9 })] }));
    edits();
    arrangement.updateTrack('C', (t) => ({
      ...t,
      clips: [...t.clips, loading('l2', 9, { duration: 1 })],
    }));
    expect(edits()).toEqual([['made', 'clipAdd', 'C', 'l2', 1]]);
  });

  it('is a split also when both halves have new ids, and names the clip that was split', () => {
    const { arrangement, told, edits } = setup();
    arrangement.updateTrack('B', (t) => {
      const [b1] = t.clips as AudioClip[];
      return {
        ...t,
        clips: [
          { ...b1, id: 'l', name: 'b1 (1)', duration: 1 },
          { ...b1, id: 'r', name: 'b1 (2)', duration: 1, start: 1, offset: b1.offset + 1 },
        ],
      };
    });
    expect(told[0].edit?.clip?.name).toBe('b1');
    expect(edits()).toEqual([['made', 'clipSplit', 'B', 'l', 1]]);
  });

  it.each([
    ['before', 2],
    ['after', 8],
  ])('does not take a clip of the same audio %s the span for a half', (_, start) => {
    const { arrangement, edits } = setup();
    arrangement.updateTrack('A', (t) => {
      const [a1, a2] = t.clips as AudioClip[];
      return { ...t, clips: [a1, { ...a2, duration: 1 }, { ...a2, id: 'r', duration: 1, start }] };
    });
    expect(edits()).toEqual([['made', 'several', undefined, undefined, 2]]);
  });

  it('tells a clip that comes from another track, over the end of one, as moved', () => {
    const { arrangement, edits } = setup();
    const [a1] = arrangement.getTracks()[0].clips as AudioClip[];
    arrangement.addClip('C', { ...a1, id: 'c1', duration: 1, start: 1, offset: a1.offset + 1 });
    edits();
    inOneStep(arrangement, () => {
      const [c1] = arrangement.getTracks()[2].clips;
      arrangement.updateTrack('C', (t) => ({ ...t, clips: [] }));
      arrangement.updateTrack('A', (t) => ({
        ...t,
        clips: [{ ...t.clips[0], duration: 1 } as AudioClip, c1, ...t.clips.slice(1)],
      }));
    });
    expect(edits().filter(Boolean)).toEqual([['made', 'clipMove', 'A', 'c1', 1]]);
  });

  it('is told of a pan law the app sets, not of one the first audio decides', () => {
    const { arrangement, edits } = setup();
    arrangement.setTrackPanLaw('C', 'mono');
    arrangement.undo();
    expect(edits()).toEqual([
      ['made', 'panLaw', 'C', undefined, 1],
      ['undone', 'panLaw', 'C', undefined, 1],
    ]);
    inOneStep(arrangement, () => {
      arrangement.addClip('C', clip('c1', 0), { undoable: true });
      arrangement.setTrackVolume('C', 0.5);
    });
    expect(edits().filter(Boolean)).toEqual([['made', 'several', undefined, undefined, 2]]);
  });

  it('names the track that was moved in a transaction, and in its undo and redo', () => {
    for (const [id, to] of [
      ['A', 1],
      ['B', 0],
    ] as const) {
      const { arrangement, edits } = setup();
      inOneStep(arrangement, () => arrangement.reorderTrack(id, to));
      expect(edits().filter(Boolean)).toEqual([['made', 'trackMove', id, undefined, 1]]);
      arrangement.undo();
      arrangement.redo();
      expect(edits()).toEqual([
        ['undone', 'trackMove', id, undefined, 1],
        ['redone', 'trackMove', id, undefined, 1],
      ]);
    }
  });

  it('shows the clip as the edit left it, also when it is undone', () => {
    const { arrangement, told } = setup();
    arrangement.moveClip('a2', 1);
    arrangement.undo();
    expect(told.map(({ edit }) => edit?.clip?.start)).toEqual([5, 5]);
  });

  it('shows what was removed as it was', () => {
    const { arrangement, told } = setup();
    arrangement.removeTrack('A');
    expect(told[0].edit?.track?.name).toBe('A');
  });

  it('is told of a transaction once, at its commit', () => {
    const { arrangement, edits } = setup();
    arrangement.beginTransaction();
    arrangement.moveClip('a2', 1);
    arrangement.moveClip('a2', 1);
    expect(edits()).toEqual([undefined, undefined]);
    arrangement.commitTransaction();
    expect(edits()).toEqual([['made', 'clipMove', 'A', 'a2', 1]]);
  });

  it('is told of an edit when no undo is kept', () => {
    const { arrangement, edits } = setup({ undoLimit: 0 });
    arrangement.moveClip('a2', 1);
    expect(edits()).toEqual([['made', 'clipMove', 'A', 'a2', 1]]);
  });

  it('names the track that was moved after a change that is no step', () => {
    const { arrangement, edits } = setup();
    arrangement.reorderTrack('B', 0);
    arrangement.addTrack(track('D'));
    edits();
    arrangement.undo();
    expect(edits()).toEqual([['undone', 'trackMove', 'B', undefined, 1]]);
  });

  it.each([
    [
      'an aborted transaction',
      (a: Subject) => {
        a.beginTransaction();
        a.moveClip('a2', 1);
        a.abortTransaction();
      },
    ],
    ['a track the page adds', (a: Subject) => a.addTrack(track('D'))],
    ['a clip the page adds', (a: Subject) => a.addClip('C', clip('c1', 0))],
    ['a removal that is no step', (a: Subject) => a.removeTrack('A', { undoable: false })],
    ['a volume that is no step', (a: Subject) => a.setTrackVolume('A', 0.5, { undoable: false })],
    ['a new set of tracks', (a: Subject) => a.setTracks([])],
    [
      'a cleared history',
      (a: Subject) => {
        a.moveClip('a2', 1);
        a.clearHistory();
      },
    ],
  ])('has no edit: %s', (name, act) => {
    const { arrangement, edits } = setup();
    act(arrangement);
    const seen = edits();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[seen.length - 1]).toBeUndefined();
    if (!name.includes('history')) expect(seen.filter(Boolean)).toEqual([]);
  });
});
