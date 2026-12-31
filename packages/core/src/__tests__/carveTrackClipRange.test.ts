import { describe, it, expect } from 'vitest';
import { carveTrackClipRange } from '../utils/carveClipRange';
import { clipTimeUnits } from '../clipTime';
import { loadingClipSpan } from '../loadingClipSpan';
import type { AudioClip, LoadingAudioClip, LoadingClip } from '../types/clip';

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

function loading(fields: Partial<LoadingAudioClip> & { id: string }): LoadingClip {
  return { src: `${fields.id}.mp3`, ...fields };
}

/** The clips of a carve, for the tests of where they lie. */
const carveList = (...args: Parameters<typeof carveTrackClipRange>) =>
  carveTrackClipRange(...args).clips;

// The range is 2 s to 4 s.
const carve = (clips: (AudioClip | LoadingClip)[]) => carveList(clips, 2, 4);

describe('carveTrackClipRange: loading clips are carved beside loaded ones (#859)', () => {
  // As the engine's splitClip: no fade at the two edges beside the take.
  it.each([loaded('loaded', 0, 6), loading({ id: 'loading', start: 0, duration: 6 })])(
    'keeps fades only on the outer edges of a split, and both on a trim ($id)',
    (clip) => {
      const fadeIn = { duration: 0.5 };
      const fadeOut = { duration: 1 };
      const original = { ...clip, fadeIn, fadeOut } as AudioClip | LoadingAudioClip;
      const [head, tail] = carve([original]);
      expect(head.fadeIn).toEqual(fadeIn);
      expect(head.fadeOut).toBeUndefined();
      expect(tail.fadeIn).toBeUndefined();
      expect(tail.fadeOut).toEqual(fadeOut);
      for (const [from, to] of [
        [0, 2],
        [4, 6],
      ]) {
        expect(carveList([original], from, to)[0]).toMatchObject({ fadeIn, fadeOut });
      }
    }
  );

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
    const peaks = { sample_rate: 8000, scale: 256, duration: 10 } as LoadingClip['waveformData'];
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
    expect(carveList([b], 4, 4)).toEqual([b]);
  });
});

describe('the head kept of a carved loading clip ends where the range starts (#913)', () => {
  it('also when its start is between two grid units', () => {
    const clip: LoadingClip = { id: 'L', src: 'x', start: 6850.1324616372585, duration: 10 };
    const rangeStart = 6851.675623162417;
    const [head] = carveList([clip], rangeStart, rangeStart + 1) as LoadingClip[];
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
    const pieces = carveList([clip], 78.09164061257616, rangeEnd) as LoadingClip[];
    const tail = pieces[pieces.length - 1];
    expect(clipTimeUnits(tail.start!)).toBe(clipTimeUnits(rangeEnd));
    expect(clipTimeUnits(loadingClipSpan(tail)!.end!)).toBe(oldEnd);
  });

  it('a tail whose end came from the peaks does not end past where the clip ended', () => {
    const waveformData = { sample_rate: 48000, scale: 256, duration: 8.428461279720068 } as never;
    const shapes: LoadingClip[] = [
      { id: 'L', src: 'x', start: 436.47893448360264, waveformData },
      { id: 'L', src: 'x', start: 436.47893448360264, waveformData, duration: null as never },
      { id: 'L', src: 'x', start: 436.47893448360264, waveformData, duration: 100 },
    ];
    for (const clip of shapes) {
      const oldEnd = clipTimeUnits(loadingClipSpan(clip)!.end!);
      const pieces = carveList([clip], 438.8263103127938, 442.89445836382305) as LoadingClip[];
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
      waveformData: { sample_rate: 48000, scale: 256, duration: 38.69274117949263 } as never,
    };
    const oldEnd = clipTimeUnits(loadingClipSpan(clip)!.end!);
    const pieces = carveList([clip], 9.803998159367914, 11.913553984197845) as LoadingClip[];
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
      const waveformData = {
        sample_rate: 48000,
        scale: 256,
        duration: half(offset + 6 + random() * 40),
      };
      const clip: LoadingClip = {
        id: 'L',
        src: 'x',
        start,
        offset,
        waveformData: waveformData as never,
      };
      const oldEnd = clipTimeUnits(loadingClipSpan(clip)!.end!);
      const rangeStart = half(start + 0.5 + random() * 2);
      const pieces = carveList(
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
      const waveformData = {
        sample_rate: 48000,
        scale: 256,
        duration: offset + 6 + random() * 10,
      } as never;
      const clip: LoadingClip = { id: 'L', src: 'x', start, offset, waveformData };
      const oldEnd = clipTimeUnits(loadingClipSpan(clip)!.end!);
      const rangeStart = start + 0.5 + random() * 2;
      const pieces = carveList(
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
      const [head, tail] = carveList([clip], rangeStart, rangeEnd) as LoadingClip[];
      expect(clipTimeUnits(loadingClipSpan(head)!.end!)).toBe(clipTimeUnits(rangeStart));
      expect(clipTimeUnits(loadingClipSpan(tail)!.end!)).toBe(
        clipTimeUnits(loadingClipSpan(clip)!.end!)
      );
    }
  });
});

describe('a tail with less than a grid unit of its peaks left is dropped (#1067)', () => {
  const U = 282_240_000;
  // The peaks end 10.2745... s into the file; the range ends one to three grid
  // units before the clip's end, so the tail, counted again from its start
  // and offset on the grid, has less than a unit of the peaks left: a clip of
  // unknown length. The carve drops it and names it in `dropped`.
  const waveformData = { sample_rate: 48000, scale: 256, duration: 10.274555078474805 } as never;
  const at = { start: 15.578131028451025, offset: 0.021211865125223994, waveformData };
  const rangeStart = 18.515633475818287;
  const rangeEnd = 25.83147423823696;
  const shapes: LoadingClip[] = [
    { id: 'L', src: 'x', ...at },
    { id: 'L', src: 'x', ...at, duration: null as never },
    { id: 'L', src: 'x', ...at, duration: 100 },
  ];

  it('for a length from the peaks, with no duration, a null one or a longer one', () => {
    for (const clip of shapes) {
      const end = clipTimeUnits(loadingClipSpan(clip)!.end!);
      expect(end - clipTimeUnits(rangeEnd)).toBeGreaterThanOrEqual(1);
      expect(end - clipTimeUnits(rangeEnd)).toBeLessThanOrEqual(3);
      const { clips, dropped } = carveTrackClipRange([clip], rangeStart, rangeEnd);
      // The head is kept; the tail is not.
      expect(clips).toHaveLength(1);
      expect(clipTimeUnits(loadingClipSpan(clips[0] as LoadingClip)!.end!)).toBe(
        clipTimeUnits(rangeStart)
      );
      // The tail under its own id, as the arrangement would have removed it.
      expect(dropped.map((c) => c.id)).toEqual([`L-carve-${clipTimeUnits(rangeEnd)}`]);
      expect(clipTimeUnits(dropped[0].start!)).toBe(clipTimeUnits(rangeEnd));
      expect(loadingClipSpan(dropped[0])!.end).toBeNull();
    }
  });

  it('a clip that starts in the range is dropped under its own id', () => {
    const { clips, dropped } = carveTrackClipRange([shapes[0]], 10, rangeEnd);
    expect(clips).toEqual([]);
    expect(dropped.map((c) => c.id)).toEqual(['L']);
  });

  it('nothing is dropped where a unit or more of the peaks is left, nor for a clip of unknown length', () => {
    const clear = carveTrackClipRange([shapes[0]], rangeStart, rangeEnd - 10 / U);
    expect(clear.dropped).toEqual([]);
    expect(clear.clips).toHaveLength(2);
    const unknown: LoadingClip = { id: 'U', src: 'x', start: 1 };
    expect(carveTrackClipRange([unknown], 2, 3)).toEqual({ clips: [unknown], dropped: [] });
  });

  it('for random peaks-bounded clips and range ends near their end, no clip of unknown length is left', () => {
    let state = 12345;
    const random = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 2 ** 32;
    };
    let dropped = 0;
    for (let i = 0; i < 20000; i++) {
      const start = random() * 50;
      const offset = random() * 3;
      const waveformData = {
        sample_rate: 48000,
        scale: 256,
        duration: offset + 1 + random() * 20,
      } as never;
      const extra = [{}, { duration: null as never }, { duration: 100 }][i % 3];
      const clip: LoadingClip = { id: 'L', src: 'x', start, offset, waveformData, ...extra };
      const span = loadingClipSpan(clip)!;
      const end = clipTimeUnits(span.end!);
      const to = (end - 1 - Math.floor(random() * 3)) / U;
      const from = start + (span.end! - start) * random() * 0.5;
      const result = carveTrackClipRange([clip], from, to);
      for (const piece of result.clips) {
        expect(loadingClipSpan(piece as LoadingClip)!.end).not.toBeNull();
      }
      for (const tail of result.dropped) expect(loadingClipSpan(tail)!.end).toBeNull();
      dropped += result.dropped.length;
    }
    expect(dropped).toBeGreaterThan(500);
  });
});

describe('carveTrackClipRange: a tail id that is free (#1119)', () => {
  const tail = `X-carve-${clipTimeUnits(4)}`;

  it('a kept loading tail does not take an id a clip of the track holds', () => {
    const x = loading({ id: 'X', start: 1, duration: 4 });
    const holder = loaded(tail, 10, 1);
    const ids = carveList([x, holder], 2, 4).map((clip) => clip.id);
    expect(ids).toEqual(['X', `${tail}-2`, tail]);
  });

  it('a kept loaded tail does not take an id another track holds (takenIds)', () => {
    const x = loaded('X', 1, 4);
    const { clips } = carveTrackClipRange([x], 2, 4, { takenIds: [tail] });
    expect(clips.map((clip) => clip.id)).toEqual(['X', `${tail}-2`]);
  });

  it('a free id keeps its form, with no counter', () => {
    const x = loaded('X', 1, 4);
    const { clips } = carveTrackClipRange([x], 2, 4, { takenIds: ['other', `${tail}-2`] });
    expect(clips.map((clip) => clip.id)).toEqual(['X', tail]);
  });

  it('the dropped tail of the issue gets a free id, so the track holds no duplicate (#1067)', () => {
    // The reviewer's repro: a loading clip X whose tail keeps less than a
    // grid unit of its peaks, and a clip of the track under the id the tail
    // would have had.
    const x = loading({
      id: 'X',
      start: 0.5661378698889166,
      offset: 1.0236433413811028,
      waveformData: { sample_rate: 48000, scale: 256, duration: 2.4575054751194543 } as never,
    });
    const taken = 'X-carve-564480000';
    const holder = loaded(taken, 10, 1);
    const { clips, dropped } = carveTrackClipRange([x, holder], 1, 2);
    expect(dropped.map((clip) => clip.id)).toEqual([`${taken}-2`]);
    expect(clips.map((clip) => clip.id)).toEqual(['X', taken]);
  });
});
