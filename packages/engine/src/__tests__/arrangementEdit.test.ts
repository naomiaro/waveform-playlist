import { describe, expect, it } from 'vitest';
import { createTrack, withTake } from '@waveform-playlist/core';
import type { AudioClip, ClipTrack, LoadingAudioClip, LoadingClip } from '@waveform-playlist/core';
import { createArrangement } from '../index';
import { BeatsEngine as EditorEngine } from './helpers/beatsEngine';
import type { ArrangementChangeInfo, ArrangementEdit } from '../index';
import { attachTimeBase } from '../arrangement/attach';
import { single, throwsAt } from './helpers/mapAdapter';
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

const NOTE = { midi: 60, name: 'C4', startBeat: 0, durationBeats: 6, velocity: 1 };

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
    [
      'a clip moved, whose length the app computed again',
      (a) =>
        a.updateTrack('B', (t) => ({
          ...t,
          clips: t.clips.map((c) => ({ ...c, start: 3, duration: 2 + 1e-12 })),
        })),
      ['clipMove', 'B', 'b1', 1],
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
  const loading = (
    id: string,
    start: number,
    extra: Partial<LoadingAudioClip> = {}
  ): LoadingClip => ({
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

  describe('after a tempo change, which moves the starts and leaves the lengths', () => {
    const take = (a: Subject, id: string, start: number, duration: number) => {
      const [first] = a.getTracks();
      const cut = withTake(first, clip(id, start, duration), a.getTracks());
      a.updateTrack('A', cut.track, { removedClips: cut.removedClips });
    };
    const steps: Array<[string, (a: Subject) => void, unknown[]]> = [
      ['a split', (a) => a.splitClip('a2', 5), ['clipSplit', 'A', 'a2', 1]],
      ['a take inside a clip', (a) => take(a, 'take', 4.5, 1), ['clipAdd', 'A', 'take', 1]],
      ['a take over the end of a clip', (a) => take(a, 'take', 5, 4), ['clipAdd', 'A', 'take', 1]],
      [
        'a take over the start of a clip',
        (a) => take(a, 'take', 3, 2),
        ['clipAdd', 'A', 'take', 1],
      ],
      ['a take over two clips', (a) => take(a, 'take', 1, 4), ['clipAdd', 'A', 'take', 1]],
      ['a take over a whole clip', (a) => take(a, 'take', 3, 5), ['clipAdd', 'A', 'take', 1]],
    ];
    it.each(
      steps.flatMap(([name, act, told]) =>
        [40, 100, 119, 300].map((bpm) => [name, bpm, act, told] as const)
      )
    )('tells the undo and redo of %s as the edit was told, at %i bpm', (_, bpm, act, told) => {
      const { arrangement, edits } = setup();
      const engine = new EditorEngine({ arrangement, bpm: 120 });
      act(arrangement);
      expect(edits().filter(Boolean)).toEqual([['made', ...told]]);
      engine.setTempo(bpm);
      expect(edits()).toEqual([undefined]);
      arrangement.undo();
      arrangement.redo();
      expect(edits()).toEqual([
        ['undone', ...told],
        ['redone', ...told],
      ]);
      // Set while it is undone, too.
      arrangement.undo();
      engine.setTempo(90);
      arrangement.redo();
      expect(edits()).toEqual([['undone', ...told], undefined, ['redone', ...told]]);
    });

    it.each([
      ['over the end of', 6, 4],
      ['inside', 6, 1],
      ['over the start of', 4.5, 2],
    ])('tells a take %s a clip that is loading, whose length is not known', (_, start, length) => {
      const { arrangement, edits } = setup();
      const loading: LoadingClip = { id: 'l1', src: 'l1.mp3', start: 5 };
      arrangement.addClip('C', loading);
      const engine = new EditorEngine({ arrangement, bpm: 120 });
      const track = arrangement.getTracks()[2];
      const added = clip('take', start, length);
      // As its audio will be cut when it arrives.
      const head = start > 5 ? [{ ...loading, duration: start - 5 }] : [];
      const end = start + length;
      const tail =
        length < 4
          ? [{ ...loading, id: start > 5 ? 'tail' : 'l1', start: end, offset: end - 5 }]
          : [];
      arrangement.updateTrack('C', { ...track, clips: [...head, ...tail, added] });
      engine.setTempo(60);
      arrangement.undo();
      arrangement.redo();
      expect(edits().filter(Boolean)).toEqual([
        ['made', 'clipAdd', 'C', 'take', 1],
        ['undone', 'clipAdd', 'C', 'take', 1],
        ['redone', 'clipAdd', 'C', 'take', 1],
      ]);
    });

    it('tells a take over a clip that is loading, whose times lie between two grid units', () => {
      for (let i = 0; i < 300; i++) {
        const { arrangement, edits } = setup();
        arrangement.addClip('C', {
          id: 'l1',
          src: 'l1.mp3',
          start: 1 + ((i * Math.SQRT2) % 1),
          offset: (i * Math.E) % 1,
          duration: 3 + ((i * Math.PI) % 1),
        });
        const engine = new EditorEngine({ arrangement, bpm: 120 });
        const cut = withTake(
          arrangement.getTracks()[2],
          {
            ...clip('take', 0, 1),
            start: 2 + ((i * Math.LN2) % 1),
            duration: 0.5 + ((i * Math.LN10) % 1),
          },
          arrangement.getTracks()
        );
        arrangement.updateTrack('C', cut.track, { removedClips: cut.removedClips });
        engine.setTempo(97.3 + i / 3);
        arrangement.undo();
        expect(edits().filter(Boolean)).toEqual([
          ['made', 'clipAdd', 'C', 'take', 1],
          ['undone', 'clipAdd', 'C', 'take', 1],
        ]);
      }
    });

    it('tells a split of a clip that is loading, whose times lie between two grid units', () => {
      for (let i = 0; i < 300; i++) {
        const { arrangement, edits } = setup();
        const start = 1 + ((i * Math.SQRT2) % 1);
        const offset = (i * Math.E) % 1;
        const duration = 3 + ((i * Math.PI) % 1);
        const at = 0.5 + ((i * Math.LN2) % 2);
        const loading: LoadingClip = { id: 'l1', src: 'l1.mp3', start, offset, duration };
        arrangement.addClip('C', loading);
        const engine = new EditorEngine({ arrangement, bpm: 120 });
        const right = { start: start + at, offset: offset + at, duration: duration - at };
        const clips = [
          { ...loading, duration: at },
          { ...loading, id: 'r', ...right },
        ];
        arrangement.updateTrack('C', (t) => ({ ...t, clips }));
        engine.setTempo(97.3 + i / 3);
        arrangement.undo();
        expect(edits().filter(Boolean)).toEqual([
          ['made', 'clipSplit', 'C', 'l1', 1],
          ['undone', 'clipSplit', 'C', 'l1', 1],
        ]);
      }
    });

    it('tells them the same after another engine came with another tempo', () => {
      const { arrangement, edits } = setup();
      const engine = new EditorEngine({ arrangement, bpm: 120 });
      arrangement.splitClip('a2', 5);
      engine.dispose();
      new EditorEngine({ arrangement, bpm: 60 });
      arrangement.undo();
      expect(edits().filter(Boolean)[1]).toEqual(['undone', 'clipSplit', 'A', 'a2', 1]);
    });

    it('tells them the same after another tempo was set with no engine', () => {
      const { arrangement, edits } = setup();
      const engine = new EditorEngine({ arrangement, bpm: 120 });
      arrangement.splitClip('a2', 5);
      engine.dispose();
      arrangement.setMusicalTime(single(60));
      attachTimeBase(arrangement, { audioTimebase: () => 'beats' });
      expect(arrangement.getTracks()[0].clips[1].start).toBe(8);
      arrangement.undo();
      expect(edits().filter(Boolean)[1]).toEqual(['undone', 'clipSplit', 'A', 'a2', 1]);
    });

    it('still goes by the place of the clips after engines that moved none, or could not be built', () => {
      const { arrangement, edits } = setup();
      new EditorEngine({ arrangement, bpm: 120 }).dispose();
      // The end cut off, and another stretch of the same audio put after it.
      arrangement.updateTrack('A', (t) => ({
        ...t,
        clips: [
          t.clips[0],
          { ...(t.clips[1] as AudioClip), duration: 1 },
          { ...clip('a2', 7, 1), id: 'copy', offset: 2 },
        ],
      }));
      expect(edits().filter(Boolean)).toEqual([['made', 'several', undefined, undefined, 2]]);
      new EditorEngine({ arrangement, bpm: 120 }).dispose();
      const adapter = throwsAt(90);
      expect(() => new EditorEngine({ arrangement, adapter, bpm: 90 })).toThrow('no tempo');
      arrangement.undo();
      expect(edits().filter(Boolean)).toEqual([['undone', 'several', undefined, undefined, 2]]);
    });

    /** `a2` plays 1 to 3 s of its audio, at 4 s on the timeline. */
    const twoEdits: Array<[string, (a2: AudioClip) => AudioClip[]]> = [
      [
        'an end cut off, and a shorter clip added after it',
        (a2) => [{ ...a2, duration: 0.5 }, clip('new', 8, 1)],
      ],
      [
        'an end cut off, and a longer clip added before it',
        (a2) => [{ ...a2, duration: 1.5 }, clip('new', 2.5, 1)],
      ],
      [
        'a middle cut out, and a longer clip added after it',
        (a2) => [
          { ...a2, duration: 0.5 },
          { ...a2, id: 'tail', startBeat: undefined, start: 5, duration: 1, offset: 2 },
          clip('new', 8, 1),
        ],
      ],
      [
        'an end cut off, and a short copy of what is left added after it',
        (a2) => [
          { ...a2, duration: 1 },
          { ...a2, id: 'r', startBeat: undefined, start: 7, duration: 0.5, offset: 1.2 },
        ],
      ],
      ['a clip removed, and a longer one added after it', () => [clip('new', 7, 3)]],
      [
        'a start cut off, and a longer clip added after it',
        (a2) => [
          { ...a2, startBeat: undefined, start: 5, duration: 1, offset: 2 },
          clip('new', 7, 2),
        ],
      ],
      [
        'an end cut off, and a clip added over a part of it',
        (a2) => [{ ...a2, duration: 0.5 }, clip('new', 4.5, 1)],
      ],
      [
        'an end cut off, and audio from before the clip added after it',
        (a2) => [
          { ...a2, duration: 1 },
          { ...a2, id: 'r', startBeat: undefined, start: 7, duration: 0.5, offset: 0 },
        ],
      ],
      [
        'an end cut off, and audio from past the clip added after it',
        (a2) => [
          { ...a2, duration: 1 },
          { ...a2, id: 'r', startBeat: undefined, start: 7, duration: 0.8, offset: 2.5 },
        ],
      ],
    ];
    it.each(twoEdits)('is still several for %s', (_, edited) => {
      const { arrangement, edits } = setup();
      const engine = new EditorEngine({ arrangement, bpm: 120 });
      arrangement.updateTrack('A', (t) => ({
        ...t,
        clips: [t.clips[0], ...edited(t.clips[1] as AudioClip)],
      }));
      engine.setTempo(60);
      arrangement.undo();
      expect(edits().filter(Boolean)).toEqual([
        ['made', 'several', undefined, undefined, 2],
        ['undone', 'several', undefined, undefined, 2],
      ]);
    });
  });

  it('tells the edit before a transaction that took itself back as it was told', () => {
    const { arrangement, edits } = setup();
    const act = (move: number) => {
      arrangement.beginTransaction();
      arrangement.moveClip('a1', move);
      arrangement.moveClip('a1', -move);
      arrangement.commitTransaction();
    };
    const steps: Array<[() => void, unknown[]]> = [
      [() => arrangement.setTrackPan('A', -1), ['pan', 'A', undefined, 1]],
      [() => arrangement.splitClip('a2', 5), ['clipSplit', 'A', 'a2', 1]],
      [
        () => arrangement.updateTrack('A', (t) => ({ ...t, name: 'x' })),
        ['trackChange', 'A', undefined, 1],
      ],
    ];
    for (const [edit, told] of steps) {
      edit();
      expect(edits()).toEqual([['made', ...told]]);
      act(1);
      expect(edits().filter(Boolean)).toEqual([]);
      arrangement.undo();
      expect(edits()).toEqual([['undone', ...told]]);
    }
  });

  it('is told nothing of a step between two states with the same content', () => {
    const { arrangement, edits } = setup();
    arrangement.updateTrack('A', (t) => ({ ...t, clips: t.clips.map((held) => ({ ...held })) }));
    arrangement.undo();
    arrangement.redo();
    expect(arrangement.canUndo).toBe(true);
    expect(edits()).toEqual([undefined, undefined, undefined]);
  });

  it('takes the same clips in another order for a change of the track', () => {
    const { arrangement, edits } = setup();
    arrangement.updateTrack('A', (t) => ({ ...t, clips: [...t.clips].reverse() }) as ClipTrack);
    expect(edits()).toEqual([['made', 'trackChange', 'A', undefined, 1]]);
  });

  it.each([
    ['its notes', { midiNotes: [NOTE] }, { midiNotes: [NOTE] }],
    ['its audio', { audioBuffer: buffer('x') }, { audioBuffer: buffer('x') }],
    ['its file', { src: 'x.opus' }, { src: 'y.opus' }],
    ['its peaks', { waveformData: {} }, { waveformData: {} }],
  ])('tells a split of a clip that has only %s from a take over its end', (_, source, taken) => {
    const { arrangement, edits } = setup();
    const { audioBuffer: _audio, ...bare } = clip('x', 0);
    const whole = { ...bare, ...source } as unknown as AudioClip;
    const other = { ...whole, id: 'y', start: 3 };
    const kind = 'midiNotes' in source ? 'midi' : 'audio';
    arrangement.addTrack({ ...track('D', [whole, other]), kind } as ClipTrack);
    const right = { ...whole, id: 'r', start: 1, duration: 1, offset: 2 };
    for (const added of [right, { ...right, ...taken }]) {
      arrangement.updateTrack(
        'D',
        (t) => ({ ...t, clips: [{ ...whole, duration: 1 }, added, other] }) as ClipTrack
      );
      arrangement.undo();
    }
    expect(edits().filter(Boolean)).toEqual([
      ['made', 'clipSplit', 'D', 'x', 1],
      ['undone', 'clipSplit', 'D', 'x', 1],
      ['made', 'clipAdd', 'D', 'r', 1],
      ['undone', 'clipAdd', 'D', 'r', 1],
    ]);
  });

  it('tells a take over a clip that is loading and has no start', () => {
    const { arrangement, edits } = setup();
    const loading: LoadingClip = { id: 'l1', src: 'l1.mp3', duration: 4 };
    arrangement.addClip('C', loading);
    const clips = [{ ...loading, duration: 2 }, clip('take', 2, 3)];
    arrangement.updateTrack('C', (t) => ({ ...t, clips }));
    expect(edits().filter(Boolean)).toEqual([['made', 'clipAdd', 'C', 'take', 1]]);
  });

  it('tells a move of a clip that is loading, whose times lie between two grid units', () => {
    const { arrangement, edits } = setup();
    arrangement.addClip('C', { id: 'l1', src: 'l1.mp3', duration: Math.PI });
    edits();
    for (let i = 1; i < 100; i++) {
      const start = i * Math.SQRT2;
      arrangement.updateTrack(
        'C',
        (t) => ({ ...t, clips: [{ ...t.clips[0], start }] }) as ClipTrack
      );
      expect(edits()).toEqual([['made', 'clipMove', 'C', 'l1', 1]]);
    }
  });

  it('tells two takes over a clip as clips added, in whatever order the track holds them', () => {
    const { arrangement, edits } = setup();
    arrangement.updateTrack('B', (t) => {
      const [b1] = t.clips as AudioClip[];
      return {
        ...t,
        clips: [
          { ...b1, id: 'r2', start: 1.5, duration: 0.5, offset: 2.5 },
          { ...b1, id: 'r1', start: 0.7, duration: 0.5, offset: 1.7 },
          { ...b1, duration: 0.4 },
          clip('take', 0.4, 0.3),
          clip('take 2', 1.2, 0.3),
        ],
      } as ClipTrack;
    });
    expect(edits()).toEqual([['made', 'clipAdd', 'B', 'take', 2]]);
  });

  it.each<[string, (a2: AudioClip) => AudioClip[]]>([
    [
      'its audio added before what is left',
      (a2) => [
        { ...a2, id: 'r', start: 2.5, duration: 1, offset: 2 },
        { ...a2, duration: 1 },
      ],
    ],
    [
      'other audio put into what is left, and a clip added at its end',
      (a2) => [{ ...a2, duration: 1, offset: 0.5 }, clip('new', 5, 3)],
    ],
    [
      'what is left moved, and a clip added at its end',
      (a2) => [{ ...a2, start: 3, duration: 1 }, clip('new', 4, 3)],
    ],
  ])('is several for an end cut off, and %s', (_, edited) => {
    const { arrangement, edits } = setup();
    arrangement.updateTrack('A', (t) => ({
      ...t,
      clips: [t.clips[0], ...edited(t.clips[1] as AudioClip)],
    }));
    expect(edits()).toEqual([['made', 'several', undefined, undefined, 2]]);
  });

  it('takes a track with clips for the same one with another id and name', () => {
    const { arrangement, edits } = setup();
    arrangement.updateTrack('A', (t) => ({ ...t, id: 'Z', name: 'x' }));
    expect(edits()).toEqual([['made', 'trackChange', 'Z', undefined, 1]]);
  });

  it('tells one track put in the place of two, or two in the place of one, as several', () => {
    const { arrangement, edits } = setup();
    const empty = (id: string) => ({ ...track(id), name: 'C' });
    arrangement.setTrackVolume('C', 0.5);
    edits();
    const replace = (old: string[], next: string[]) =>
      inOneStep(arrangement, () => {
        old.forEach((id) => arrangement.removeTrack(id));
        next.forEach((id) => arrangement.addTrack(empty(id), { undoable: true }));
      });
    replace(['C'], ['D', 'E']);
    expect(edits().filter(Boolean)).toEqual([['made', 'several', undefined, undefined, 3]]);
    replace(['D', 'E'], ['F']);
    expect(edits().filter(Boolean)).toEqual([['made', 'several', undefined, undefined, 3]]);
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
