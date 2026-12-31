/**
 * Clips on a track do not overlap (#859; the maintainer's rule of #748 for
 * annotations). A track whose clips overlap is refused where it enters, and
 * a clip whose audio arrives is cut where the next clip starts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  carveTrackClipRange,
  clipEndUnits,
  clipTimeUnits,
  clipTimelineSamples,
  createTrack,
  isLoadingClip,
} from '@waveform-playlist/core';
import type {
  ArrangementTrack,
  AudioClip,
  ClipSource,
  LoadingAudioClip,
  LoadingClip,
  TrackClip,
  WaveformDataObject,
} from '@waveform-playlist/core';
import { EditorEngine, attachDecodeContext, createArrangement, findClipOverlap } from '../index';
import type { Arrangement, ArrangementChangeInfo, LoadSource } from '../index';
import { trackClipSpans } from '../operations/clipOperations';
import { sampleClip, toSamples } from './helpers/samples';

const RATE = 48000;
const SECOND = RATE;

const fakeBuffer = (seconds: number): AudioBuffer =>
  ({
    sampleRate: RATE,
    length: seconds * RATE,
    duration: seconds,
    numberOfChannels: 1,
  }) as AudioBuffer;

function clip(id: string, startSample: number, durationSamples = SECOND): AudioClip {
  return {
    ...sampleClip({
      startSample,
      durationSamples,
      offsetSamples: 0,
      sampleRate: RATE,
      sourceDurationSamples: 8 * SECOND,
    }),
    id,
  };
}

const loading = (
  id: string,
  start: number,
  extra: Partial<LoadingAudioClip> = {}
): LoadingClip => ({
  id,
  src: `${id}.opus`,
  start,
  ...extra,
});

const track = (id: string, clips: ArrangementTrack['clips']): ArrangementTrack => ({
  ...createTrack({ name: id, clips: [] }),
  id,
  clips,
});

function fakeLoads() {
  const pending = new Map<ClipSource, (buffer: AudioBuffer) => void>();
  const loadSource: LoadSource = (src) =>
    new Promise<AudioBuffer>((resolve) => {
      pending.set(src, resolve);
    });
  return {
    loadSource,
    settle: (src: ClipSource, buffer: AudioBuffer) => pending.get(src)?.(buffer),
  };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function loadingSetup(tracks: ArrangementTrack[]) {
  const loads = fakeLoads();
  const arrangement = createArrangement({ tracks, loadSource: loads.loadSource });
  attachDecodeContext(arrangement, async () => ({}) as BaseAudioContext);
  await flush();
  return { arrangement, loads };
}

/** What a subscriber was told of the change itself; its `edit` has its own tests. */
const withoutEdit = (change: ArrangementChangeInfo) =>
  Object.fromEntries(Object.entries(change).filter(([key]) => key !== 'edit'));

const clipOf = (arrangement: Arrangement, trackId: string, clipId: string) =>
  arrangement
    .getTracks()
    .find((t) => t.id === trackId)
    ?.clips.find((c) => c.id === clipId);

const spanOf = (c: TrackClip | LoadingClip | undefined) => {
  if (!c || isLoadingClip(c)) return c;
  return [
    toSamples(c.start, RATE),
    toSamples(c.start, RATE) + toSamples(c.duration, RATE),
    toSamples(c.offset, RATE),
  ];
};

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('a track whose clips overlap is refused where it enters', () => {
  const overlapping = () => track('A', [clip('a1', 0, 2 * SECOND), clip('a2', SECOND)]);
  const message = 'Track "A": clip "a1" overlaps clip "a2". Clips on a track cannot overlap.';

  it('by createArrangement, setTracks, addTrack and updateTrack', () => {
    expect(() => createArrangement({ tracks: [overlapping()] })).toThrow(message);
    const arrangement = createArrangement({ tracks: [track('A', [clip('a1', 0)])] });
    expect(() => arrangement.setTracks([overlapping()])).toThrow(message);
    expect(() => arrangement.addTrack({ ...overlapping(), id: 'B' })).toThrow('Track "B"');
    expect(() => arrangement.updateTrack('A', overlapping())).toThrow(message);
    expect(() => arrangement.updateTrack('A', () => overlapping())).toThrow(message);
  });

  it('a refusal changes nothing', () => {
    const arrangement = createArrangement({ tracks: [track('A', [clip('a1', 0)])] });
    const before = arrangement.getTracks();
    const version = arrangement.tracksVersion;
    expect(() => arrangement.updateTrack('A', overlapping())).toThrow();
    expect(arrangement.getTracks()).toBe(before);
    expect(arrangement.tracksVersion).toBe(version);
    expect(arrangement.canUndo).toBe(false);
  });

  it("by the engine's setTracks too", () => {
    const engine = new EditorEngine({ sampleRate: RATE });
    expect(() => engine.setTracks([overlapping() as never])).toThrow(message);
    engine.dispose();
  });

  it('clips that touch are accepted', () => {
    expect(() =>
      createArrangement({ tracks: [track('A', [clip('a1', 0), clip('a2', SECOND)])] })
    ).not.toThrow();
  });

  it('a loaded clip over a loading clip of known length', () => {
    expect(() =>
      createArrangement({
        tracks: [track('A', [clip('a1', 0, 2 * SECOND), loading('L', 1.5, { duration: 1 })])],
      })
    ).toThrow('clip "a1" overlaps clip "L"');
  });

  it('two loading clips of known length', () => {
    const peaks = { sample_rate: 8000, scale: 256, duration: 3 } as WaveformDataObject;
    expect(() =>
      createArrangement({
        tracks: [track('A', [loading('L1', 0, { waveformData: peaks }), loading('L2', 2)])],
      })
    ).toThrow('clip "L1" overlaps clip "L2"');
  });

  it('a clip of unknown length that starts inside a clip, or where one starts', () => {
    expect(() =>
      createArrangement({ tracks: [track('A', [clip('a1', 0, 2 * SECOND), loading('U', 1)])] })
    ).toThrow('clip "a1" overlaps clip "U"');
    expect(() =>
      createArrangement({ tracks: [track('A', [clip('a1', SECOND), loading('U', 1)])] })
    ).toThrow(/clip "(a1|U)" overlaps clip "(a1|U)"/);
  });

  it('a clip whose length cannot be told still holds its start (#859 review)', () => {
    // Peaks shorter than the offset leave no length; until the review the clip
    // was invisible here and only failed when its audio came.
    const peaks = { sample_rate: 8000, scale: 256, duration: 1 } as WaveformDataObject;
    expect(() =>
      createArrangement({
        tracks: [
          track('A', [
            clip('a1', 0, 3 * SECOND),
            loading('L', 1, { offset: 2, waveformData: peaks }),
          ]),
        ],
      })
    ).toThrow('clip "a1" overlaps clip "L"');
  });

  it.each([{ scale: 0 }, { sample_rate: NaN }])(
    'a loading clip whose peaks cannot be used is as long as its duration: %o',
    (change) => {
      const peaks = { sample_rate: 48000, scale: 256, duration: 1, ...change };
      const L = loading('L', 0, { duration: 2, waveformData: peaks as WaveformDataObject });
      const [span] = trackClipSpans([L]);
      expect([span.start, span.duration]).toEqual([0, 2]);
      expect(() =>
        createArrangement({ tracks: [track('A', [L, clip('a1', 1.5 * SECOND)])] })
      ).toThrow('clip "L" overlaps clip "a1"');
      expect(() =>
        createArrangement({ tracks: [track('A', [L, clip('a1', 2 * SECOND)])] })
      ).not.toThrow();
    }
  );

  it('a clip after the start of a clip of unknown length is accepted (the arrival is cut)', () => {
    expect(() =>
      createArrangement({ tracks: [track('A', [loading('U', 0), clip('a1', SECOND)])] })
    ).not.toThrow();
  });
});

describe('a clip whose audio arrives is cut where the next clip starts', () => {
  it('a clip of unknown length ends where the next clip starts, with a warning', async () => {
    const { arrangement, loads } = await loadingSetup([
      track('A', [loading('U', 1), clip('a2', 3 * SECOND)]),
    ]);
    loads.settle('U.opus', fakeBuffer(4));
    await flush();

    expect(spanOf(clipOf(arrangement, 'A', 'U'))).toEqual([SECOND, 3 * SECOND, 0]);
    expect(arrangement.sources.getSnapshot().sources.get('U.opus')?.status).toBe('loaded');
    expect(warn).toHaveBeenCalledWith(
      '[waveform-playlist] clip "U": its audio ran into clip "a2" and was cut where it starts'
    );
  });

  it('peaks that were shorter than the decoded audio', async () => {
    const peaks = { sample_rate: 8000, scale: 256, duration: 1 } as WaveformDataObject;
    const { arrangement, loads } = await loadingSetup([
      track('A', [loading('P', 1, { waveformData: peaks }), clip('a2', 2 * SECOND)]),
    ]);
    loads.settle('P.opus', fakeBuffer(3));
    await flush();
    expect(spanOf(clipOf(arrangement, 'A', 'P'))).toEqual([SECOND, 2 * SECOND, 0]);
  });

  it('a clip that fits is not cut and not warned about', async () => {
    const { arrangement, loads } = await loadingSetup([
      track('A', [loading('U', 1), clip('a2', 3 * SECOND)]),
    ]);
    loads.settle('U.opus', fakeBuffer(2));
    await flush();
    expect(spanOf(clipOf(arrangement, 'A', 'U'))).toEqual([SECOND, 3 * SECOND, 0]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('two clips whose audio arrives together: the first is cut at the second', async () => {
    const { arrangement, loads } = await loadingSetup([
      track('A', [loading('U2', 2, { src: 'same.opus' }), loading('U1', 0, { src: 'same.opus' })]),
    ]);
    loads.settle('same.opus', fakeBuffer(4));
    await flush();
    expect(spanOf(clipOf(arrangement, 'A', 'U1'))).toEqual([0, 2 * SECOND, 0]);
    expect(spanOf(clipOf(arrangement, 'A', 'U2'))).toEqual([2 * SECOND, 6 * SECOND, 0]);
  });

  it('each state is cut against its own neighbours', async () => {
    const { arrangement, loads } = await loadingSetup([
      track('A', [loading('U', 1), clip('a2', 3 * SECOND)]),
    ]);
    // An undo step with a2 at 3 s; the current state has it at 4 s.
    expect(toSamples(arrangement.moveClip('a2', SECOND / RATE), RATE)).toBe(SECOND);
    loads.settle('U.opus', fakeBuffer(8));
    await flush();

    expect(spanOf(clipOf(arrangement, 'A', 'U'))).toEqual([SECOND, 4 * SECOND, 0]);
    arrangement.undo();
    expect(spanOf(clipOf(arrangement, 'A', 'U'))).toEqual([SECOND, 3 * SECOND, 0]);
    arrangement.redo();
    expect(spanOf(clipOf(arrangement, 'A', 'U'))).toEqual([SECOND, 4 * SECOND, 0]);
  });

  it('the cut clip is the same object in states with the same neighbours', async () => {
    const { arrangement, loads } = await loadingSetup([
      track('A', [loading('U', 1), clip('a2', 3 * SECOND)]),
    ]);
    // A step that renames track A: two track objects, the same clip objects.
    arrangement.updateTrack('A', (t) => ({ ...t, name: 'renamed' }));
    loads.settle('U.opus', fakeBuffer(8));
    await flush();
    const now = clipOf(arrangement, 'A', 'U');
    arrangement.undo();
    expect(clipOf(arrangement, 'A', 'U')).toBe(now);
  });
});

describe('findClipOverlap: the rule, for a host that refuses one clip', () => {
  it('names the first two clips that overlap, in time order, or null', () => {
    expect(findClipOverlap([clip('b', SECOND), clip('a', 0, 2 * SECOND)])).toEqual({
      first: 'a',
      second: 'b',
    });
    expect(findClipOverlap([clip('a', 0), clip('b', SECOND)])).toBeNull();
    // Two clips at one start: in the order the list has them.
    expect(findClipOverlap([loading('U', 1), clip('a', SECOND)])).toEqual({
      first: 'U',
      second: 'a',
    });
  });
});

describe('clips that touch in seconds touch in samples once loaded (#859 review)', () => {
  it('loaded clips laid end to end in decimal seconds are not an overlap, and stay touching through a move', () => {
    const first = { ...clip('a', 0), start: 1.000015, duration: 2.000015 };
    const second = { ...clip('b', 0), start: 3.00003, duration: 1 };
    expect(findClipOverlap([first, second])).toBeNull();
    // One grid unit further in is an overlap.
    const inside = { ...second, start: 3.00003 - 1.5 / 282_240_000 };
    expect(findClipOverlap([first, inside])).toEqual({ first: 'a', second: 'b' });

    const arrangement = createArrangement({ tracks: [track('A', [first, second])] });
    expect(arrangement.moveClip('a', 1)).toBe(0);
    arrangement.moveClip('b', 0.1);
    arrangement.moveClip('a', 0.1);
    const [a, b] = arrangement.getTracks()[0].clips as AudioClip[];
    expect(clipEndUnits(a)).toBe(clipTimeUnits(b.start));
  });

  it('back-to-back loading clips are not cut, and nothing warns', async () => {
    // Each rounded to a grid unit by itself, 1.000015 s + 2.000015 s ends one
    // unit past 3.00003 s: a clip's end is the unit of start + duration.
    const { arrangement, loads } = await loadingSetup([
      track('A', [
        loading('L', 1.000015, { duration: 2.000015 }),
        loading('N', 3.00003, { duration: 1 }),
      ]),
    ]);
    loads.settle('L.opus', fakeBuffer(4));
    loads.settle('N.opus', fakeBuffer(4));
    await flush();
    const l = clipOf(arrangement, 'A', 'L') as AudioClip;
    const n = clipOf(arrangement, 'A', 'N') as AudioClip;
    expect(clipEndUnits(l)).toBe(clipTimeUnits(n.start));
    for (const rate of [44100, 48000, 96000]) {
      const first = clipTimelineSamples(l, rate);
      expect(first.startSample + first.durationSamples).toBe(
        clipTimelineSamples(n, rate).startSample
      );
    }
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('a clip with nothing of its audio left is removed when the audio arrives (maintainer, #859)', () => {
  it('in the current tracks, with a warning, not as an undo step; its source is not failed', async () => {
    const { arrangement, loads } = await loadingSetup([
      track('A', [clip('a1', 0), loading('L', 2, { offset: 5 })]),
    ]);
    loads.settle('L.opus', fakeBuffer(4));
    await flush();
    expect(clipOf(arrangement, 'A', 'L')).toBeUndefined();
    expect(clipOf(arrangement, 'A', 'a1')).toBeDefined();
    expect(arrangement.canUndo).toBe(false);
    expect(arrangement.sources.getSnapshot().failedCount).toBe(0);
    expect(warn).toHaveBeenCalledWith(
      '[waveform-playlist] clip "L": its offset is at or past the end of its audio; the clip is removed'
    );
  });

  it('in every state that holds it; a step that only added it is dropped', async () => {
    const { arrangement, loads } = await loadingSetup([track('A', [clip('a1', 0)])]);
    arrangement.updateTrack('A', (t) => ({
      ...t,
      clips: [...t.clips, loading('L', 2, { offset: 5 })],
    }));
    expect(arrangement.canUndo).toBe(true);
    await flush(); // the load starts
    loads.settle('L.opus', fakeBuffer(4));
    await flush();
    expect(clipOf(arrangement, 'A', 'L')).toBeUndefined();
    // The undo step held the track without L: it no longer differs.
    expect(arrangement.canUndo).toBe(false);
  });

  it('a take that moved an unknown-length clip to its end, whose audio ends under the take', async () => {
    // U at 3 s, a take over [2 s, 4 s): U starts at 4 s, offset 1 s. Its
    // audio is half a second long: all of it was under the take.
    const { arrangement, loads } = await loadingSetup([track('A', [loading('U', 3)])]);
    const take = clip('take', 2 * SECOND, 2 * SECOND);
    arrangement.updateTrack('A', (t) => ({
      ...t,
      clips: [...carveTrackClipRange(t.clips, 2, 4).clips, take],
    }));
    expect(clipOf(arrangement, 'A', 'U')).toMatchObject({ start: 4, offset: 1 });
    loads.settle('U.opus', fakeBuffer(0.5));
    await flush();
    expect(clipOf(arrangement, 'A', 'U')).toBeUndefined();
    expect(clipOf(arrangement, 'A', 'take')).toBeDefined();
    // The undo of the take still holds U as it was, under no take.
    arrangement.undo();
    expect(clipOf(arrangement, 'A', 'U')).toMatchObject({ start: 3 });
  });
});

describe('a removal in the same pass as other arrivals (#962 review, round 5)', () => {
  it('an arrival is not cut against a clip the same pass removes', async () => {
    const { arrangement, loads } = await loadingSetup([
      track('A', [
        loading('L1', 0, { src: 'x.opus' }),
        loading('L2', 2, { src: 'x.opus', offset: 10 }),
      ]),
    ]);
    loads.settle('x.opus', fakeBuffer(5));
    await flush();
    expect(clipOf(arrangement, 'A', 'L2')).toBeUndefined();
    expect(spanOf(clipOf(arrangement, 'A', 'L1'))).toEqual([0, 5 * SECOND, 0]);
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('ran into'));
  });

  it('a removal from stored states only announces nothing', async () => {
    const { arrangement, loads } = await loadingSetup([track('A', [clip('a1', 0)])]);
    arrangement.updateTrack('A', (t) => ({
      ...t,
      clips: [...t.clips, loading('L', 2, { offset: 5 })],
    }));
    // L only in an undo state: the current track no longer holds it.
    arrangement.updateTrack('A', (t) => ({ ...t, clips: t.clips.filter((c) => c.id !== 'L') }));
    await flush();
    const told = vi.fn();
    arrangement.subscribe(told);
    const version = arrangement.tracksVersion;
    loads.settle('L.opus', fakeBuffer(4));
    await flush();
    expect(told).not.toHaveBeenCalled();
    expect(arrangement.tracksVersion).toBe(version);
  });

  it('a fader drag open at the arrival stays one undo step', async () => {
    const { arrangement, loads } = await loadingSetup([track('A', [clip('a1', 0)])]);
    arrangement.updateTrack('A', (t) => ({
      ...t,
      clips: [...t.clips, loading('L', 2, { offset: 5 })],
    }));
    await flush();
    arrangement.setTrackVolume('A', 0.9, { gesture: 'g' });
    arrangement.setTrackVolume('A', 0.8, { gesture: 'g' });
    loads.settle('L.opus', fakeBuffer(4));
    await flush();
    arrangement.setTrackVolume('A', 0.7, { gesture: 'g' });
    arrangement.undo();
    expect(arrangement.getMixer().get('A')?.volume).toBe(1);
  });
});

describe('a removal and what a gesture keeps (#962 review, round 6)', () => {
  it("reaches the gesture's saved history: no redo that does nothing", async () => {
    const { arrangement, loads } = await loadingSetup([track('A', [clip('a1', 0)])]);
    arrangement.updateTrack('A', (t) => ({
      ...t,
      clips: [...t.clips, loading('L', 2, { src: 'x.opus', offset: 10 })],
    }));
    arrangement.undo(); // L only in redo
    arrangement.setTrackVolume('A', 0.5, { gesture: 'g' }); // the push clears redo: L in the gesture's before
    await flush();
    loads.settle('x.opus', fakeBuffer(5));
    await flush();
    arrangement.setTrackVolume('A', 1, { gesture: 'g' }); // back: the gesture's history returns
    // The redo step held only L, which is gone: nothing to redo.
    expect(arrangement.canRedo).toBe(false);
  });

  it('a source whose last clip a change removes leaves `sources`', async () => {
    const { arrangement, loads } = await loadingSetup([
      track('A', [clip('a1', 0), loading('K', 2, { src: 'x.opus', duration: 1 })]),
    ]);
    loads.settle('x.opus', fakeBuffer(5));
    await flush();
    // x is loaded. setTracks keeps no history: the only clip on x after it is
    // G, with nothing left after its offset, removed inside setTracks.
    arrangement.setTracks([
      track('A', [clip('a1', 0), loading('G', 4, { src: 'x.opus', offset: 10 })]),
    ]);
    expect(clipOf(arrangement, 'A', 'G')).toBeUndefined();
    expect([...arrangement.sources.getSnapshot().sources.keys()]).toEqual([]);
  });
});

describe('a gesture that returns after a removal leaves no step that does nothing (#962 review, round 7)', () => {
  const back = (arrangement: Arrangement) => arrangement.setTrackVolume('A', 1, { gesture: 'g' });

  it('the current track held the clip', async () => {
    const { arrangement, loads } = await loadingSetup([
      track('A', [clip('a1', 0), loading('L', 2, { src: 'x.opus', offset: 10 })]),
    ]);
    arrangement.updateTrack('A', (t) => ({
      ...t,
      clips: [t.clips[0], loading('L2', 2, { src: 'x.opus', offset: 10 })],
    }));
    arrangement.setTrackVolume('A', 0.5, { gesture: 'g' });
    loads.settle('x.opus', fakeBuffer(5));
    await flush();
    back(arrangement);
    expect(arrangement.canUndo).toBe(false);
  });

  it('a redo step the gesture cleared equals the state after the removal', async () => {
    const { arrangement, loads } = await loadingSetup([
      track('A', [
        clip('a1', 0),
        loading('L', 2, { src: 'x.opus', offset: 10 }),
        clip('m1', 5 * SECOND),
      ]),
    ]);
    arrangement.updateTrack('A', (t) => ({ ...t, clips: t.clips.filter((c) => c.id !== 'L') }));
    arrangement.undo();
    arrangement.setTrackVolume('A', 0.5, { gesture: 'g' });
    loads.settle('x.opus', fakeBuffer(5));
    await flush();
    back(arrangement);
    expect(arrangement.canRedo).toBe(false);
  });
});

describe('subscribers are told which clips a change removed (#859, maintainer)', () => {
  it('an arrival: removedClips on the load', async () => {
    const { arrangement, loads } = await loadingSetup([
      track('A', [clip('a1', 0), loading('L', 2, { offset: 5 })]),
    ]);
    const told = vi.fn();
    arrangement.subscribe(told);
    loads.settle('L.opus', fakeBuffer(4));
    await flush();
    expect(told).toHaveBeenCalledWith({
      type: 'load',
      removedClips: [{ trackId: 'A', clipId: 'L', cause: 'noAudioLeft' }],
    });
  });

  it('a clip whose audio was loaded already: removedClips on the change that added it', async () => {
    const { arrangement, loads } = await loadingSetup([
      track('A', [clip('a1', 0), loading('K', 2, { src: 'x.opus', duration: 1 })]),
    ]);
    loads.settle('x.opus', fakeBuffer(5));
    await flush();
    const told = vi.fn();
    arrangement.subscribe(told);
    arrangement.updateTrack('A', (t) => ({
      ...t,
      clips: [...t.clips, loading('G', 4, { src: 'x.opus', offset: 10 })],
    }));
    expect(told).toHaveBeenCalledTimes(1);
    expect(withoutEdit(told.mock.calls[0][0])).toEqual({
      type: 'update',
      removedClips: [{ trackId: 'A', clipId: 'G', cause: 'noAudioLeft' }],
    });
  });

  it("an app's own removal, and an arrival that removes nothing, have no removedClips", async () => {
    const { arrangement, loads } = await loadingSetup([
      track('A', [clip('a1', 0), loading('L', 2, { duration: 1 })]),
    ]);
    const told = vi.fn();
    arrangement.subscribe(told);
    loads.settle('L.opus', fakeBuffer(4));
    await flush();
    arrangement.updateTrack('A', (t) => ({ ...t, clips: t.clips.filter((c) => c.id !== 'L') }));
    expect(told.mock.calls.map(([info]) => withoutEdit(info))).toEqual([
      { type: 'load' },
      { type: 'update' },
    ]);
  });
});

describe("updateTrack's removedClips: the clips an update removed, reported with the change (#1067)", () => {
  // A loading clip whose length comes from its peaks, and a take whose range
  // ends two grid units before the clip's end: the tail the carve would keep
  // has less than a unit of the peaks left, and the carve drops it.
  const waveformData = {
    sample_rate: 48000,
    scale: 256,
    duration: 10.274555078474805,
  } as WaveformDataObject;
  const peaksClip = () =>
    loading('L', 15.578131028451025, { offset: 0.021211865125223994, waveformData });
  const RANGE_START = 18.515633475818287;
  const RANGE_END = 25.83147423823696;
  const tailId = `L-carve-${clipTimeUnits(RANGE_END)}`;

  it('a take that drops a tail lists it in the change, under its own id', async () => {
    const { arrangement } = await loadingSetup([track('A', [peaksClip()])]);
    const changes: unknown[] = [];
    arrangement.subscribe((change) => changes.push(withoutEdit(change)));
    const current = arrangement.getTracks()[0];
    const carved = carveTrackClipRange(current.clips, RANGE_START, RANGE_END);
    expect(carved.dropped.map((c) => c.id)).toEqual([tailId]);
    arrangement.updateTrack(
      'A',
      { ...current, clips: carved.clips },
      { removedClips: carved.dropped.map((c) => c.id) }
    );
    expect(changes).toEqual([
      { type: 'update', removedClips: [{ trackId: 'A', clipId: tailId, cause: 'requested' }] },
    ]);
    expect(arrangement.getTracks()[0].clips.map((c) => c.id)).toEqual(['L']);
    // One undo step: the clip as it was before the take.
    arrangement.undo();
    expect(clipOf(arrangement, 'A', 'L')).toMatchObject({ start: 15.578131028451025 });
  });

  it('the function form takes the option too', async () => {
    const { arrangement } = await loadingSetup([track('A', [peaksClip()])]);
    const changes: unknown[] = [];
    arrangement.subscribe((change) => changes.push(withoutEdit(change)));
    arrangement.updateTrack('A', (t) => ({ ...t, clips: [] }), { removedClips: ['L'] });
    expect(changes).toEqual([
      { type: 'update', removedClips: [{ trackId: 'A', clipId: 'L', cause: 'requested' }] },
    ]);
  });

  it('an update without the option, or with an empty list, lists nothing', async () => {
    const { arrangement } = await loadingSetup([track('A', [peaksClip()])]);
    const changes: unknown[] = [];
    arrangement.subscribe((change) => changes.push(withoutEdit(change)));
    arrangement.updateTrack('A', (t) => ({ ...t, name: 'B' }));
    arrangement.updateTrack('A', (t) => ({ ...t, name: 'C' }), { removedClips: [] });
    expect(changes).toEqual([{ type: 'update' }, { type: 'update' }]);
  });

  it('an id the new track still holds is refused, and nothing changes', async () => {
    const { arrangement } = await loadingSetup([track('A', [peaksClip()])]);
    const before = arrangement.getTracks();
    expect(() =>
      arrangement.updateTrack('A', (t) => ({ ...t, name: 'B' }), { removedClips: ['L'] })
    ).toThrow(
      new Error(
        '[waveform-playlist] updateTrack: removedClips names clip "L", which track "A" still holds'
      )
    );
    expect(arrangement.getTracks()).toBe(before);
    expect(arrangement.canUndo).toBe(false);
  });

  it('a list that is not of strings is refused with a TypeError', async () => {
    const { arrangement } = await loadingSetup([track('A', [peaksClip()])]);
    for (const removedClips of ['L', [7], {}] as never[]) {
      expect(() =>
        arrangement.updateTrack('A', (t) => ({ ...t, clips: [] }), { removedClips })
      ).toThrow(TypeError);
    }
    expect(arrangement.canUndo).toBe(false);
  });

  it('a track given a new id lists the removed clips under it', async () => {
    const { arrangement } = await loadingSetup([track('A', [peaksClip()])]);
    const changes: unknown[] = [];
    arrangement.subscribe((change) => changes.push(withoutEdit(change)));
    arrangement.updateTrack('A', (t) => ({ ...t, id: 'B', clips: [] }), { removedClips: ['L'] });
    expect(changes).toEqual([
      {
        type: 'update',
        removedClips: [{ trackId: 'B', clipId: 'L', cause: 'requested' }],
        removedTrackIds: ['A'],
      },
    ]);
  });

  it('an id listed twice is refused, and nothing changes', async () => {
    const { arrangement } = await loadingSetup([track('A', [peaksClip()])]);
    const before = arrangement.getTracks();
    expect(() =>
      arrangement.updateTrack('A', (t) => ({ ...t, clips: [] }), { removedClips: ['X', 'X'] })
    ).toThrow(new Error('[waveform-playlist] updateTrack: removedClips names clip "X" twice'));
    expect(arrangement.getTracks()).toBe(before);
    expect(arrangement.canUndo).toBe(false);
  });

  it('a list that is not of strings is refused in every form, also one that changes nothing', async () => {
    const { arrangement } = await loadingSetup([track('A', [peaksClip()])]);
    const bad = { removedClips: [1] as never };
    expect(() => arrangement.updateTrack('Z', (t) => t, bad)).toThrow(TypeError);
    expect(() => arrangement.updateTrack('A', (t) => t, bad)).toThrow(TypeError);
    expect(() => arrangement.updateTrack('A', arrangement.getTracks()[0], bad)).toThrow(TypeError);
    expect(() => arrangement.updateTrack('Z', (t) => t, { removedClips: ['X', 'X'] })).toThrow(
      'twice'
    );
  });

  it('an id the current track holds is refused by a function that returns that track', async () => {
    const { arrangement } = await loadingSetup([track('A', [peaksClip()])]);
    const changes: unknown[] = [];
    arrangement.subscribe((change) => changes.push(withoutEdit(change)));
    expect(() => arrangement.updateTrack('A', (t) => t, { removedClips: ['L'] })).toThrow(
      new Error(
        '[waveform-playlist] updateTrack: removedClips names clip "L", which track "A" still holds'
      )
    );
    // A function given an id no track has changes nothing, and is refused
    // all the same while a track holds the id (#1119).
    expect(() => arrangement.updateTrack('Z', (t) => t, { removedClips: ['L'] })).toThrow(
      new Error(
        '[waveform-playlist] updateTrack: removedClips names clip "L", which track "A" still holds'
      )
    );
    expect(() => arrangement.updateTrack('Z', (t) => t, { removedClips: ['gone'] })).not.toThrow();
    expect(changes).toEqual([]);
  });

  it('an id ANOTHER track still holds is refused in every form, and nothing changes (#1119)', async () => {
    const { arrangement } = await loadingSetup([track('A', [peaksClip()]), track('B', [])]);
    const before = arrangement.getTracks();
    const refusal = new Error(
      '[waveform-playlist] updateTrack: removedClips names clip "L", which track "A" still holds'
    );
    const options = { removedClips: ['L'] };
    expect(() => arrangement.updateTrack('B', (t) => ({ ...t, name: 'b' }), options)).toThrow(
      refusal
    );
    expect(() =>
      arrangement.updateTrack('B', { ...arrangement.getTracks()[1], name: 'b' }, options)
    ).toThrow(refusal);
    expect(() => arrangement.updateTrack('B', (t) => t, options)).toThrow(refusal);
    expect(() =>
      arrangement.updateTrack('Z', { ...arrangement.getTracks()[1], id: 'Z' }, options)
    ).toThrow(refusal);
    expect(arrangement.getTracks()).toBe(before);
    expect(arrangement.canUndo).toBe(false);
  });

  it('a subscriber cannot change an entry for the next subscriber', async () => {
    const { arrangement } = await loadingSetup([track('A', [peaksClip()])]);
    const seen: unknown[] = [];
    const writes: string[] = [];
    arrangement.subscribe((change) => {
      const entry = change.removedClips?.[0] as { cause: string } | undefined;
      if (!entry) return;
      try {
        entry.cause = 'changed';
        writes.push('accepted');
      } catch {
        writes.push('refused');
      }
    });
    arrangement.subscribe((change) => seen.push(withoutEdit(change)));
    arrangement.updateTrack('A', (t) => ({ ...t, clips: [] }), { removedClips: ['L'] });
    expect(writes).toEqual(['refused']);
    expect(seen).toEqual([
      { type: 'update', removedClips: [{ trackId: 'A', clipId: 'L', cause: 'requested' }] },
    ]);
  });

  it('a purged entry is frozen too', async () => {
    const { arrangement, loads } = await loadingSetup([
      track('A', [clip('a1', 0), loading('L', 2, { offset: 5 })]),
    ]);
    const entries: unknown[] = [];
    arrangement.subscribe((change) => entries.push(...(change.removedClips ?? [])));
    loads.settle('L.opus', fakeBuffer(4));
    await flush();
    expect(entries).toHaveLength(1);
    expect(Object.isFrozen(entries[0])).toBe(true);
  });

  it('nothing is listed for an id no track has, or an update that changes nothing', async () => {
    const { arrangement } = await loadingSetup([track('A', [peaksClip()])]);
    const changes: unknown[] = [];
    arrangement.subscribe((change) => changes.push(withoutEdit(change)));
    arrangement.updateTrack('Z', (t) => ({ ...t, clips: [] }), { removedClips: ['X'] });
    arrangement.updateTrack('A', (t) => t, { removedClips: ['X'] });
    expect(changes).toEqual([]);
  });
});
