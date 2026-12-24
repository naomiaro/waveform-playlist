// A clip whose audio is still loading is on its beat too: a tempo change and a
// new engine move it with the loaded ones, and it is there when its audio arrives.
import { describe, expect, it } from 'vitest';
import {
  createClipFromSeconds,
  createTrack,
  type AudioClip,
  type LoadingClip,
} from '@waveform-playlist/core';
import { createArrangement, attachDecodeContext, type Arrangement } from '../arrangement';
import { EditorEngine } from '../EditorEngine';
import { mapAdapter } from './helpers/mapAdapter';

const single = (bpm: number) => ({ tempos: [{ tick: 0, bpm }], meters: [] });
const buffer = { duration: 9, sampleRate: 48000, length: 432000, numberOfChannels: 1 };
const context = async () => ({ sampleRate: 48000 }) as BaseAudioContext;
const BEAT_4 = (4 * 60) / 140;

const loaded = (id: string, start: number): AudioClip => ({
  ...createClipFromSeconds({ start, duration: 1, sourceDuration: 9 }),
  id,
});
const trackOf = (id: string, clips: (AudioClip | LoadingClip)[]) => ({
  ...createTrack({ name: id, clips: [] }),
  id,
  clips,
});

function setUp(bpm = 140) {
  let arrive: (value: AudioBuffer) => void = () => {};
  const arrangement = createArrangement({
    loadSource: () => new Promise<AudioBuffer>((resolve) => (arrive = resolve)),
  });
  const engine = new EditorEngine({ adapter: mapAdapter(single(bpm)), arrangement });
  const addBoth = (start = BEAT_4) =>
    arrangement.setTracks([
      trackOf('a', [loaded('a1', start)]),
      trackOf('b', [{ id: 'b1', src: 'x.mp3', start, duration: 1 }]),
    ]);
  const land = async () => {
    await new Promise((resolve) => setTimeout(resolve, 0)); // the load has started
    arrive(buffer as unknown as AudioBuffer);
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { arrangement, engine, addBoth, land };
}

const starts = (arrangement: Arrangement) =>
  arrangement.getTracks().map((track) => track.clips[0]?.start);

describe('a clip that is still loading', () => {
  it('moves with the others at setTempo(), and stays there when its audio arrives', async () => {
    const { arrangement, engine, addBoth, land } = setUp();
    addBoth();
    engine.setTempo(100);
    expect(starts(arrangement)[1]).toBeCloseTo(2.4, 8);
    expect(starts(arrangement)[1]).toBe(starts(arrangement)[0]);
    await land();
    const [a, b] = arrangement.getTracks().map((track) => track.clips[0] as AudioClip);
    expect(b.audioBuffer).toBe(buffer);
    expect([b.start, b.startTick]).toEqual([a.start, 3840]);
  });

  it('moves with the others at the bpm of a new engine', async () => {
    const { arrangement, engine, addBoth, land } = setUp();
    addBoth();
    engine.dispose();
    new EditorEngine({ adapter: mapAdapter(), arrangement, bpm: 100 });
    expect(starts(arrangement)[1]).toBeCloseTo(2.4, 8);
    await land();
    expect(starts(arrangement)[1]).toBe(starts(arrangement)[0]);
  });

  it('that was added before the first engine is on a beat of that engine', () => {
    const arrangement = createArrangement({ loadSource: () => new Promise(() => {}) });
    arrangement.setTracks([trackOf('b', [{ id: 'b1', src: 'x.mp3', start: BEAT_4 }])]);
    const engine = new EditorEngine({ adapter: mapAdapter(single(140)), arrangement });
    expect(starts(arrangement)).toEqual([BEAT_4]);
    engine.setTempo(100);
    expect(starts(arrangement)[0]).toBeCloseTo(2.4, 8);
  });

  it('is put on its beat in the undo steps too', async () => {
    const { arrangement, engine, addBoth, land } = setUp();
    addBoth();
    arrangement.removeTrack('b');
    engine.setTempo(100);
    arrangement.undo();
    expect(starts(arrangement)[1]).toBeCloseTo(2.4, 8);
    arrangement.redo();
    engine.setTempo(70);
    arrangement.undo();
    expect(starts(arrangement)[1]).toBeCloseTo((4 * 60) / 70, 8);
    await land();
    expect(starts(arrangement)[1]).toBe(starts(arrangement)[0]);
  });

  it('comes back to its beat after several tempos and another ppqn', () => {
    const { arrangement, engine, addBoth } = setUp();
    addBoth();
    engine.setTempo(60, 960);
    engine.dispose();
    const next = new EditorEngine({ adapter: mapAdapter({}, 480), arrangement });
    expect(starts(arrangement)[1]).toBe(starts(arrangement)[0]);
    next.dispose();
    new EditorEngine({ adapter: mapAdapter(single(100), 480), arrangement });
    expect(starts(arrangement)[1]).toBeCloseTo(2.4, 8);
  });

  it('is on its beat when its audio arrives between two engines', async () => {
    const { arrangement, engine, addBoth, land } = setUp();
    addBoth();
    engine.dispose();
    const detach = attachDecodeContext(arrangement, context);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await land();
    detach();
    expect(arrangement.getTracks()[1].clips[0]).toMatchObject({ audioBuffer: buffer });
    new EditorEngine({ adapter: mapAdapter(single(75)), arrangement });
    expect(starts(arrangement)[1]).toBeCloseTo(3.2, 8);
    expect(starts(arrangement)[1]).toBe(starts(arrangement)[0]);
  });

  it('is not moved past the limit of clip times: the tempo is refused', () => {
    const { arrangement, engine } = setUp(120);
    arrangement.setTracks([trackOf('b', [{ id: 'b1', src: 'x.mp3', start: 2 }])]);
    expect(() => engine.setTempo(1e-6)).toThrow(RangeError);
    expect(engine.getState().bpm).toBe(120);
    expect(starts(arrangement)).toEqual([2]);
    // Its end counts too: at this tempo beat 4 is half a second before the limit.
    arrangement.setTracks([trackOf('b', [{ id: 'b1', src: 'x.mp3', start: 2, duration: 1 }])]);
    expect(() => engine.setTempo(240 / (2 ** 22 - 0.5))).toThrow(RangeError);
    // So does its end in the source, which no tempo moves.
    const far = { id: 'b1', src: 'x.mp3', start: 2, duration: 1, offset: 2 ** 22 - 1 };
    arrangement.setTracks([trackOf('b', [far])]);
    engine.setTempo(100);
    expect(starts(arrangement)[0]).toBeCloseTo(2.4, 8);
  });

  it('whose length is not known counts with its start alone', () => {
    const { arrangement, engine } = setUp(120);
    arrangement.setTracks([trackOf('b', [{ id: 'b1', src: 'x.mp3', start: 2 }])]);
    engine.setTempo(240 / (2 ** 22 - 0.5));
    expect(starts(arrangement)[0]).toBeCloseTo(2 ** 22 - 0.5, 3);
  });

  it('is put on its beat however near it is, and not for the rounding of another ppqn', () => {
    const arrangement = createArrangement({ loadSource: () => new Promise(() => {}) });
    const first = new EditorEngine({ adapter: mapAdapter(single(120), 24), arrangement });
    arrangement.setTracks([trackOf('b', [{ id: 'b1', src: 'x.mp3', start: 0.5 }])]);
    first.dispose();
    new EditorEngine({ adapter: mapAdapter(single(125), 24), arrangement }).dispose();
    expect(starts(arrangement)).toEqual([0.48]);
    // Counted in 12 to the beat, half a tick off is the rounding; more is a tempo.
    new EditorEngine({ adapter: mapAdapter(single(130), 12), arrangement }).dispose();
    expect(starts(arrangement)).toEqual([0.48]);
    new EditorEngine({ adapter: mapAdapter(single(150), 12), arrangement });
    expect(starts(arrangement)).toEqual([0.4]);
  });

  it('without a start, or with one that is no time, is left as it was given', () => {
    const { arrangement, engine } = setUp();
    const clips = [
      { id: 'n', src: 'x.mp3' },
      { id: 'j', src: 'y.mp3', start: NaN },
    ];
    arrangement.setTracks(clips.map((clip) => trackOf(clip.id, [clip])));
    engine.setTempo(100);
    expect(starts(arrangement)).toEqual([undefined, NaN]);
  });

  it('shows no tick of its own', () => {
    const { arrangement, engine, addBoth } = setUp();
    addBoth();
    engine.setTempo(100);
    expect(Object.keys(arrangement.getTracks()[1].clips[0]).sort()).toEqual([
      'duration',
      'id',
      'src',
      'start',
    ]);
  });
});
