import { describe, it, expect, expectTypeOf } from 'vitest';
import { carveClipRange } from '../utils/carveClipRange';
import { clipTimeUnits } from '../clipTime';
import type { AudioClip, MidiClip, TrackClip } from '../types/clip';

function makeClip(overrides: Partial<AudioClip> & { id: string }): AudioClip {
  return {
    start: 0,
    duration: 1,
    offset: 0,
    sourceDuration: 10,
    gain: 1,
    ...overrides,
  } as AudioClip;
}

const midiClip: MidiClip = {
  id: 'midi',
  start: 0,
  startTick: 0,
  duration: 4,
  durationTicks: 7680,
  offset: 0,
  offsetTicks: 0,
  sourceDuration: 4,
  midiNotes: [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 7, velocity: 0.8 }],
  midiChannel: 9,
  midiProgram: 4,
};

describe('carveClipRange', () => {
  it('gives clips of the kind it is given', () => {
    const audio = carveClipRange([makeClip({ id: 'a' })], 2, 3);
    const midi = carveClipRange([midiClip], 2, 3);
    expectTypeOf(audio).toEqualTypeOf<AudioClip[]>();
    expectTypeOf(midi).toEqualTypeOf<MidiClip[]>();
    expectTypeOf(carveClipRange([...audio, ...midi], 2, 3)).toEqualTypeOf<TrackClip[]>();
    const either: AudioClip[] | MidiClip[] = midi.length ? midi : audio;
    expectTypeOf(carveClipRange(either, 2, 3)).toExtend<TrackClip[]>();
    // A new clip of the kind, not the caller's own narrower type.
    const tagged = [{ ...makeClip({ id: 'a' }), tag: 'mine' }];
    expectTypeOf(carveClipRange(tagged, 2, 3)).toEqualTypeOf<AudioClip[]>();
  });

  it('leaves non-overlapping clips untouched (same references)', () => {
    const before = makeClip({ id: 'before', start: 0, duration: 0.5 });
    const after = makeClip({ id: 'after', start: 3, duration: 0.5 });

    const result = carveClipRange([before, after], 1, 2);

    expect(result).toHaveLength(2);
    expect(result[0]).toBe(before);
    expect(result[1]).toBe(after);
  });

  it('treats a shared boundary as non-overlapping', () => {
    // Clip ends exactly where the range starts; next clip starts exactly at range end
    const left = makeClip({ id: 'left', start: 0, duration: 1 });
    const right = makeClip({ id: 'right', start: 2, duration: 1 });

    const result = carveClipRange([left, right], 1, 2);

    expect(result[0]).toBe(left);
    expect(result[1]).toBe(right);
  });

  it('cuts a MIDI clip into two windows on the same notes, without the ticks it changed', () => {
    const { startTick, durationTicks, offsetTicks, ...inSeconds } = midiClip;

    const result = carveClipRange([midiClip], 1, 2);

    // The ticks of the cut need the tempo: the arrangement works them out from the seconds.
    expect(result).toStrictEqual([
      { ...inSeconds, startTick, offsetTicks, duration: 1 },
      { ...inSeconds, id: result[1].id, start: 2, offset: 2, duration: 2 },
    ]);
    expect(durationTicks).toBe(7680);
    expect(result[1].id).not.toBe(midiClip.id);
  });

  it('a boundary that is shared on the grid is shared, whatever the doubles say', () => {
    // 0.1 + 0.2 is not 0.3 as doubles; on the grid the clip ends where the range starts.
    const left = makeClip({ id: 'left', start: 0.1, duration: 0.2 });

    expect(carveClipRange([left], 0.3, 1)[0]).toBe(left);
  });

  it('removes clips fully covered by the range', () => {
    const covered = makeClip({ id: 'covered', start: 1.2, duration: 0.4 });

    const result = carveClipRange([covered], 1, 2);

    expect(result).toHaveLength(0);
  });

  it('right-trims a clip whose tail overlaps the range', () => {
    const clip = makeClip({ id: 'tail', start: 0, duration: 1.5, offset: 0.25 });

    const result = carveClipRange([clip], 1, 2);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('tail');
    expect(result[0].start).toBe(0);
    expect(result[0].duration).toBe(1);
    expect(result[0].offset).toBe(0.25); // head untouched
    // Original object not mutated
    expect(clip.duration).toBe(1.5);
  });

  it('left-trims a clip whose head overlaps the range (offset shifts)', () => {
    const clip = makeClip({ id: 'head', start: 1.5, duration: 1, offset: 0.25, startTick: 960 });

    const result = carveClipRange([clip], 1, 2);

    expect(result).toHaveLength(1);
    expect(result[0].start).toBe(2);
    expect(result[0].duration).toBe(0.5);
    expect(result[0].offset).toBe(0.25 + 0.5); // skips the carved audio
    // The start changed: a carve in seconds cannot recompute ticks, so the
    // stale authoritative startTick must be dropped (the engine gives a new one).
    expect('startTick' in result[0]).toBe(false);
    expect(clip.start).toBe(1.5); // original untouched
  });

  it('splits a clip that fully contains the range', () => {
    const clip = makeClip({ id: 'container', start: 0, duration: 3, offset: 0.5 });

    const result = carveClipRange([clip], 1, 2);

    expect(result).toHaveLength(2);
    const [left, right] = result;

    expect(left.id).toBe('container');
    expect(left.start).toBe(0);
    expect(left.duration).toBe(1);
    expect(left.offset).toBe(0.5);

    // A new clip id, named after the end of the range in grid units
    expect(right.id).toBe(`container-carve-${clipTimeUnits(2)}`);
    expect(right.start).toBe(2);
    expect(right.duration).toBe(1);
    expect(right.offset).toBe(0.5 + 2);
    expect(right.audioBuffer).toBe(clip.audioBuffer); // shares the source audio

    expect(clip.duration).toBe(3); // original untouched
  });

  it('handles a mixed set of clips in one pass', () => {
    const untouched = makeClip({ id: 'a', start: 0, duration: 0.5 });
    const trimmed = makeClip({ id: 'b', start: 0.5, duration: 1 });
    const removed = makeClip({ id: 'c', start: 1.5, duration: 0.4 });

    const result = carveClipRange([untouched, trimmed, removed], 1, 2);

    expect(result.map((c) => c.id)).toEqual(['a', 'b']);
    expect(result[1].duration).toBe(0.5);
  });

  it('returns the clips unchanged for an empty or inverted range', () => {
    const clip = makeClip({ id: 'x', start: 0, duration: 1 });

    expect(carveClipRange([clip], 0.5, 0.5)).toEqual([clip]);
    expect(carveClipRange([clip], 0.8, 0.2)).toEqual([clip]);
  });

  it('keeps src on the head, the tail and a trimmed clip', () => {
    const blob = new Blob(['x']);
    const audioBuffer = {} as AudioBuffer;
    const split = makeClip({ id: 'a', start: 0, duration: 4, src: blob, audioBuffer });
    const [head, tail] = carveClipRange([split], 1, 2);
    expect(head.src).toBe(blob);
    expect(tail.src).toBe(blob);

    const trimmed = makeClip({ id: 'b', start: 0, duration: 1.5, src: 'b.mp3', audioBuffer });
    expect(carveClipRange([trimmed], 1, 2)[0].src).toBe('b.mp3');
  });
});

describe('carveClipRange: a tail id that is free (#1119)', () => {
  const tail = `c-carve-${clipTimeUnits(2)}`;

  it('takes the next counter when a clip of the list holds the id', () => {
    const container = makeClip({ id: 'c', start: 0, duration: 3 });
    const holder = makeClip({ id: tail, start: 5, duration: 1 });
    const ids = carveClipRange([container, holder], 1, 2).map((clip) => clip.id);
    expect(ids).toEqual(['c', `${tail}-2`, tail]);
  });

  it('takes the next counter when takenIds holds the id, and counts on past each taken one', () => {
    const container = makeClip({ id: 'c', start: 0, duration: 3 });
    const result = carveClipRange([container], 1, 2, { takenIds: [tail, `${tail}-2`] });
    expect(result.map((clip) => clip.id)).toEqual(['c', `${tail}-3`]);
  });

  it('accepts any iterable of ids, a Set included', () => {
    const container = makeClip({ id: 'c', start: 0, duration: 3 });
    const result = carveClipRange([container], 1, 2, { takenIds: new Set([tail]) });
    expect(result[1].id).toBe(`${tail}-2`);
  });

  it('null or undefined takenIds is none', () => {
    const container = makeClip({ id: 'c', start: 0, duration: 3 });
    for (const takenIds of [null, undefined]) {
      expect(carveClipRange([container], 1, 2, { takenIds } as never)[1].id).toBe(tail);
    }
  });

  it('refuses takenIds that is not an iterable of strings', () => {
    const container = makeClip({ id: 'c', start: 0, duration: 3 });
    expect(() => carveClipRange([container], 1, 2, { takenIds: 5 as never })).toThrow(TypeError);
    // A string is iterable, but its characters are not the ids meant.
    expect(() => carveClipRange([container], 1, 2, { takenIds: tail as never })).toThrow(TypeError);
    expect(() => carveClipRange([container], 1, 2, { takenIds: [5] as never })).toThrow(TypeError);
  });
});
