import { describe, it, expect } from 'vitest';
import { carveTrackClipRange } from '../utils/carveClipRange';
import { clipTimeUnits } from '../clipTime';
import { loadingClipSpan } from '../loadingClipSpan';
import type { AudioClip, LoadingClip } from '../types/clip';

function loaded(id: string, start: number, duration: number): AudioClip {
  return {
    id,
    audioBuffer: {} as AudioBuffer,
    start,
    duration,
    offset: 0,
    sourceDuration: 100,
    gain: 1,
  } as AudioClip;
}

function loading(fields: Partial<LoadingClip> & { id: string }): LoadingClip {
  return { src: `${fields.id}.mp3`, ...fields };
}

// The range is 2 s to 4 s.
const carve = (clips: (AudioClip | LoadingClip)[]) => carveTrackClipRange(clips, 2, 4);

describe('carveTrackClipRange: loading clips are carved beside loaded ones (#859)', () => {
  it('keeps the order of the clips and carves the loaded ones as carveClipRange does', () => {
    const a = loaded('a', 0, 3);
    const b = loading({ id: 'b', start: 5, duration: 1 });
    const result = carve([b, a]);
    expect(result).toEqual([b, { ...a, duration: 2 }]);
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
      loading({
        id: `s-carve-${clipTimeUnits(4)}`,
        src: 's.mp3',
        start: 4,
        duration: 1,
        offset: 3,
      }),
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
    expect(carve([loading({ id: 'u', start: 3 }), loaded('b', 4, 1)])).toEqual([loaded('b', 4, 1)]);
  });

  it('… also when the next clip starts at its end only after the carve', () => {
    // b covers the end of the range: its tail starts at 4 s.
    const result = carve([loading({ id: 'u', start: 3 }), loaded('b', 3, 3)]);
    expect(result.map((c) => c.id)).toEqual(['b']);
  });

  it('… and when another clip starts after it inside the range', () => {
    const result = carve([loading({ id: 'u1', start: 2.5 }), loading({ id: 'u2', start: 3.5 })]);
    expect(result).toEqual([loading({ id: 'u2', start: 4, offset: 0.5 })]);
  });

  it('… and when a clip that lies wholly under the take starts after it (#962 delta review)', () => {
    // Before the take u's audio would end where c starts (3.2 s): all of it
    // under the take. Counted after the carve, c was gone and u was moved.
    expect(carve([loading({ id: 'u', start: 3 }), loaded('c', 3.2, 0.4)])).toEqual([]);
    expect(
      carve([loading({ id: 'u', start: 3 }), loading({ id: 'k', start: 3.5, duration: 0.3 })])
    ).toEqual([]);
  });

  it('… but moved to the end of the range when the next clip starts after it', () => {
    expect(carve([loading({ id: 'u', start: 3 }), loaded('b', 5, 1)])).toEqual([
      loading({ id: 'u', start: 4, offset: 1 }),
      loaded('b', 5, 1),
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
    expect(carveTrackClipRange([b], 4, 4)).toEqual([b]);
  });
});

describe('the head kept of a carved loading clip ends where the range starts (#913)', () => {
  it('also when its start is between two grid units', () => {
    const clip: LoadingClip = { id: 'L', src: 'x', start: 6850.1324616372585, duration: 10 };
    const rangeStart = 6851.675623162417;
    const [head] = carveTrackClipRange([clip], rangeStart, rangeStart + 1) as LoadingClip[];
    const span = loadingClipSpan(head)!;
    expect(clipTimeUnits(span.end!)).toBe(clipTimeUnits(rangeStart));
  });

  it('and the tail kept ends where the clip ended, so a clip touching that end still touches', () => {
    const clip: LoadingClip = {
      id: 'L',
      src: 'x',
      start: 77.44152517989278,
      duration: 8.845792441628873,
    };
    const oldEnd = clipTimeUnits(loadingClipSpan(clip)!.end!);
    const rangeEnd = 80.45929096778855;
    const pieces = carveTrackClipRange([clip], 78.09164061257616, rangeEnd) as LoadingClip[];
    const tail = pieces[pieces.length - 1];
    expect(clipTimeUnits(tail.start!)).toBe(clipTimeUnits(rangeEnd));
    expect(clipTimeUnits(loadingClipSpan(tail)!.end!)).toBe(oldEnd);
  });

  it('a tail whose end came from the peaks does not end past where the clip ended', () => {
    const waveformData = { sample_rate: 48000, duration: 8.428461279720068 } as never;
    const shapes: LoadingClip[] = [
      { id: 'L', src: 'x', start: 436.47893448360264, waveformData },
      { id: 'L', src: 'x', start: 436.47893448360264, waveformData, duration: null as never },
      { id: 'L', src: 'x', start: 436.47893448360264, waveformData, duration: 100 },
    ];
    for (const clip of shapes) {
      const oldEnd = clipTimeUnits(loadingClipSpan(clip)!.end!);
      const pieces = carveTrackClipRange(
        [clip],
        438.8263103127938,
        442.89445836382305
      ) as LoadingClip[];
      const tail = pieces[pieces.length - 1];
      expect(clipTimeUnits(loadingClipSpan(tail)!.end!)).toBe(oldEnd);
    }
  });

  it('a peaks tail with every time on a half unit, where one offset unit is not one end unit', () => {
    const clip: LoadingClip = {
      id: 'L',
      src: 'x',
      start: 8.413898226686507,
      offset: 0.843250069090136,
      waveformData: { sample_rate: 48000, duration: 38.69274117949263 } as never,
    };
    const oldEnd = clipTimeUnits(loadingClipSpan(clip)!.end!);
    const pieces = carveTrackClipRange(
      [clip],
      9.803998159367914,
      11.913553984197845
    ) as LoadingClip[];
    const end = clipTimeUnits(loadingClipSpan(pieces[pieces.length - 1])!.end!);
    expect(end).toBeLessThanOrEqual(oldEnd);
  });

  it('for peaks-bounded clips with every time on a half unit, no tail ends past the old end', () => {
    let state = 97;
    const random = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 2 ** 32;
    };
    const half = (seconds: number) => (Math.floor(seconds * 282_240_000) + 0.5) / 282_240_000;
    for (let i = 0; i < 60000; i++) {
      const start = half(random() * 60);
      const offset = half(random() * 2);
      const waveformData = { sample_rate: 48000, duration: half(offset + 6 + random() * 40) };
      const clip: LoadingClip = {
        id: 'L',
        src: 'x',
        start,
        offset,
        waveformData: waveformData as never,
      };
      const oldEnd = clipTimeUnits(loadingClipSpan(clip)!.end!);
      const rangeStart = half(start + 0.5 + random() * 2);
      const pieces = carveTrackClipRange(
        [clip],
        rangeStart,
        half(rangeStart + 0.5 + random() * 2)
      ) as LoadingClip[];
      const end = loadingClipSpan(pieces[pieces.length - 1])!.end;
      if (end !== null) expect(clipTimeUnits(end)).toBeLessThanOrEqual(oldEnd);
    }
  });

  it('for random peaks-bounded clips, the tail never ends past the old end', () => {
    let state = 71;
    const random = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 2 ** 32;
    };
    for (let i = 0; i < 5000; i++) {
      const start = random() * 7200;
      const offset = i % 2 ? random() * 2 : 0;
      const waveformData = { sample_rate: 48000, duration: offset + 6 + random() * 10 } as never;
      const clip: LoadingClip = { id: 'L', src: 'x', start, offset, waveformData };
      const oldEnd = clipTimeUnits(loadingClipSpan(clip)!.end!);
      const rangeStart = start + 0.5 + random() * 2;
      const pieces = carveTrackClipRange(
        [clip],
        rangeStart,
        rangeStart + 0.5 + random() * 2
      ) as LoadingClip[];
      const end = loadingClipSpan(pieces[pieces.length - 1])!.end;
      expect(end).not.toBeNull();
      expect(oldEnd - clipTimeUnits(end!)).toBeGreaterThanOrEqual(0);
      expect(oldEnd - clipTimeUnits(end!)).toBeLessThanOrEqual(1);
    }
  });

  it('for random clips and ranges, head and tail keep both outer ends', () => {
    let state = 41;
    const random = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 2 ** 32;
    };
    for (let i = 0; i < 5000; i++) {
      const start = random() * 7200;
      const duration = 6 + random() * 10;
      const clip: LoadingClip = { id: 'L', src: 'x', start, duration };
      const rangeStart = start + 0.5 + random() * 2;
      const rangeEnd = rangeStart + 0.5 + random() * 2;
      const [head, tail] = carveTrackClipRange([clip], rangeStart, rangeEnd) as LoadingClip[];
      expect(clipTimeUnits(loadingClipSpan(head)!.end!)).toBe(clipTimeUnits(rangeStart));
      expect(clipTimeUnits(loadingClipSpan(tail)!.end!)).toBe(
        clipTimeUnits(loadingClipSpan(clip)!.end!)
      );
    }
  });
});
