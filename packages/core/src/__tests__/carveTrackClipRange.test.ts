import { describe, it, expect } from 'vitest';
import { carveTrackClipRange } from '../utils/carveClipRange';
import type { AudioClip, LoadingClip } from '../types/clip';

const RATE = 10;

function loaded(id: string, startSample: number, durationSamples: number): AudioClip {
  return {
    id,
    startSample,
    durationSamples,
    offsetSamples: 0,
    sampleRate: RATE,
    sourceDurationSamples: 1000,
    gain: 1,
  } as AudioClip;
}

function loading(fields: Partial<LoadingClip> & { id: string }): LoadingClip {
  return { src: `${fields.id}.mp3`, ...fields };
}

// The range is samples 20..40 at 10 Hz: 2 s to 4 s.
const carve = (clips: (AudioClip | LoadingClip)[]) => carveTrackClipRange(clips, 20, 40, RATE);

describe('carveTrackClipRange: loading clips are carved in seconds (#859)', () => {
  it('keeps the order of the clips and carves the loaded ones as carveClipRange does', () => {
    const a = loaded('a', 0, 30);
    const b = loading({ id: 'b', start: 5, duration: 1 });
    const result = carve([b, a]);
    expect(result).toEqual([b, { ...a, durationSamples: 20 }]);
    expect(result[0]).toBe(b);
  });

  it('a loading clip outside the range is the same object', () => {
    const before = loading({ id: 'before', start: 0, duration: 2 });
    const after = loading({ id: 'after', start: 4, duration: 1 });
    const result = carve([before, after]);
    expect(result[0]).toBe(before);
    expect(result[1]).toBe(after);
  });

  it('a loading clip inside the range is removed', () => {
    expect(carve([loading({ id: 'in', start: 2.5, duration: 1 })])).toEqual([]);
  });

  it('a loading clip over the start of the range keeps its head', () => {
    expect(carve([loading({ id: 'h', start: 1, duration: 2, offset: 0.5 })])).toEqual([
      loading({ id: 'h', start: 1, duration: 1, offset: 0.5 }),
    ]);
  });

  it('a loading clip over the end of the range keeps its tail', () => {
    expect(carve([loading({ id: 't', start: 3, duration: 2, offset: 0.5 })])).toEqual([
      loading({ id: 't', start: 4, duration: 1, offset: 1.5 }),
    ]);
  });

  it('a loading clip over the whole range is split, the tail with a new id', () => {
    expect(carve([loading({ id: 's', start: 1, duration: 4 })])).toEqual([
      loading({ id: 's', start: 1, duration: 1 }),
      loading({ id: 's-carve-40', src: 's.mp3', start: 4, duration: 1, offset: 3 }),
    ]);
  });

  it('a tail whose length came from peaks keeps no duration (the rest of the file)', () => {
    const peaks = { sample_rate: 8000, duration: 10 } as LoadingClip['waveformData'];
    expect(carve([loading({ id: 'p', start: 3, waveformData: peaks })])).toEqual([
      loading({ id: 'p', start: 4, offset: 1, waveformData: peaks }),
    ]);
  });

  it('a clip of unknown length that starts in the range starts at its end', () => {
    expect(carve([loading({ id: 'u', start: 2.5, offset: 1 })])).toEqual([
      loading({ id: 'u', start: 4, offset: 2.5 }),
    ]);
  });

  // #859 review: moved to the end of the range, it landed on whatever starts
  // there, and the take was refused. Its audio would end where the next clip
  // starts: when that is at or before the end of the range it lies under the
  // take and is removed.
  it('a clip of unknown length in the range is removed when a clip starts at its end', () => {
    expect(carve([loading({ id: 'u', start: 3 }), loaded('b', 40, 10)])).toEqual([
      loaded('b', 40, 10),
    ]);
  });

  it('… also when the next clip starts at its end only after the carve', () => {
    // b covers the end of the range: its tail starts at 40.
    const result = carve([loading({ id: 'u', start: 3 }), loaded('b', 30, 30)]);
    expect(result.map((c) => c.id)).toEqual(['b']);
  });

  it('… and when another clip starts after it inside the range', () => {
    const result = carve([loading({ id: 'u1', start: 2.5 }), loading({ id: 'u2', start: 3.5 })]);
    expect(result).toEqual([loading({ id: 'u2', start: 4, offset: 0.5 })]);
  });

  it('… and when a clip that lies wholly under the take starts after it (#962 delta review)', () => {
    // Before the take u's audio would end where c starts (3.2 s): all of it
    // under the take. Counted after the carve, c was gone and u was moved.
    expect(carve([loading({ id: 'u', start: 3 }), loaded('c', 32, 4)])).toEqual([]);
    expect(
      carve([loading({ id: 'u', start: 3 }), loading({ id: 'k', start: 3.5, duration: 0.3 })])
    ).toEqual([]);
  });

  it('… but moved to the end of the range when the next clip starts after it', () => {
    expect(carve([loading({ id: 'u', start: 3 }), loaded('b', 50, 10)])).toEqual([
      loading({ id: 'u', start: 4, offset: 1 }),
      loaded('b', 50, 10),
    ]);
  });

  it('a clip of unknown length that starts before the range is kept (its arrival is cut)', () => {
    const u = loading({ id: 'u', start: 1 });
    expect(carve([u])[0]).toBe(u);
  });

  it('a clip whose numbers are not usable is kept as it is', () => {
    const bad = loading({ id: 'bad', start: -1, duration: 10 });
    expect(carve([bad])[0]).toBe(bad);
  });

  it('an empty range changes nothing', () => {
    const b = loading({ id: 'b', start: 2.5, duration: 1 });
    expect(carveTrackClipRange([b], 40, 40, RATE)).toEqual([b]);
  });
});
