import { describe, expect, it } from 'vitest';
import { createTrack, withTake } from '@waveform-playlist/core';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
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
